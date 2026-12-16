#!/usr/bin/env node
/**
 * sheet-sync.mjs — one pass over the Google Sheet:
 *   1. ask the sheet's Apps Script for work (new ticked rows, Approve/Reject decisions)
 *   2. decisions first: --approve / --reject through run-portfolio.mjs
 *   3. new rows: check required fields + document links, then run-portfolio.mjs
 *   4. write Status / Preview link / Agent message back to each row
 *
 * Usage:
 *   node automation/sheet-sync.mjs --key-from-clipboard   save a new connection key copied from the sheet
 *   node automation/sheet-sync.mjs              one pass (what the schedule runs)
 *   node automation/sheet-sync.mjs --ping       test the connection only
 *   node automation/sheet-sync.mjs --dry-run    process rows with runner --dry-run; write nothing to the sheet
 *   node automation/sheet-sync.mjs --setup <web-app-url> <connection-key>
 *                                               save the connection (to ~/.portfolio-agent/config.json, mode 600)
 *
 * Environment: PM_HOME (default ~/.portfolio-agent), PM_CONFIG (default $PM_HOME/config.json)
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNNER = join(HERE, 'run-portfolio.mjs');
const PM_HOME = process.env.PM_HOME || join(homedir(), '.portfolio-agent');
const CONFIG = process.env.PM_CONFIG || join(PM_HOME, 'config.json');
const SITE = 'https://akashkumar.pages.dev';
const argv = process.argv.slice(2);
const DRY = argv.includes('--dry-run');
mkdirSync(join(PM_HOME, 'logs'), { recursive: true });

const log = (...m) => {
  const line = `[${new Date().toISOString()}] ${m.join(' ')}`;
  console.log(line);
  writeFileSync(join(PM_HOME, 'logs', 'sheet-sync.log'), line + '\n', { flag: 'a' });
};

// ---- setup -----------------------------------------------------------------
if (argv[0] === '--setup') {
  const [url, key] = argv.slice(1);
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url || '') || !key || key.length < 32) {
    console.error('Usage: --setup https://script.google.com/macros/s/<id>/exec <connection-key>');
    process.exit(1);
  }
  mkdirSync(PM_HOME, { recursive: true });
  writeFileSync(CONFIG, JSON.stringify({ webAppUrl: url, key }, null, 2));
  chmodSync(CONFIG, 0o600);
  console.log(`Saved connection to ${CONFIG} (readable only by you).`);
  process.exit(0);
}

// Rotate the key without pasting it anywhere: copy it from the sheet's
// "Show connection key" dialog, then run --key-from-clipboard.
if (argv[0] === '--key-from-clipboard') {
  if (!existsSync(CONFIG)) {
    console.error('Run --setup <web-app-url> <key> once first.');
    process.exit(1);
  }
  const clip = spawnSync('pbpaste', [], { encoding: 'utf8' }).stdout || '';
  const keys = clip.match(/[0-9a-f]{64}/g);
  if (!keys) {
    console.error('No connection key found on the clipboard. Copy it from Portfolio agent → Show connection key first.');
    process.exit(1);
  }
  const cfg = JSON.parse(readFileSync(CONFIG, 'utf8'));
  cfg.key = keys.at(-1);
  writeFileSync(CONFIG, JSON.stringify(cfg, null, 2));
  chmodSync(CONFIG, 0o600);
  spawnSync('pbcopy', [], { input: '' }); // clear the clipboard
  console.log('New key saved (clipboard cleared). Test with: ./automation/sync.sh --ping');
  process.exit(0);
}

if (!existsSync(CONFIG)) {
  log(`No connection configured. Run: node automation/sheet-sync.mjs --setup <web-app-url> <connection-key>`);
  process.exit(1);
}
const { webAppUrl, key } = JSON.parse(readFileSync(CONFIG, 'utf8'));

async function call(action, extra = {}) {
  const r = await fetch(webAppUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ key, action, ...extra }),
    redirect: 'follow',
  });
  const text = await r.text();
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error(`Sheet returned non-JSON (HTTP ${r.status}) — is the web app deployed with access "Anyone"? ${text.slice(0, 120)}`);
  }
  if (!j.ok) throw new Error(`Sheet error: ${j.error}`);
  return j;
}

async function setRow(id, fields) {
  if (DRY) return log(`[dry-run] would set ${id}:`, JSON.stringify(fields));
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      await call('update', { id, ...fields });
      return;
    } catch (e) {
      log(`Could not update row ${id} (attempt ${attempt}/4): ${e.message}${e.cause ? ' — ' + e.cause.code : ''}`);
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  }
}

if (argv.includes('--ping')) {
  const j = await call('ping');
  console.log(`Connected to sheet "${j.sheet}".`);
  process.exit(0);
}

// ---- one sync at a time --------------------------------------------------------
const LOCK = join(PM_HOME, 'sync.lock');
try {
  if (existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs > 3 * 3600_000) rmSync(LOCK, { recursive: true, force: true });
  mkdirSync(LOCK);
} catch {
  log('Another sync is running; skipping.');
  process.exit(0);
}
const release = () => rmSync(LOCK, { recursive: true, force: true });
process.on('exit', release);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));

// ---- helpers ------------------------------------------------------------------------
function runPortfolio(args) {
  const r = spawnSync(process.execPath, [RUNNER, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 40 * 60_000,
    env: process.env,
  });
  const line = (r.stdout || '').split('\n').reverse().find((l) => l.startsWith('PM_RESULT '));
  if (!line) return { status: 'failed', error: `Runner crashed: ${(r.stderr || r.stdout || '').trim().slice(-300)}` };
  return JSON.parse(line.slice('PM_RESULT '.length));
}

function runnerState() {
  try {
    return JSON.parse(readFileSync(join(PM_HOME, 'state.json'), 'utf8'));
  } catch {
    return { pending: {} };
  }
}

const ACTION = { add: 'ADD', change: 'UPDATE', update: 'UPDATE', remove: 'REMOVE' };
const SECTIONS = ['home', 'project', 'internship', 'research', 'certification', 'achievement', 'leadership', 'education'];

/** A Google Drive/Docs link must open without signing in, or the site would show a dead button. */
async function privateLinkProblem(links) {
  const urls = links.match(/https:\/\/[^\s,;)]+/g) || [];
  for (const u of urls) {
    if (!/^https:\/\/(drive|docs)\.google\.com\//.test(u)) continue;
    try {
      const r = await fetch(u, { redirect: 'manual' });
      const loc = r.headers.get('location') || '';
      if ((r.status >= 300 && r.status < 400 && /accounts\.google\.com|ServiceLogin/.test(loc)) || [401, 403, 404].includes(r.status))
        return u;
    } catch {
      /* network hiccup: don't block on it */
    }
  }
  return null;
}

const shortMsg = (s, n = 450) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---- main ----------------------------------------------------------------------------
let jobs;
try {
  ({ jobs } = await call('pending'));
} catch (e) {
  log(`Cannot read the sheet: ${e.message}`);
  process.exit(1);
}
if (!jobs.length) {
  log('Nothing to do.');
  process.exit(0);
}
log(`Found ${jobs.length} job(s): ${jobs.map((j) => `${j.type}:${j.id}`).join(', ')}`);

// 1) decisions first, so an approval publishes only what you have already seen
const publishedThisRun = new Set();
for (const job of jobs.filter((j) => j.type !== 'process')) {
  // An earlier approval in this run already published it (approving publishes every waiting update).
  if (publishedThisRun.has(job.id)) {
    log(`${job.type} ${job.id}: already published earlier in this run`);
    continue;
  }
  if (DRY) {
    log(`[dry-run] would ${job.type} ${job.id}`);
    continue;
  }
  log(`${job.type} ${job.id} (${job.name})`);
  const res = runPortfolio([`--${job.type}`, job.id]);
  if (job.type === 'approve') {
    if (res.status === 'success') {
      for (const pid of res.published_request_ids || [job.id]) {
        publishedThisRun.add(pid);
        await setRow(pid, {
          status: 'Live ✅',
          preview: '',
          message: pid === job.id ? shortMsg(res.summary) : `Published together with ${job.id}.`,
        });
      }
    } else if (/is awaiting approval/.test(res.error || '')) {
      // The runner has no pending update with this ID (e.g. it was already published or rejected).
      await setRow(job.id, { status: 'Failed', clearDecision: true, message: `Nothing to publish for ${job.id}: ${shortMsg(res.error)}` });
    } else {
      await setRow(job.id, { message: `Publishing failed, will retry on the next run: ${shortMsg(res.error)}` });
    }
  } else {
    if (res.status === 'rejected') await setRow(job.id, { status: 'Rejected', preview: '', message: shortMsg(res.summary) });
    else await setRow(job.id, { message: `Reject failed: ${shortMsg(res.error)}` });
  }
}

// 2) new rows
for (const job of jobs.filter((j) => j.type === 'process')) {
  log(`process ${job.id} (${job.action} ${job.section}: ${job.name})`);

  // A previous run may have finished after the preview but before writing back.
  const st = runnerState();
  if (job.retry && st.pending?.[job.id]) {
    await setRow(job.id, { status: 'Check preview', preview: st.pending[job.id].preview_url, message: shortMsg(st.pending[job.id].summary) });
    continue;
  }

  const action = ACTION[job.action.toLowerCase()];
  const section = job.section.toLowerCase().replace(/\s*page$/, ''); // 'Home page' -> 'home'
  const missing = [];
  if (!action) missing.push('What to do');
  if (!SECTIONS.includes(section)) missing.push('Section');
  if (!job.name) missing.push('Name');
  if (action === 'ADD' && !job.details) missing.push('Details');
  if (section === 'home' && action !== 'UPDATE') missing.push('What to do = Change (the home page can only be changed)');
  if (section === 'home' && !job.details) missing.push('Details (what to change on the home page)');
  if (missing.length) {
    await setRow(job.id, { status: 'Needs info', preview: '', message: `Please fill in: ${missing.join(', ')}. Then untick and tick Send to agent.` });
    continue;
  }
  const badLink = await privateLinkProblem(job.links);
  if (badLink) {
    await setRow(job.id, {
      status: 'Needs info',
      preview: '',
      message: `This Google link is private: ${badLink} — in Drive choose Share → General access → "Anyone with the link" (Viewer), then untick and tick Send to agent.`,
    });
    continue;
  }

  await setRow(job.id, { status: 'Working…', preview: '', message: 'The agent is making the change.' });
  const text = [
    `Action: ${action}`,
    `Type: ${section}`,
    `Title: ${job.name}`,
    `Notes: ${job.details || '(none)'}`,
    `Links: ${job.links || '(none)'}`,
  ].join('\n');
  const res = runPortfolio(['--id', job.id, '--text', text, ...(DRY ? ['--dry-run'] : [])]);
  const a = res.agent || {};
  const warn = a.warnings?.length ? ` Note: ${a.warnings.join(' ')}` : '';

  if (DRY) {
    log(`[dry-run] ${job.id} → ${res.status}: ${shortMsg(res.summary || res.error)}`);
    continue;
  }
  switch (res.status) {
    case 'awaiting_approval':
      await setRow(job.id, { status: 'Check preview', preview: res.preview_url, message: shortMsg(`${a.summary || ''}${warn} Open the preview, then choose Go live?.`) });
      break;
    case 'needs_info':
      await setRow(job.id, {
        status: 'Needs info',
        preview: '',
        message: shortMsg(`Missing: ${(a.missing_info || []).join('; ') || a.summary}. Add it to Details, then untick and tick Send to agent.`),
      });
      break;
    case 'duplicate':
      await setRow(job.id, { status: 'Already exists', preview: '', message: shortMsg(`${a.summary} Use What to do = Change to edit it.`) });
      break;
    case 'needs_manual':
      await setRow(job.id, { status: 'Needs info', preview: '', message: shortMsg(`Needs a manual change: ${a.summary}`) });
      break;
    default:
      await setRow(job.id, { status: 'Failed', preview: '', message: shortMsg(`Nothing went live. ${res.error || a.summary || 'Unknown error'}`) });
  }
  log(`${job.id} → ${res.status}`);
}
log('Sync done.');

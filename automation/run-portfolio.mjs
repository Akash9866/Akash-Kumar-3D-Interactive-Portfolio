#!/usr/bin/env node
/**
 * run-portfolio.mjs — portfolio update runner with human approval.
 *
 * 1. PROCESS a request (default):
 *      preflight → Claude Code (portfolio-manager skill, locked-down permissions)
 *      → independent verify.sh → git commit → deploy to the PREVIEW site
 *      → check the preview → status "awaiting_approval" + preview link.
 *    The live site is NOT touched.
 *
 * 2. APPROVE (after you have looked at the preview):
 *      verify again → npm run deploy (production) → check the live site.
 *      Publishes everything committed up to now, i.e. every pending update.
 *
 * 3. REJECT: git revert the update's commit → verify → redeploy the preview.
 *
 * Usage:
 *   node automation/run-portfolio.mjs --text "Action: ADD ..." [--id <request-id>] [--dry-run | --no-deploy]
 *   node automation/run-portfolio.mjs --request <file>        [--id <request-id>] [...]
 *   node automation/run-portfolio.mjs --finalize <request-id> --report <file> [--notes <file>] [--no-deploy]
 *   node automation/run-portfolio.mjs --approve <request-id>
 *   node automation/run-portfolio.mjs --reject  <request-id>
 *   node automation/run-portfolio.mjs --status
 *
 *   --dry-run    Claude makes and verifies the change, the diff is shown, then it is reverted.
 *   --no-deploy  Commit the change, deploy nothing.
 *
 * Environment:
 *   PM_BRANCH          branch commits must happen on (default: main)
 *   PM_PREVIEW_BRANCH  Cloudflare preview branch name (default: preview)
 *   PM_MODEL           Claude model alias (default: Claude Code's default)
 *   PM_TIMEOUT_S       max seconds for the Claude run (default: 900)
 *   PM_HOME            state folder (default: ~/.portfolio-agent)
 *
 * The last line printed is always:  PM_RESULT {json}
 * Exit code: 0 = ok (incl. awaiting_approval / needs_info / duplicate), 1 = failed.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const PM_HOME = process.env.PM_HOME || join(homedir(), '.portfolio-agent');
const BRANCH = process.env.PM_BRANCH || 'main';
const PREVIEW_BRANCH = process.env.PM_PREVIEW_BRANCH || 'preview';
const TIMEOUT_S = Number(process.env.PM_TIMEOUT_S || 900);
const CF_PROJECT = 'akashkumar';
const SITE = `https://${CF_PROJECT}.pages.dev`;
const PREVIEW_SITE = `https://${PREVIEW_BRANCH}.${CF_PROJECT}.pages.dev`;
const ALLOWED_FILES = ['src/data', 'public/sitemap.xml', 'functions/_middleware.ts'];
const VERIFY = '.claude/skills/portfolio-manager/scripts/verify.sh';

// Page where a change can be seen. Entries with their own page use it; others (and
// removals, whose page no longer exists) use their section's listing page.
const SECTION_PATH = {
  home: '/',
  profile: '/about',
  contact: '/contact',
  project: '/projects',
  research: '/research',
  internship: '/internships',
  certification: '/certifications',
  achievement: '/leadership',
  leadership: '/leadership',
  education: '/education',
};
const pagePath = (rep) =>
  (rep?.action !== 'REMOVE' && rep?.url_path) || SECTION_PATH[String(rep?.type || '').toLowerCase()] || '';

// ---- args ------------------------------------------------------------------
const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const APPROVE = arg('--approve');
const REJECT = arg('--reject');
const FINALIZE = arg('--finalize');
const STATUS = argv.includes('--status');
const DRY = argv.includes('--dry-run');
const NO_DEPLOY = argv.includes('--no-deploy');
const MODE = FINALIZE ? 'finalize' : APPROVE ? 'approve' : REJECT ? 'reject' : STATUS ? 'status' : DRY ? 'dry-run' : NO_DEPLOY ? 'no-deploy' : 'preview';

const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const clean = (s) => String(s).replace(/[^A-Za-z0-9_.-]/g, '_');
const reqId = clean(FINALIZE || APPROVE || REJECT || arg('--id') || `manual-${stamp}`);

for (const d of ['inbox', 'runs', 'logs']) mkdirSync(join(PM_HOME, d), { recursive: true });
const logFile = join(PM_HOME, 'logs', `${stamp}-${MODE}-${reqId}.log`);
const log = (...m) => {
  const line = `[${new Date().toISOString()}] ${m.join(' ')}`;
  console.log(line);
  writeFileSync(logFile, line + '\n', { flag: 'a' });
};
const appendLog = (title, text) => writeFileSync(logFile, `\n--- ${title} ---\n${text}\n`, { flag: 'a' });

// ---- state: which commits are live, which await approval ---------------------
const STATE_FILE = join(PM_HOME, 'state.json');
const loadState = () => {
  try {
    return JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return { production_commit: null, pending: {}, history: [] };
  }
};
const saveState = (s) => writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
const state = loadState();

const result = {
  request_id: reqId,
  mode: MODE,
  started_at: startedAt.toISOString(),
  status: 'failed',
  summary: '',
  agent: null,
  verify: 'NOT_RUN',
  commit: null,
  preview_url: null,
  deployment_url: null,
  live_check: 'NOT_RUN',
  files_changed: [],
  error: null,
  log_file: logFile,
};

let haveLock = false;
const LOCK = join(PM_HOME, 'run.lock');
const releaseLock = () => {
  if (haveLock) rmSync(LOCK, { recursive: true, force: true });
  haveLock = false;
};

function finish(code) {
  result.finished_at = new Date().toISOString();
  result.duration_s = Math.round((Date.now() - startedAt.getTime()) / 1000);
  writeFileSync(join(PM_HOME, 'runs', `${stamp}-${MODE}-${reqId}.json`), JSON.stringify(result, null, 2));
  notify(result);
  releaseLock();
  console.log('PM_RESULT ' + JSON.stringify(result));
  process.exit(code);
}
function fail(msg) {
  result.status = 'failed';
  result.error = msg;
  result.summary ||= msg;
  log('FAILED:', msg);
  finish(1);
}

const sh = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
const git = (...a) => sh('git', a);

function notify(r) {
  const icon = { success: '✅', awaiting_approval: '👀', rejected: '↩️', failed: '❌' }[r.status] || 'ℹ️';
  const text = `${icon} ${r.request_id}: ${r.summary || r.status}`.slice(0, 200).replace(/["\\]/g, "'");
  sh('osascript', ['-e', `display notification "${text}" with title "Portfolio agent"`]);
}

// ---- status (read-only, no lock) ------------------------------------------------
if (STATUS) {
  console.log(JSON.stringify({ production_commit: state.production_commit, pending: state.pending, preview_site: PREVIEW_SITE }, null, 2));
  process.exit(0);
}

// ---- lock (one run at a time) ------------------------------------------------
try {
  // A lock older than 2 hours is left over from a crashed run.
  if (existsSync(LOCK) && Date.now() - statSync(LOCK).mtimeMs > 2 * 3600_000) rmSync(LOCK, { recursive: true, force: true });
  mkdirSync(LOCK);
  haveLock = true;
} catch {
  console.log('PM_RESULT ' + JSON.stringify({ ...result, error: 'Another run is in progress', summary: 'Another run is in progress' }));
  process.exit(1);
}
process.on('SIGINT', () => fail('Interrupted'));
process.on('SIGTERM', () => fail('Terminated'));

// ---- shared steps --------------------------------------------------------------
function preflight({ needClaude, allowDirty = false }) {
  if (needClaude) {
    if (sh('claude', ['--version']).status !== 0) fail('Claude Code CLI not found on PATH');
    const auth = sh('claude', ['auth', 'status']);
    if (!/"loggedIn":\s*true/.test(auth.stdout || '')) fail('Claude Code is not logged in (run: claude auth login)');
  }
  const branch = git('branch', '--show-current').stdout.trim();
  if (!DRY && branch !== BRANCH) fail(`Repo is on branch "${branch}", expected "${BRANCH}" (set PM_BRANCH)`);
  if (!allowDirty && git('status', '--porcelain').stdout.trim()) fail('Portfolio repo has uncommitted changes; refusing to run');
  log(`Repo clean check (${allowDirty ? 'edits expected' : 'clean'}) on ${branch} @ ${git('rev-parse', '--short', 'HEAD').stdout.trim()}`);
}

function verify(notesFile) {
  log('Running verify.sh…');
  const v = sh('bash', [VERIFY, ...(notesFile ? ['--notes', notesFile] : [])]);
  appendLog('verify', v.stdout + v.stderr);
  result.verify = v.status === 0 ? 'PASS' : 'FAIL';
  return { ok: v.status === 0, errors: (v.stdout.match(/✗ .*/g) || ['see log']).slice(0, 3).join(' | ') };
}

// Deploy the already-built dist/ (verify.sh just ran `npm run build`).
function deploy(target) {
  const args = ['pages', 'deploy', 'dist', '--project-name', CF_PROJECT, '--branch', target === 'production' ? 'main' : PREVIEW_BRANCH, '--commit-dirty=true'];
  log(`Deploying to ${target}…`);
  const d = sh('wrangler', args, { timeout: 600_000 });
  appendLog(`deploy ${target}`, d.stdout + d.stderr);
  if (d.status !== 0) return { ok: false, error: (d.stderr || d.stdout).trim().split('\n').slice(-3).join(' ') };
  const url = ((d.stdout + d.stderr).match(/https:\/\/[a-z0-9-]+\.akashkumar\.pages\.dev/) || [null])[0];
  log(`Deployed: ${url || '(url not parsed)'}`);
  return { ok: true, url };
}

// The site's bundle must contain (or, for REMOVE, no longer contain) the entry id.
async function liveCheck(base, report) {
  const id = report?.entry_id;
  if (!id) return 'SKIPPED';
  const wantPresent = report.action !== 'REMOVE';
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const html = await (await fetch(`${base}/?pmcheck=${Date.now()}`, { cache: 'no-store' })).text();
      const scripts = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
      let found = false;
      for (const s of scripts) {
        if ((await (await fetch(base + s)).text()).includes(id)) { found = true; break; }
      }
      if (found === wantPresent) {
        if (report.url_path && wantPresent) {
          const r = await fetch(base + report.url_path);
          if (!r.ok) return `FAIL (HTTP ${r.status} on ${report.url_path})`;
        }
        return 'PASS';
      }
    } catch (e) {
      log(`check attempt ${attempt} error: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  return `FAIL (${base} does not reflect the change)`;
}

// ================================================================================
// APPROVE: publish everything committed so far to production
// ================================================================================
if (APPROVE) {
  const p = state.pending[reqId];
  if (!p) fail(`No update "${reqId}" is awaiting approval`);
  preflight({ needClaude: false });
  if (git('merge-base', '--is-ancestor', p.commit, 'HEAD').status !== 0) fail(`Commit ${p.commit.slice(0, 7)} is not in the current branch`);
  const head = git('rev-parse', 'HEAD').stdout.trim();
  const included = Object.entries(state.pending).filter(([, x]) => git('merge-base', '--is-ancestor', x.commit, head).status === 0);
  log(`Publishing ${included.map(([k]) => k).join(', ')} (HEAD ${head.slice(0, 7)})`);

  const v = verify(null);
  if (!v.ok) fail('Verification failed: ' + v.errors);
  const d = deploy('production');
  if (!d.ok) fail('Production deploy failed (live site unchanged): ' + d.error);
  result.deployment_url = d.url;
  result.commit = head;
  result.agent = p.report;
  result.live_check = await liveCheck(SITE, p.report);
  log(`Live check: ${result.live_check}`);

  state.production_commit = head;
  for (const [k, x] of included) {
    state.history.push({ request_id: k, ...x, published_at: new Date().toISOString(), production_commit: head });
    delete state.pending[k];
  }
  saveState(state);
  result.published_request_ids = included.map(([k]) => k);
  if (result.live_check.startsWith('FAIL')) fail(`Deployed but live check failed: ${result.live_check}`);
  result.status = 'success';
  result.live_url = SITE + pagePath(p.report);
  result.summary = `Published to ${result.live_url} : ${p.summary}` + (included.length > 1 ? ` (+${included.length - 1} other pending update(s))` : '');
  finish(0);
}

// ================================================================================
// REJECT: revert the update and refresh the preview
// ================================================================================
if (REJECT) {
  const p = state.pending[reqId];
  if (!p) fail(`No update "${reqId}" is awaiting approval`);
  preflight({ needClaude: false });
  const r = git('revert', '--no-edit', p.commit);
  if (r.status !== 0) {
    git('revert', '--abort');
    fail('git revert failed (a later update touches the same lines); resolve by hand: ' + r.stderr.trim());
  }
  result.commit = git('rev-parse', 'HEAD').stdout.trim();
  delete state.pending[reqId];
  state.history.push({ request_id: reqId, ...p, rejected_at: new Date().toISOString(), revert_commit: result.commit });
  saveState(state);
  log(`Reverted ${p.commit.slice(0, 7)} with ${result.commit.slice(0, 7)}`);

  const v = verify(null);
  if (!v.ok) fail('Verification failed after revert: ' + v.errors);
  const d = deploy('preview');
  if (!d.ok) fail('Preview redeploy failed: ' + d.error);
  result.preview_url = PREVIEW_SITE;
  result.status = 'rejected';
  result.summary = `Rejected and reverted: ${p.summary}. Live site was never changed.`;
  finish(0);
}

// Shared helper: stash or revert edits restricted to ALLOWED_FILES.
function revertAllowed(why) {
  if (!git('status', '--porcelain').stdout.trim()) return;
  if (DRY) {
    git('checkout', '--', ...ALLOWED_FILES);
    log('Reverted dry-run changes');
  } else {
    git('stash', 'push', '-m', `portfolio-agent ${reqId}: ${why}`, '--', ...ALLOWED_FILES);
    log(`Changes stashed for inspection ("git stash list"): ${why}`);
  }
}

// Shared helper: verify → commit → preview deploy → live check → awaiting_approval.
async function finalizeReport(report, notesFile, actorLabel) {
  result.agent = report;
  result.summary = report.summary || '';
  log(`Agent status: ${report.status} — ${report.summary}`);

  const changed = git('status', '--porcelain').stdout.trim();
  if (report.status !== 'success') {
    if (changed) revertAllowed(`agent status ${report.status}`);
    result.status = report.status; // needs_info | duplicate | needs_manual | failed
    finish(report.status === 'failed' ? 1 : 0);
  }
  if (!changed) fail('Agent reported success but changed nothing');

  const v = verify(notesFile);
  result.files_changed = git('diff', '--name-only').stdout.trim().split('\n').filter(Boolean);
  if (!v.ok) {
    revertAllowed('verify failed');
    fail('Verification failed: ' + v.errors);
  }
  log(`Verify PASS — changed: ${result.files_changed.join(', ')}`);
  console.log(git('diff', '--stat').stdout);

  if (DRY) {
    result.diff = git('diff').stdout;
    revertAllowed('dry run');
    result.status = 'success';
    result.summary = `[dry run] ${result.summary}`;
    finish(0);
  }

  git('add', '--', ...ALLOWED_FILES);
  const msg = `portfolio: ${report.action} ${report.type} ${report.entry_id || ''} (${reqId})\n\n${report.summary}\n\nAutomated by portfolio-manager (${actorLabel}).`;
  const c = git('commit', '-q', '-m', msg);
  if (c.status !== 0) {
    revertAllowed('commit failed');
    fail('git commit failed: ' + c.stderr.trim());
  }
  result.commit = git('rev-parse', 'HEAD').stdout.trim();
  log(`Committed ${result.commit.slice(0, 7)}`);
  if (NO_DEPLOY) {
    result.status = 'success';
    finish(0);
  }

  const undoCommit = () => {
    const r = git('revert', '--no-edit', result.commit);
    log(r.status === 0 ? `Reverted ${result.commit.slice(0, 7)} (preview step failed)` : `Could not revert ${result.commit.slice(0, 7)}: ${r.stderr.trim()}`);
  };
  const d = deploy('preview');
  if (!d.ok) {
    undoCommit();
    fail('Preview deploy failed, nothing live: ' + d.error);
  }
  result.preview_url = PREVIEW_SITE + pagePath(report);
  result.deployment_url = d.url;
  result.live_check = await liveCheck(PREVIEW_SITE, report);
  log(`Preview check: ${result.live_check}`);
  if (result.live_check.startsWith('FAIL')) {
    undoCommit();
    fail(`Preview check failed, nothing live: ${result.live_check}`);
  }

  state.pending[reqId] = { commit: result.commit, summary: report.summary, report, preview_url: result.preview_url, created_at: new Date().toISOString() };
  saveState(state);
  result.status = 'awaiting_approval';
  result.summary = `Ready for review at ${result.preview_url} — ${report.summary}`;
  finish(0);
}

// ================================================================================
// FINALIZE: verify, commit, and preview-deploy changes made by Antigravity
// ================================================================================
if (FINALIZE) {
  const reportFile = arg('--report');
  if (!reportFile || !existsSync(reportFile)) fail('Missing or unreadable --report <file>');
  if (state.pending[reqId]) fail(`"${reqId}" is already awaiting approval`);
  const notesFile = arg('--notes') || join(PM_HOME, 'inbox', `${reqId}.txt`);
  if (!existsSync(notesFile)) fail(`Missing notes file: ${notesFile}`);
  const requestText = readFileSync(notesFile, 'utf8');
  if (/^Type:\s*home\b/im.test(requestText)) process.env.PM_ALLOW_HOMEPAGE_CHANGE = '1';
  preflight({ needClaude: false, allowDirty: true });

  let report;
  try {
    report = JSON.parse(readFileSync(reportFile, 'utf8'));
  } catch (e) {
    revertAllowed('invalid report JSON');
    fail(`Invalid JSON in report file ${reportFile}: ${e.message}`);
  }
  if (!report || typeof report !== 'object' || !report.status) {
    revertAllowed('missing report status');
    fail('Report JSON must include a "status" field');
  }
  await finalizeReport(report, notesFile, 'Antigravity');
}

// ================================================================================
// PROCESS a request (Claude Code CLI fallback)
// ================================================================================
let requestText = arg('--text');
if (!requestText && arg('--request')) requestText = readFileSync(arg('--request'), 'utf8');
if (!requestText?.trim()) fail('No request given (use --request <file> or --text "...")');
if (state.pending[reqId]) fail(`"${reqId}" is already awaiting approval`);
// A home-page request may change which project is featured (projectsData[0]).
if (/^Type:\s*home\b/im.test(requestText)) process.env.PM_ALLOW_HOMEPAGE_CHANGE = '1';
const notesFile = join(PM_HOME, 'inbox', `${reqId}.txt`);
writeFileSync(notesFile, requestText);
log(`Request ${reqId} (${MODE})`);
preflight({ needClaude: true });

const revert = revertAllowed;

// ---- run Claude Code -------------------------------------------------------------
const prompt = `Use the portfolio-manager skill to handle the portfolio update request below.

Request id: ${reqId}
Notes file (pass it to verify.sh --notes): ${notesFile}

You are running unattended: nobody can answer questions. If required information
is missing or the request is ambiguous, stop with status "needs_info" and change nothing.
Do not commit, push or deploy; the runner does that after you report.
End with the JSON report block described in the skill.

<request>
${requestText.trim()}
</request>`;

const claudeArgs = [
  '-p', prompt,
  '--output-format', 'json',
  '--permission-mode', 'dontAsk',
  '--tools', 'Read,Edit,Glob,Grep,Bash,Skill',
  '--settings', join(HERE, 'claude-settings.json'),
  '--setting-sources', 'project',
  '--strict-mcp-config',
  '--no-session-persistence',
];
if (process.env.PM_MODEL) claudeArgs.push('--model', process.env.PM_MODEL);

log('Starting Claude Code…');
const claudeOut = await new Promise((res) => {
  const child = spawn('claude', claudeArgs, { cwd: REPO, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const t = setTimeout(() => {
    child.kill('SIGTERM');
    err += `\nTimed out after ${TIMEOUT_S}s`;
  }, TIMEOUT_S * 1000);
  child.on('close', (code) => {
    clearTimeout(t);
    res({ code, out, err });
  });
});
appendLog('claude stdout', claudeOut.out);
appendLog('claude stderr', claudeOut.err);

let envelope;
try {
  envelope = JSON.parse(claudeOut.out);
} catch {
  revert('claude run failed');
  fail(`Claude Code did not return JSON (exit ${claudeOut.code}): ${claudeOut.err.trim().slice(-300)}`);
}
result.claude = {
  is_error: envelope.is_error,
  num_turns: envelope.num_turns,
  duration_s: Math.round((envelope.duration_ms || 0) / 1000),
  api_equivalent_cost_usd: envelope.total_cost_usd, // informational: covered by the Pro plan, not charged
  permission_denials: (envelope.permission_denials || []).length,
};
if (envelope.is_error) {
  revert('claude reported an error');
  fail(`Claude Code error: ${String(envelope.result || envelope.subtype).slice(0, 300)}`);
}

const blocks = [...String(envelope.result || '').matchAll(/```json\s*([\s\S]*?)```/g)];
let report;
try {
  report = JSON.parse(blocks.at(-1)[1]);
} catch {
  revert('no report');
  fail('Claude finished without a valid JSON report');
}
await finalizeReport(report, notesFile, 'Claude Code');

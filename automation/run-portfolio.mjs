#!/usr/bin/env node
/**
 * run-portfolio.mjs — runs ONE portfolio update request end to end:
 *
 *   preflight → Claude Code (portfolio-manager skill, locked-down permissions)
 *   → independent verify.sh → git commit → npm run deploy → live check
 *
 * Usage:
 *   node automation/run-portfolio.mjs --request <file> [--id <request-id>] [--dry-run | --no-deploy]
 *   node automation/run-portfolio.mjs --text "Action: ADD ..." [--id ...] [...]
 *
 *   --dry-run    Claude makes the change and it is verified, the diff is shown,
 *                then everything is reverted. No commit, no deploy.
 *   --no-deploy  Commit the change but do not deploy.
 *   (default)    Commit and deploy to production, then check the live site.
 *
 * Environment:
 *   PM_BRANCH     branch commits/deploys must happen on (default: main)
 *   PM_MODEL      Claude model alias (default: Claude Code's default)
 *   PM_TIMEOUT_S  max seconds for the Claude run (default: 900)
 *   PM_HOME       state folder (default: ~/.portfolio-agent)
 *
 * The last line printed is always:  PM_RESULT {json}
 * Exit code: 0 = success (or a clean needs_info/duplicate), 1 = failed.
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
const TIMEOUT_S = Number(process.env.PM_TIMEOUT_S || 900);
const SITE = 'https://akashkumar.pages.dev';
const ALLOWED_FILES = ['src/data', 'public/sitemap.xml', 'functions/_middleware.ts'];

// ---- args ------------------------------------------------------------------
const argv = process.argv.slice(2);
const arg = (name) => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};
const DRY = argv.includes('--dry-run');
const NO_DEPLOY = argv.includes('--no-deploy');
const MODE = DRY ? 'dry-run' : NO_DEPLOY ? 'no-deploy' : 'deploy';

const startedAt = new Date();
const stamp = startedAt.toISOString().replace(/[:.]/g, '-');
const reqId = (arg('--id') || `manual-${stamp}`).replace(/[^A-Za-z0-9_.-]/g, '_');

for (const d of ['inbox', 'runs', 'logs']) mkdirSync(join(PM_HOME, d), { recursive: true });
const logFile = join(PM_HOME, 'logs', `${stamp}-${reqId}.log`);
const log = (...m) => {
  const line = `[${new Date().toISOString()}] ${m.join(' ')}`;
  console.log(line);
  writeFileSync(logFile, line + '\n', { flag: 'a' });
};

const result = {
  request_id: reqId,
  mode: MODE,
  started_at: startedAt.toISOString(),
  status: 'failed',
  summary: '',
  agent: null,
  verify: 'NOT_RUN',
  commit: null,
  deployment_url: null,
  live_check: 'NOT_RUN',
  files_changed: [],
  error: null,
  log_file: logFile,
};

function finish(code) {
  result.finished_at = new Date().toISOString();
  result.duration_s = Math.round((Date.now() - startedAt.getTime()) / 1000);
  writeFileSync(join(PM_HOME, 'runs', `${stamp}-${reqId}.json`), JSON.stringify(result, null, 2));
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
  const icon = r.status === 'success' ? '✅' : r.status === 'failed' ? '❌' : 'ℹ️';
  const text = `${icon} ${r.request_id}: ${r.summary || r.status}`.slice(0, 200).replace(/["\\]/g, "'");
  sh('osascript', ['-e', `display notification "${text}" with title "Portfolio agent"`]);
}

// ---- lock (one run at a time) ------------------------------------------------
const LOCK = join(PM_HOME, 'run.lock');
let haveLock = false;
function releaseLock() {
  if (haveLock) rmSync(LOCK, { recursive: true, force: true });
  haveLock = false;
}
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

// ---- request ------------------------------------------------------------------
let requestText = arg('--text');
if (!requestText && arg('--request')) requestText = readFileSync(arg('--request'), 'utf8');
if (!requestText?.trim()) fail('No request given (use --request <file> or --text "...")');
const notesFile = join(PM_HOME, 'inbox', `${reqId}.txt`);
writeFileSync(notesFile, requestText);
log(`Request ${reqId} (${MODE})`);

// ---- preflight ------------------------------------------------------------------
if (sh('claude', ['--version']).status !== 0) fail('Claude Code CLI not found on PATH');
const auth = sh('claude', ['auth', 'status']);
if (!/"loggedIn":\s*true/.test(auth.stdout || '')) fail('Claude Code is not logged in (run: claude, then /login)');
const branch = git('branch', '--show-current').stdout.trim();
if (!DRY && branch !== BRANCH) fail(`Repo is on branch "${branch}", expected "${BRANCH}" (set PM_BRANCH)`);
if (git('status', '--porcelain').stdout.trim()) fail('Portfolio repo has uncommitted changes; refusing to run');
const headBefore = git('rev-parse', 'HEAD').stdout.trim();
log(`Repo clean on ${branch} @ ${headBefore.slice(0, 7)}`);

const revert = (why) => {
  if (!git('status', '--porcelain').stdout.trim()) return;
  if (DRY) {
    git('checkout', '--', ...ALLOWED_FILES);
    log('Reverted dry-run changes');
  } else {
    git('stash', 'push', '-m', `portfolio-agent ${reqId}: ${why}`, '--', ...ALLOWED_FILES);
    log(`Changes stashed for inspection ("git stash list"): ${why}`);
  }
};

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
writeFileSync(logFile, `\n--- claude stdout ---\n${claudeOut.out}\n--- claude stderr ---\n${claudeOut.err}\n`, { flag: 'a' });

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
  api_equivalent_cost_usd: envelope.total_cost_usd, // informational: billed to the Pro plan, not charged
};
if (envelope.is_error) {
  revert('claude reported an error');
  fail(`Claude Code error: ${String(envelope.result || envelope.subtype).slice(0, 300)}`);
}

// The skill ends with one ```json block — take the last one.
const blocks = [...String(envelope.result || '').matchAll(/```json\s*([\s\S]*?)```/g)];
let report;
try {
  report = JSON.parse(blocks.at(-1)[1]);
} catch {
  revert('no report');
  fail('Claude finished without a valid JSON report');
}
result.agent = report;
result.summary = report.summary || '';
log(`Agent status: ${report.status} — ${report.summary}`);

// ---- non-change outcomes -------------------------------------------------------------
const changed = git('status', '--porcelain').stdout.trim();
if (report.status !== 'success') {
  if (changed) revert(`agent status ${report.status}`);
  result.status = report.status; // needs_info | duplicate | needs_manual | failed
  finish(report.status === 'failed' ? 1 : 0);
}
if (!changed) fail('Agent reported success but changed nothing');

// ---- independent verification (never trust the agent's own claim) ------------------
log('Running verify.sh…');
const v = sh('bash', ['.claude/skills/portfolio-manager/scripts/verify.sh', '--notes', notesFile]);
writeFileSync(logFile, `\n--- verify ---\n${v.stdout}\n${v.stderr}\n`, { flag: 'a' });
result.verify = v.status === 0 ? 'PASS' : 'FAIL';
result.files_changed = git('diff', '--name-only').stdout.trim().split('\n').filter(Boolean);
if (v.status !== 0) {
  revert('verify failed');
  fail('Verification failed: ' + (v.stdout.match(/✗ .*/g) || ['see log']).slice(0, 3).join(' | '));
}
log(`Verify PASS — changed: ${result.files_changed.join(', ')}`);
const diff = git('diff', '--stat').stdout;
console.log(diff);

if (DRY) {
  result.diff = git('diff').stdout;
  revert('dry run');
  result.status = 'success';
  result.summary = `[dry run] ${result.summary}`;
  finish(0);
}

// ---- commit -------------------------------------------------------------------------------
git('add', '--', ...ALLOWED_FILES);
const msg = `portfolio: ${report.action} ${report.type} ${report.entry_id || ''} (${reqId})\n\n${report.summary}\n\nAutomated by portfolio-manager (Claude Code).`;
const c = git('commit', '-q', '-m', msg);
if (c.status !== 0) {
  revert('commit failed');
  fail('git commit failed: ' + c.stderr.trim());
}
result.commit = git('rev-parse', 'HEAD').stdout.trim();
log(`Committed ${result.commit.slice(0, 7)}`);
if (NO_DEPLOY) {
  result.status = 'success';
  finish(0);
}

// ---- deploy (existing mechanism: npm run deploy → wrangler pages deploy) -------------------
log('Deploying with npm run deploy…');
const d = sh('npm', ['run', 'deploy'], { timeout: 600_000 });
writeFileSync(logFile, `\n--- deploy ---\n${d.stdout}\n${d.stderr}\n`, { flag: 'a' });
if (d.status !== 0) {
  // Commit stays (site source is valid and verified); the next run or a manual
  // `npm run deploy` will publish it. Live site is unchanged.
  result.status = 'failed';
  fail('Deploy failed (change is committed but not live): ' + (d.stderr || d.stdout).trim().split('\n').slice(-3).join(' '));
}
result.deployment_url = ((d.stdout + d.stderr).match(/https:\/\/[a-z0-9-]+\.akashkumar\.pages\.dev/) || [null])[0];
log(`Deployed: ${result.deployment_url || '(url not parsed)'}`);

// ---- live check: the production bundle must contain (or no longer contain) the entry id -----
async function liveCheck() {
  const id = report.entry_id;
  if (!id) return 'SKIPPED';
  const wantPresent = report.action !== 'REMOVE';
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      const html = await (await fetch(`${SITE}/?pmcheck=${Date.now()}`, { cache: 'no-store' })).text();
      const scripts = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
      let found = false;
      for (const s of scripts) {
        const js = await (await fetch(SITE + s)).text();
        if (js.includes(id)) { found = true; break; }
      }
      if (found === wantPresent) {
        if (report.url_path && wantPresent) {
          const r = await fetch(SITE + report.url_path);
          if (!r.ok) return `FAIL (HTTP ${r.status} on ${report.url_path})`;
        }
        return 'PASS';
      }
    } catch (e) {
      log(`live check attempt ${attempt} error: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 10_000));
  }
  return 'FAIL (production does not reflect the change yet)';
}
result.live_check = await liveCheck();
log(`Live check: ${result.live_check}`);
result.status = result.live_check.startsWith('FAIL') ? 'failed' : 'success';
if (result.status === 'failed') result.error = `Deployed but live check failed: ${result.live_check}`;
finish(result.status === 'success' ? 0 : 1);

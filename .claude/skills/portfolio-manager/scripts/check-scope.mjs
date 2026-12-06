#!/usr/bin/env node
/**
 * check-scope.mjs — fails if the working tree changes anything outside the
 * files the portfolio-manager agent is allowed to touch.
 *
 * Allowed:
 *   src/data/{projects,internships,research,education,profile,contact}.ts
 *   public/sitemap.xml
 *   functions/_middleware.ts   (ONLY inside the ROUTE_META object)
 *
 * Usage: node check-scope.mjs [--json]
 * Exit code 0 = in scope, 1 = out of scope / error.
 */
import { execFileSync } from 'node:child_process';

const ALLOWED = new Set([
  'src/data/projects.ts',
  'src/data/internships.ts',
  'src/data/research.ts',
  'src/data/education.ts',
  'src/data/profile.ts',
  'src/data/contact.ts',
  'public/sitemap.xml',
  'functions/_middleware.ts',
]);
const MIDDLEWARE = 'functions/_middleware.ts';

const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const root = git('rev-parse', '--show-toplevel').trim();
process.chdir(root);

// Every changed path vs HEAD: staged, unstaged and untracked.
const entries = git('status', '--porcelain=v1', '-z', '--untracked-files=all')
  .split('\0')
  .filter(Boolean);
const changed = [];
for (let i = 0; i < entries.length; i++) {
  const e = entries[i];
  const code = e.slice(0, 2);
  changed.push(e.slice(3));
  if (code.includes('R') || code.includes('C')) {
    changed.push(entries[++i]); // rename source path
  }
}

const errors = [];
for (const p of changed) {
  if (!ALLOWED.has(p)) errors.push(`Not allowed to change: ${p}`);
}

// Middleware: everything outside ROUTE_META must be byte-identical to HEAD.
function stripRouteMeta(src) {
  const start = src.indexOf('const ROUTE_META');
  if (start === -1) return null;
  const end = src.indexOf('\n};\n', start);
  if (end === -1) return null;
  return src.slice(0, start) + src.slice(end + 4);
}
if (changed.includes(MIDDLEWARE)) {
  let head = '';
  try {
    head = git('show', `HEAD:${MIDDLEWARE}`);
  } catch {
    errors.push(`${MIDDLEWARE} is not in HEAD`);
  }
  const { readFileSync } = await import('node:fs');
  const now = readFileSync(MIDDLEWARE, 'utf8');
  const a = stripRouteMeta(head);
  const b = stripRouteMeta(now);
  if (a === null || b === null) {
    errors.push(`${MIDDLEWARE}: could not locate the ROUTE_META block`);
  } else if (a !== b) {
    errors.push(`${MIDDLEWARE}: changes outside ROUTE_META are not allowed`);
  }
}

const result = { ok: errors.length === 0, changed, errors };
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(result, null, 2));
} else {
  console.log(`Scope check: ${result.ok ? 'PASS' : 'FAIL'}`);
  for (const p of changed) console.log(`  changed: ${p}`);
  for (const e of errors) console.log(`  ✗ ${e}`);
}
process.exit(result.ok ? 0 : 1);

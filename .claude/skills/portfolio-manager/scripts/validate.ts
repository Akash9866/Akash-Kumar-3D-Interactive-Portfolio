/**
 * validate.ts — content & consistency checks for the portfolio data files.
 *
 * Run from anywhere inside the repo:
 *   npx tsx .claude/skills/portfolio-manager/scripts/validate.ts [--notes <file>] [--json]
 *
 * --notes <file>  The raw notes the change was made from. Every number that
 *                 appears in NEW text must also appear in the notes, so the
 *                 agent cannot invent metrics.
 *
 * Errors fail the run (exit 1). Warnings are reported but do not fail.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const notesIdx = args.indexOf('--notes');
const notesPath = notesIdx >= 0 ? args[notesIdx + 1] : null;

const git = (...a: string[]) =>
  execFileSync('git', a, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const root = git('rev-parse', '--show-toplevel').trim();

const errors: string[] = [];
const warnings: string[] = [];

const DATA_FILES = ['projects', 'internships', 'research', 'education', 'profile', 'contact'];

type Data = Record<string, any>;

async function loadData(base: string): Promise<Data> {
  const out: Data = {};
  for (const f of DATA_FILES) {
    const p = join(base, 'src/data', `${f}.ts`);
    if (!existsSync(p)) continue;
    Object.assign(out, await import(pathToFileURL(p).href));
  }
  return out;
}

async function loadHeadData(): Promise<Data | null> {
  const dir = mkdtempSync(join(tmpdir(), 'pm-head-'));
  mkdirSync(join(dir, 'src/data'), { recursive: true });
  mkdirSync(join(dir, 'src/types'), { recursive: true });
  try {
    writeFileSync(join(dir, 'src/types/index.ts'), git('show', 'HEAD:src/types/index.ts'));
    for (const f of DATA_FILES) {
      try {
        writeFileSync(join(dir, 'src/data', `${f}.ts`), git('show', `HEAD:src/data/${f}.ts`));
      } catch {
        /* file not in HEAD */
      }
    }
    return await loadData(dir);
  } catch {
    return null;
  }
}

function collectStrings(v: unknown, acc: string[] = []): string[] {
  if (typeof v === 'string') acc.push(v);
  else if (Array.isArray(v)) v.forEach((x) => collectStrings(x, acc));
  else if (v && typeof v === 'object') Object.values(v).forEach((x) => collectStrings(x, acc));
  return acc;
}

const norm = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

const ID_PREFIX: Record<string, string> = {
  projectsData: 'proj-',
  researchData: 'res-',
  internshipsData: 'int-',
  educationData: 'edu-',
  leadershipData: 'lead-',
  certificationsData: 'cert-',
  achievementsData: 'ach-',
};
const TITLE_FIELD: Record<string, string> = {
  projectsData: 'title',
  researchData: 'title',
  internshipsData: 'company',
  educationData: 'degree',
  leadershipData: 'role',
  certificationsData: 'title',
  achievementsData: 'title',
};
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PROJECT_FILTERS = [
  'Financial Analysis',
  'Social Innovation',
  'Product Innovation',
  'Business Operations',
  'Entrepreneurship',
];
const BANNED = [
  'leverag', 'cutting-edge', 'cutting edge', 'state-of-the-art', 'seamless', 'synerg',
  'passionate', 'spearheaded', 'revolutioni', 'game-chang', 'game chang', 'delve',
  'robust', 'world-class', 'unlock', 'empower', 'elevate', "in today's", 'in today’s',
  'fast-paced', 'tapestry', 'holistic', 'paradigm', 'groundbreaking', 'unparalleled',
  'best-in-class', 'transformative', 'harness',
  // team-size labels the owner does not want on the site
  'group project', 'team project', 'individual project', 'my team and i',
];

const cur = await loadData(root);
const head = await loadHeadData();
if (!head) warnings.push('Could not load HEAD data; change-based checks skipped.');

// ---- 1. Structural checks on every array ---------------------------------
for (const [name, prefix] of Object.entries(ID_PREFIX)) {
  const arr: any[] = cur[name];
  if (!Array.isArray(arr)) {
    errors.push(`${name} is missing or not an array`);
    continue;
  }
  const ids = new Set<string>();
  const titles = new Map<string, string>();
  for (const item of arr) {
    if (!item.id || typeof item.id !== 'string') errors.push(`${name}: entry without id`);
    else {
      if (ids.has(item.id)) errors.push(`${name}: duplicate id "${item.id}"`);
      ids.add(item.id);
      if (!item.id.startsWith(prefix)) errors.push(`${name}: id "${item.id}" must start with "${prefix}"`);
      if (!SLUG_RE.test(item.id)) errors.push(`${name}: id "${item.id}" must be lowercase-kebab-case`);
    }
    const t = item[TITLE_FIELD[name]];
    if (!t || !String(t).trim()) errors.push(`${name}: "${item.id}" has an empty ${TITLE_FIELD[name]}`);
    else {
      const key = norm(String(t)) + (name === 'internshipsData' ? `|${norm(item.role || '')}` : '');
      if (titles.has(key)) errors.push(`${name}: "${item.id}" duplicates "${titles.get(key)}" (same ${TITLE_FIELD[name]})`);
      titles.set(key, item.id);
    }
  }
}

// ---- 2. Slugs, projects, research ------------------------------------------
const projects: any[] = cur.projectsData ?? [];
const research: any[] = cur.researchData ?? [];
for (const [name, arr] of [['projectsData', projects], ['researchData', research]] as const) {
  const slugs = new Set<string>();
  for (const it of arr) {
    if (!SLUG_RE.test(it.slug || '')) errors.push(`${name}: "${it.id}" has invalid slug "${it.slug}"`);
    if (slugs.has(it.slug)) errors.push(`${name}: duplicate slug "${it.slug}"`);
    slugs.add(it.slug);
    if (!it.summary?.trim()) errors.push(`${name}: "${it.id}" has an empty summary`);
  }
}
for (const p of projects) {
  if (!p.tagline?.trim()) errors.push(`projectsData: "${p.id}" has an empty tagline`);
  if (!p.category?.trim()) errors.push(`projectsData: "${p.id}" has an empty category`);
  if (!Array.isArray(p.tags) || p.tags.length < 2) errors.push(`projectsData: "${p.id}" needs at least 2 tags`);
  const w = words(p.summary || '');
  if (w < 40 || w > 130) warnings.push(`projectsData: "${p.id}" summary is ${w} words (house range 50–110)`);
  if (words(p.tagline || '') > 30) warnings.push(`projectsData: "${p.id}" tagline is over 30 words`);
  const cat = `${p.category} ${(p.tags || []).join(' ')}`.toLowerCase();
  if (!PROJECT_FILTERS.some((f) => cat.includes(f.toLowerCase())))
    warnings.push(`projectsData: "${p.id}" matches no Projects-page filter (${PROJECT_FILTERS.join(', ')}); it will only show under "All"`);
  // Only these slugs have a hand-built full-study modal; any other project with
  // hasFullStudy: true would open the Nestlé study (ProjectDetailPage fallback).
  const FULL_STUDY_SLUGS = [
    'nestle-india-financial-business-analysis',
    'mumbai-cleanliness-waste-management',
    'dps-cafe-operations-observation',
  ];
  if (p.hasFullStudy && !FULL_STUDY_SLUGS.includes(p.slug))
    errors.push(`projectsData: "${p.id}" sets hasFullStudy: true but has no full-study modal (it would open the Nestlé study)`);
  if (p.hasFullDocument && !p.documentPath)
    errors.push(`projectsData: "${p.id}" sets hasFullDocument: true without a documentPath (card would say "PDF attached" with no PDF)`);
  if (p.keyOutcomes && (p.keyOutcomes.length < 1 || p.keyOutcomes.length > 4))
    warnings.push(`projectsData: "${p.id}" should have 1–4 keyOutcomes (cards are laid out for 4)`);
}

// ---- 3. URLs ---------------------------------------------------------------
const URL_FIELDS = ['prototypeUrl', 'prototypeEmbedUrl', 'doiOrLink', 'certificateUrl', 'coverImage', 'documentPath', 'certificatePath'];
for (const name of Object.keys(ID_PREFIX)) {
  for (const it of cur[name] ?? []) {
    for (const f of URL_FIELDS) {
      const v = it[f];
      if (v && typeof v === 'string' && !v.startsWith('/') && !/^https:\/\/[^\s]+$/.test(v))
        errors.push(`${name}: "${it.id}".${f} must be an https:// URL or a /site-path (got "${v}")`);
    }
  }
}

// ---- 4. Sitemap + middleware stay in sync with project/research slugs ---------
const wantPaths = new Set([
  ...projects.map((p) => `/projects/${p.slug}`),
  ...research.map((r) => `/research/${r.slug}`),
]);
const sitemap = readFileSync(join(root, 'public/sitemap.xml'), 'utf8');
const opens = (sitemap.match(/<url>/g) || []).length;
const closes = (sitemap.match(/<\/url>/g) || []).length;
if (opens !== closes || !sitemap.trim().endsWith('</urlset>')) errors.push('public/sitemap.xml is malformed');
const sitemapPaths = new Set(
  [...sitemap.matchAll(/<loc>https:\/\/akashkumar\.pages\.dev(\/(?:projects|research)\/[^<]+)<\/loc>/g)].map((m) => m[1]),
);
const mw = readFileSync(join(root, 'functions/_middleware.ts'), 'utf8');
const mwPaths = new Set([...mw.matchAll(/'(\/(?:projects|research)\/[^']+)'\s*:/g)].map((m) => m[1]));
for (const p of wantPaths) {
  if (!sitemapPaths.has(p)) errors.push(`public/sitemap.xml is missing ${p}`);
  if (!mwPaths.has(p)) errors.push(`functions/_middleware.ts ROUTE_META is missing ${p}`);
}
for (const p of sitemapPaths) if (!wantPaths.has(p)) errors.push(`public/sitemap.xml lists ${p}, which no longer exists`);
for (const p of mwPaths) if (!wantPaths.has(p)) errors.push(`functions/_middleware.ts lists ${p}, which no longer exists`);

// ---- 5. Change-based checks (vs HEAD) ---------------------------------------
let newStrings: string[] = [];
if (head) {
  // Home page hero is projectsData[0]; it must not change by accident.
  const h0 = head.projectsData?.[0]?.id;
  if (h0 && projects[0]?.id !== h0 && process.env.PM_ALLOW_HOMEPAGE_CHANGE !== '1')
    errors.push(`projectsData[0] changed from "${h0}" to "${projects[0]?.id}". The first project is the home-page hero: append new projects at the END.`);

  const old = new Set(collectStrings(head));
  newStrings = collectStrings(cur).filter((s) => !old.has(s));

  for (const s of newStrings) {
    const low = s.toLowerCase();
    for (const b of BANNED) if (low.includes(b)) errors.push(`Generic/AI phrasing "${b}" in new text: "${s.slice(0, 90)}…"`);
    if (/\b(TBD|TODO|lorem|ipsum|XXX)\b/i.test(s)) errors.push(`Placeholder text in new content: "${s.slice(0, 90)}"`);
  }

  if (notesPath) {
    const notes = readFileSync(notesPath, 'utf8');
    const numIn = (s: string) => (s.replace(/#[0-9a-fA-F]{6}\b/g, '').match(/\d+(?:[.,]\d+)*/g) || []).map((n) => n.replace(/,/g, ''));
    const allowed = new Set(numIn(notes));
    // Today's date parts are allowed (sitemap lastmod is not data, but be lenient on years).
    const missing = new Set<string>();
    for (const s of newStrings) for (const n of numIn(s)) if (!allowed.has(n)) missing.add(n);
    for (const n of missing)
      errors.push(`Number "${n}" appears in new content but not in the notes — possible invented metric`);
  }
}

// ---- Report ----------------------------------------------------------------
const result = {
  ok: errors.length === 0,
  errors,
  warnings,
  counts: Object.fromEntries(Object.keys(ID_PREFIX).map((k) => [k, (cur[k] ?? []).length])),
  newTextFragments: newStrings.length,
};
if (asJson) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`Content validation: ${result.ok ? 'PASS' : 'FAIL'}`);
  console.log(`  entries: ${Object.entries(result.counts).map(([k, v]) => `${k.replace('Data', '')}=${v}`).join(' ')}`);
  for (const e of errors) console.log(`  ✗ ${e}`);
  for (const w of warnings) console.log(`  ⚠ ${w}`);
}
process.exit(result.ok ? 0 : 1);

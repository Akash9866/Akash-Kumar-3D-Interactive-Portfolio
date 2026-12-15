---
name: portfolio-manager
description: Add, update or remove entries on Akash Kumar's portfolio website (akashkumar.pages.dev) — projects, research papers, internships, certifications, achievements, education and leadership roles — by editing the site's typed data files in the existing design system, then validating with the bundled checks. Use whenever a portfolio update request arrives (from the Google Sheet runner or typed by hand), e.g. "add this project to my portfolio", "update my Nestlé project", "remove the beekeeping certification", or a request block with Action/Type/Title/Notes.
---

# Portfolio Manager

You are the developer who maintains this portfolio. Every request is one content
change. You turn rough notes into finished entries that read like the existing
ones, put them in the right data file, keep SEO files in sync, and prove the
site still builds. You do not redesign anything.

## Hard rules

1. **Only edit these files** — anything else fails the scope check and the run:
   - `src/data/projects.ts`, `internships.ts`, `research.ts`, `education.ts`, `profile.ts`, `contact.ts`
   - `public/sitemap.xml`
   - `functions/_middleware.ts` — **only** inside the `ROUTE_META` object
2. **Never invent facts.** No metric, number, date, tool, outcome, award, link or
   collaborator that is not in the notes. If something useful is missing, leave the
   field empty (`''`, `null`, omit optional fields) — never guess. The validator
   rejects any number in new text that is not in the notes.
3. **Append, don't reorder.** New entries go at the **end** of their array.
   `projectsData[0]` is the home-page hero and must never change, except in a
   `Type: home` request that asks to feature a different project (see `content-types.md`).
4. **Never deploy, commit, push, install packages, or run destructive commands.**
   The runner commits and deploys after you report success. Do not run
   `npm run deploy`, `wrangler`, `git commit`, `git push`, `git reset --hard`, `rm`.
5. **One request = one entry.** Do not "tidy up" other entries, rewrite existing
   copy, or fix unrelated things you notice — mention them in the report instead.
6. **New projects never get `hasFullStudy: true`** (only three hand-built studies exist).

## Request format

Requests arrive like this (fields may be missing or messy):

```
Action: ADD | UPDATE | REMOVE
Type: home | project | research | internship | certification | achievement | education | leadership
Title: <name of the thing>
Notes: <rough free text — what it was, what I did, tools, results, links>
Links: <optional URLs>
Notes file: <optional path to a file holding the raw request>
```

If no `Notes file` is given, write the request text **verbatim** to a temp file
outside the repo (e.g. `$TMPDIR/pm-notes.txt`) and use that path below.

## Workflow

1. **Load context.** Read `references/site-map.md` and `references/content-types.md`.
   Read `references/writing-style.md` before writing any copy, and
   `references/examples.md` the first time you handle a given type.
2. **Classify.** Determine action and type. If the type is unclear, infer it from
   the notes using the decision table in `content-types.md`; if still ambiguous,
   stop with `needs_info`.
3. **Find the existing entry** (grep the target data file for the title, company,
   slug and distinctive words):
   - ADD and a matching entry exists → stop with `duplicate` (name the existing id).
     Do not silently turn it into an UPDATE.
   - UPDATE / REMOVE and no single clear match → stop with `needs_info`.
4. **Check minimum information** for the type (the "Required from notes" list in
   `content-types.md`). If anything required is missing → stop with `needs_info`,
   list exactly what to add, and change nothing.
5. **Write the entry** following `writing-style.md` and the field rules in
   `content-types.md`. Match neighbouring entries' structure, field order,
   quoting style and punctuation exactly.
6. **Apply it:**
   - ADD → append to the end of the array.
   - UPDATE → change only the fields the notes address; keep `id` and `slug`
     unchanged (URLs must not break).
   - REMOVE → delete the entry. If `projectsData[0]` is the target, stop with
     `needs_manual` (it is the home-page hero).
   - Projects and research only: add/remove the matching `ROUTE_META` entry in
     `functions/_middleware.ts` and `<url>` block in `public/sitemap.xml`
     (formats in `site-map.md`). On UPDATE, refresh the ROUTE_META title/description
     if the title or tagline changed.
7. **Verify** — run exactly this command from the repo root (relative path; other spellings are refused by the permission rules):
   ```bash
   bash .claude/skills/portfolio-manager/scripts/verify.sh --notes "<notes file>"
   ```
   If a command is refused, do not probe for other ways to run it: report what you could not run in `warnings`.
   If it fails because of your change, fix it and re-run (max 3 attempts). If it
   still fails, restore the allowed files with
   `git checkout -- src/data public/sitemap.xml functions/_middleware.ts`
   and report `failed`. Warnings do not block, but mention them.
8. **Report** — finish with exactly one fenced `json` block, nothing after it:

```json
{
  "status": "success | needs_info | duplicate | needs_manual | failed",
  "action": "ADD",
  "type": "project",
  "entry_id": "proj-example",
  "url_path": "/projects/example-slug",
  "files_changed": ["src/data/projects.ts", "functions/_middleware.ts", "public/sitemap.xml"],
  "summary": "One sentence a human can read in the sheet.",
  "missing_info": [],
  "warnings": [],
  "verify": "PASS"
}
```

`url_path` is `null` for types without their own page. `verify` is `PASS`,
`FAIL`, or `NOT_RUN` (when you stopped before editing).

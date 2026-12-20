# Content types — what goes where, and how to fill every field

Always open `src/types/index.ts` for the exact interface, and copy the field
order of the last existing entry in the same array.

## Which type is it?

| The notes describe… | Type | Array |
|---|---|---|
| Something I built, analysed, researched for a course/client/myself, or a venture/startup | project | `projectsData` |
| A paper, publication, conference proceedings, thesis, research study | research | `researchData` |
| An internship, job, freelance or part-time role at an organisation | internship | `internshipsData` |
| A course, certificate, programme completion, training, workshop attended | certification | `certificationsData` |
| A prize, rank, selection, grant, finalist place, scholarship, competition result | achievement | `achievementsData` |
| A degree / school qualification | education | `educationData` |
| A club, society, volunteering or captain/lead role | leadership | `leadershipData` |

A workshop where a prize was won can be both: add the certification **and** the
achievement only if the notes ask for both; otherwise pick the one the notes emphasise.

## Links and documents (the `Links:` line)

Put each link where the site already shows it — never invent a link, and never put a
link in body text:

| Link | Type | Field | What the site shows |
|---|---|---|---|
| Google Drive / PDF of a report, case study, deck | project | `documentPath` **and** `hasFullDocument: true` | "View / Download Report (PDF)" button + "PDF attached" badge |
| Live app / website / demo | project | `prototypeUrl` + `prototypeType: 'web_app'` + `prototypeTitle` | "Launch Live Prototype" button |
| Figma prototype | project | `prototypeUrl` + `prototypeType: 'figma'` (only if `prototypeUrl` is empty) | prototype button |
| Certificate (Drive/PDF/issuer verification link) | certification | `certificateUrl` | "View Certificate" link |
| Certificate / letter / report | internship | `documentPath` | document button |
| Paper PDF | research | `documentPath` | paper link |
| DOI / publisher page | research | `doiOrLink` | paper link |
| Certificate | education | `certificatePath` | — |

- Keep the link exactly as given (do not shorten or rewrite Drive URLs).
- GitHub links have no field; mention them in the report's `warnings` instead.
- If a slot is already filled on UPDATE and the notes don't say to replace it, keep the
  old value and add a warning.
- Achievements and leadership roles have no link field: add a warning, don't drop facts.

## id and slug

- id = prefix + short kebab-case name: `proj-`, `res-`, `int-`, `cert-`, `ach-`,
  `edu-`, `lead-`. E.g. `proj-ola-ev-campaign-analysis`, `cert-meta-blueprint`.
- slug (projects/research only) = full kebab-case title without filler words, ≤ 6
  words, e.g. `ola-electric-creative-performance-analysis`.
- Never change an existing id or slug on UPDATE.

---

## project → `ProjectItem`

**Required from notes:** title, what it was (context/objective), what I/we did.
Missing any → `needs_info`.

| Field | How to fill |
|---|---|
| `id`, `slug` | As above |
| `title` | Title from notes, title-cased; add ` — <short descriptor>` only if the name alone is unclear (pattern: `Artha — Financial Behaviour and Savings App`) |
| `tagline` | One sentence, 15–28 words: what it is + the defining fact. No full stop–less fragments |
| `category` | 2–4 areas joined by ` \| `; include one Projects-page filter phrase if it honestly fits |
| `projectType` | A descriptive kind of project, e.g. `Academic innovation project`, `Entrepreneurial Venture & Startup Initiative`, `Operations observation exercise`. **Never** `Group project`, `Individual project`, `Team project` or any label about who did it; if nothing else fits, omit the field |
| `companyOrContext` | Organisation or context, e.g. `Ola Electric (WeSchool Academic Project)` |
| `keyTool` | The single most important tool/method named in the notes |
| `tags` | 4–5 short tags: categories + key tool; never a `Group Project` / `Individual Project` tag |
| `summary` | 60–100 words, structure in `writing-style.md` |
| `date` | Only if the notes give one (e.g. `Nov 2026`); else `''` |
| `coverImage` | `null` unless an https image URL is given |
| `visualTheme` | Pick by domain: finance → `blue`, sustainability/social → `emerald`, product/tech → `indigo`, operations → `amber`, venture/health → `rose`, other → `slate`. Avoid repeating the theme of the last project if another fits |
| `documentPath` | The report/PDF link from `Links:` if given (see table above); else `null` |
| `hasFullDocument` | `true` only when `documentPath` is set; else `false` |
| `hasFullStudy` | **omit** (never `true` for new projects) |
| `keyOutcomes` | Exactly 4 `{ label, value }` pairs when the notes support them (metrics, sample sizes, outputs, tools). Labels 1–2 words, values ≤ 4 words. If fewer than 2 real facts exist, omit the field entirely |
| `featured` | `true` (lists it in the home page index); `false` only if the notes say to keep it off the home page |
| `homeTitle` | Short name for the home index, 1–4 words (e.g. `Artha — Savings App`, `Portfolio Agent`) |
| `homeBadge` | 2–6 words: key tool + one standout fact from the notes, joined by ` · ` (e.g. `n8n + Claude · 27-Node Workflow`) |
| `homeSummary` | One sentence, 12–22 words, what it is and does; no new facts beyond the notes |
| `areasToDocument` | 3–6 short bullet strings summarising the sections of the work (objective, method, analysis, recommendations…), all from the notes |
| `supportingAssetsNote`, `toConfirmNote` | `''` |
| `prototypeUrl` / `prototypeType` / `prototypeTitle` | Only if a live demo/app/Figma URL is given: `prototypeType: 'web_app'` (or `'figma'`), title `<Name> Prototype` |
| `metricsChart` | Omit (only for hand-curated data series) |
| `verificationStatus` | `'verified'` |
| `displayStatus` | `'active'` |

Also add the ROUTE_META and sitemap entries (see `site-map.md`).

## research → `ResearchItem`

**Required:** title, topic/what was studied, where it was published/presented or its status.

`researchArea` = 2–3 areas joined by ` | `. `summary` 35–70 words, first person.
`venueOrContext` = journal/conference/publisher. `publicationStatus` = e.g.
`Published Paper`, `Conference Proceedings`, `Under Review`, `Experimental Research Paper`.
`date` = from notes or `''`. `topics` = 3–5. `bibliographicNote: ''`.
`doiOrLink` = DOI/publisher URL or `null`. `documentPath` = paper PDF link or `null`. Status fields as for projects.
Add ROUTE_META + sitemap (`priority 0.7`).

## internship → `InternshipItem`

**Required:** organisation, role, what I did (at least 2 activities).

`department` = functional area. `duration` = from notes or `''`. `location` = from
notes or `'India'` only if the notes say India/an Indian city; else `''`.
`summary` 30–50 words, first person ("I worked with…"). `responsibilities` 4–8
past-tense bullets starting with a verb, each ending with a full stop.
`reportedOutcomes` = only outcomes stated in the notes (can be `[]`); prefix
approximations with "approximate"/"~" exactly as the notes hedge them.
`toConfirmNote: ''`. `toolsUsed` 3–6. `skillsExposure` 4–8. `documentPath` = certificate/letter link if given, else `null`.

## certification → `CertificationItem`

**Required:** certificate name, issuer.

`{ id, title, issuer, statusNote, certificateUrl? }`. `statusNote` = one line,
≤ 18 words, listing what it covered (as in existing entries) or the result
(e.g. `Awarded Second Prize…`). If the notes give no coverage detail, write a
plain completion line such as `Completed the <title> certification.` — never invent topics.
`certificateUrl` only if an https link is given.

## achievement → `AchievementItem`

**Required:** what was achieved, the event/organisation.

`title` pattern: `<Event or Organisation> — <Result>` (e.g.
`IIM Kashipur Startup Competition — Finalist`). `detail` = one sentence with the
facts from the notes. `verificationNote: ''`.

## education → `EducationItem`

**Required:** institution, degree, duration. Highlights 1–3 sentences from notes.
Append at the end (the list is newest-first today, so ask in `needs_info` if a
new degree should go first — that is a reorder and needs a human).

## leadership → `LeadershipItem`

**Required:** organisation, role, at least one contribution.
`summary` one first-person sentence. `contributions` 2–5 first-person sentences.

## home (the home page, UPDATE only)

The home page (`src/pages/EditorialHomePage.tsx`) renders from data; change the data, never the page.

| What the notes ask | Edit |
|---|---|
| Headline under my name | `profileData.headline` in `src/data/profile.ts` |
| Intro paragraph | `profileData.homepageIntro` |
| Programme / institution line | `profileData.currentProgramme`, `profileData.institution` |
| The highlight cards | `profileData.recruiterHighlights` (`metric`, `label`, `detail`); keep exactly 4 cards unless the notes say otherwise |
| Projects page intro | `profileData.projectsIntro` |
| A project's row in the home index | that project's `homeTitle` / `homeBadge` / `homeSummary`; hide it from the index with `featured: false` |
| Featured project | MOVE the named existing project to the first position of `projectsData` (cut the whole object, paste it first; change nothing inside it). Only allowed in a `Type: home` request. The project must already exist; if not, `needs_info` |
| Email or LinkedIn shown | `contactData` in `src/data/contact.ts` |

Rules: ADD and REMOVE are not valid for the home page (`needs_info`). Use the new wording exactly as the notes give it when they quote it; otherwise write it in the site's voice. The index rows, counts and the internship company links are generated from the data files, so they update by themselves. Text still hard-coded in the page itself (the call-to-action paragraph, the LinkedIn card line) cannot be changed by this skill: stop with `needs_manual` and say which text. `url_path` in the report is `/`.

## profile / contact (UPDATE only)

Only change the specific field the notes name (e.g. `nowSummary`, a social link,
`targetRoles`). Never rewrite `bio` or `heroStatement` unless the notes give the
new text explicitly.

# Site map — where content lives and how it is shown

Stack: React 19 + TypeScript + Vite 8 + Tailwind 4, three.js/GSAP/Motion for
animation. Hosted on Cloudflare Pages project `akashkumar` (direct upload via
`npm run deploy`; no Git integration). Types for every entry are in
`src/types/index.ts` — read the relevant interface before writing an entry.

## Content → file → page

| Content | File | Export | Shown on |
|---|---|---|---|
| Projects | `src/data/projects.ts` | `projectsData: ProjectItem[]` | `/projects` cards, `/projects/<slug>` detail page, About page list, Documents page, home hero (`projectsData[0]` only) |
| Research / publications | `src/data/research.ts` | `researchData: ResearchItem[]` | `/research`, `/research/<slug>`, About page sentence, Documents page |
| Internships / work experience | `src/data/internships.ts` | `internshipsData: InternshipItem[]` | `/internships`, Documents page |
| Education | `src/data/education.ts` | `educationData: EducationItem[]` | `/education`, Documents page |
| Leadership & volunteering | `src/data/education.ts` | `leadershipData: LeadershipItem[]` | `/leadership` |
| Certifications & trainings | `src/data/education.ts` | `certificationsData: CertificationItem[]` | `/certifications`, Documents page |
| Achievements, awards, competitions | `src/data/education.ts` | `achievementsData: AchievementItem[]` | `/leadership` "recognitions" block |
| Profile, bio, skills, tools | `src/data/profile.ts` | `profileData` | Home, About, Tools, Footer, Nav |
| Contact details | `src/data/contact.ts` | `contactData` | Contact page, Nav, Home |

There is no separate "startups" or "conferences" list: a venture is a **project**
(see VetCureKart, category includes `Entrepreneurship`); conference proceedings are
**research**; a competition result or selection is an **achievement**.

## Quirks you must respect

- **Home hero = `projectsData[0]`.** Always append; never move or remove index 0 — except a `Type: home` request to feature another project, which moves that project to index 0 (the validator allows it only for home requests).
- **Full-study modals are hand-built** for exactly three slugs
  (`nestle-india-financial-business-analysis`, `mumbai-cleanliness-waste-management`,
  `dps-cafe-operations-observation`). `ProjectDetailPage.tsx` falls back to the Nestlé
  modal for any other slug, so new projects must not set `hasFullStudy: true`.
- **Projects page filters** are fixed: `AI Agents`, `Financial Analysis`, `Social Innovation`,
  `Product Innovation`, `Business Operations`, `Entrepreneurship`. A project appears
  under a filter when its `category` contains that phrase. Include at least one of
  them in `category` when it honestly fits; otherwise it shows only under "All".
- **The home page "Selected Work & Credentials" index is built from data.** Every
  project with `featured: true` gets a row (its `homeTitle`, `homeBadge`, `homeSummary`,
  falling back to title / keyTool / tagline), and the counts and lists for projects,
  research, education, internships, leadership, certifications and tools are computed
  from their data files. Never edit `EditorialHomePage.tsx` for content; new entries
  appear there automatically. The Projects page intro is `profileData.projectsIntro`.
- **Leadership page hides three achievements** by id (`ach-vetcurekart-grant`,
  `ach-iim-kashipur-finalist`, `ach-digipivot-2026`) because they are shown elsewhere.
  New achievements appear there automatically — no code change needed.
- **`displayStatus` is not filtered anywhere.** Setting `'archived'` does NOT hide an
  entry. To remove something, delete the entry (git history keeps it).
- **Detail-page SEO** has two sources: `src/utils/seo.ts` derives titles from data
  automatically (no edit needed), and `functions/_middleware.ts` `ROUTE_META` holds a
  hand-written entry per `/projects/<slug>` and `/research/<slug>` for link previews.
  The `/projects`, `/certifications` etc. listing descriptions are hand-written and
  out of scope — do not edit them.
- Copy uses typographic apostrophes (`’`) and em dashes (`—`). Strings containing a
  `’` are written in single quotes; strings containing a straight `'` use double quotes.

## ROUTE_META entry format (`functions/_middleware.ts`)

Insert new project entries directly after the last existing `/projects/...` entry,
and research entries after the last `/research/...` entry:

```ts
  '/projects/<slug>': {
    title: '<Project title> — Akash Kumar',
    description:
      '<One sentence, 120–160 characters, factual, from the tagline/summary.>',
  },
```

## Sitemap entry format (`public/sitemap.xml`)

Insert after the last `<url>` of the same section (projects after projects,
research after research), using today's date (YYYY-MM-DD):

```xml
  <url>
    <loc>https://akashkumar.pages.dev/projects/<slug></loc>
    <lastmod>YYYY-MM-DD</lastmod>
    <priority>0.8</priority>
  </url>
```

Research detail pages use `<priority>0.7</priority>` — copy whatever the existing
research entries use.

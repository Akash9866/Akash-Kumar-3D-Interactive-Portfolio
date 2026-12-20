# Worked examples

## 1. ADD project

Request:
```
Action: ADD
Type: project
Title: Ola Electric Creative Analysis
Notes: did ola electric ad creative analysis for marketing class at weschool, looked at 40 meta ads,
grouped by hook type, made a dashboard in looker studio, found product-demo hooks had better ctr.
individual project. recommendations for next campaign.
```

Appended to the end of `projectsData`:
```ts
  {
    id: 'proj-ola-electric-creative-analysis',
    slug: 'ola-electric-meta-ad-creative-analysis',
    title: 'Ola Electric — Meta Ad Creative Analysis',
    tagline:
      'Marketing project where I analysed 40 Ola Electric Meta ad creatives by hook type and built a Looker Studio dashboard.',
    category: 'Performance Marketing | Creative Analytics | Digital Marketing',
    projectType: 'Academic marketing project',
    companyOrContext: 'Ola Electric (WeSchool Marketing Course Project)',
    keyTool: 'Looker Studio',
    tags: [
      'Performance Marketing',
      'Creative Analytics',
      'Meta Ads',
      'Looker Studio',
    ],
    summary:
      'In this academic marketing project at WeSchool, I analysed 40 Meta ad creatives from Ola Electric to understand which creative approaches drew stronger engagement. I grouped the ads by hook type, compared their click-through performance, and built a Looker Studio dashboard to present the patterns. The analysis found that product-demonstration hooks achieved a higher click-through rate than other hook types, and I used these findings to frame recommendations for the next campaign.',
    date: '',
    coverImage: null,
    visualTheme: 'indigo',
    documentPath: null,
    hasFullDocument: false,
    keyOutcomes: [
      { label: 'Sample', value: '40 Meta Ads' },
      { label: 'Method', value: 'Hook-Type Grouping' },
      { label: 'Top Hook', value: 'Product Demo' },
      { label: 'Output', value: 'Looker Dashboard' },
    ],
    featured: true,
    homeTitle: 'Ola Electric Ad Creatives',
    homeBadge: 'Looker Studio · 40 Meta Ads',
    homeSummary:
      'Analysis of 40 Ola Electric Meta ad creatives by hook type, presented in a Looker Studio dashboard.',
    areasToDocument: [
      'Objective: identify which Meta ad creative approaches drew stronger engagement for Ola Electric',
      'Sample of 40 Meta ad creatives grouped by hook type',
      'Click-through comparison across hook types',
      'Looker Studio dashboard presenting creative performance patterns',
      'Recommendations for the next campaign',
    ],
    supportingAssetsNote: '',
    toConfirmNote: '',
    verificationStatus: 'verified',
    displayStatus: 'active',
  },
```
Note: no CTR figure appears because the notes gave none. "Performance Marketing" is
not a Projects-page filter, so the validator warns it shows only under "All" — acceptable;
mention the warning in the report.

Plus ROUTE_META:
```ts
  '/projects/ola-electric-meta-ad-creative-analysis': {
    title: 'Ola Electric — Meta Ad Creative Analysis — Akash Kumar',
    description:
      'Marketing project analysing 40 Ola Electric Meta ad creatives by hook type, with a Looker Studio dashboard and campaign recommendations.',
  },
```
Plus a sitemap `<url>` (priority 0.8). Report `status: success`.

## 2. UPDATE

```
Action: UPDATE
Type: project
Title: Artha
Notes: add the figma link https://www.figma.com/proto/abc123 and we did 8 interviews not 5
```
Find `proj-artha-fintech`. Change only: the interview count everywhere it appears
(`summary`, `keyOutcomes`, `areasToDocument`), keeping the surrounding wording. The
Figma link is a second prototype — the type allows one `prototypeUrl`, which already
holds the live app, so do **not** overwrite it; report it as a warning
("prototype slot already used by the live app; Figma link not added").

## 3. REMOVE

```
Action: REMOVE
Type: certification
Title: beekeeping
```
Delete the `cert-beekeeping` object from `certificationsData`. Certifications have
no detail page, so no ROUTE_META/sitemap change. Report `url_path: null`.

## 4. needs_info

```
Action: ADD
Type: internship
Title: Zomato
Notes: did internship
```
Missing: role, what I did. Change nothing:
```json
{ "status": "needs_info", "action": "ADD", "type": "internship", "entry_id": null,
  "url_path": null, "files_changed": [],
  "summary": "Need more detail before adding the Zomato internship.",
  "missing_info": ["Your role/title", "At least 2 things you did in the internship"],
  "warnings": [], "verify": "NOT_RUN" }
```

## 5. duplicate

```
Action: ADD
Type: achievement
Title: IIM Kashipur finalist
```
`ach-iim-kashipur-finalist` already exists → `status: duplicate`, `entry_id:
"ach-iim-kashipur-finalist"`, summary "Already on the portfolio; use UPDATE to change it."

# Team / Classroom / Random Order 30-Day Review

Date: 2026-08-03

Reviewed deployment: 2026-07-04

## Data windows and caveat

- Pre-change comparison: 2026-06-07 to 2026-07-03 (27 days; deployment day excluded).
- Post-change review: 2026-07-05 to 2026-07-31 (27 complete/stable GSC days available for an equal-window comparison).
- GSC source: Search Analytics API for `sc-domain:letsrandomize.org`, `dataState: all`.
- GA4 source: property `527515618`, Organic Search landing sessions, using the same equal-length windows.
- GSC began a documented sitewide ranking-volatility period on 2026-07-26. The post window therefore includes both the strong early response and six depressed complete days. Late-period movement is interpreted against the protected control pages, not attributed to the July 4 edit in isolation.
- GSC query rows are privacy-filtered. Query breadth is the count of visible page/query rows and is directional, not a complete inventory.

## GSC page results

| Page | Pre-change | Post-change | Change and judgment |
|---|---:|---:|---|
| `/tools/random-team-generator/` | 156 clicks, 7,141 impressions, 2.18% CTR, position 11.97, 270 visible queries | 222 clicks, 9,608 impressions, 2.31% CTR, position 9.43, 334 visible queries | Clicks +42.3%, impressions +34.5%, CTR +0.13 pp, position improved 2.54, breadth +23.7%. Successful overall despite the late sitewide drop. |
| `/guides/random-team-generator-for-classroom/` | 0 clicks, 22 impressions, position 57.59, 12 visible queries | 0 clicks, 5 impressions, position 11.20, no visible query rows | Volume is too small to treat position as meaningful. No evidence for more classroom support content. |
| `/guides/random-order-generator/` | 0 clicks, 56 impressions, 0% CTR, position 40.30, 21 visible queries | 13 clicks, 957 impressions, 1.36% CTR, position 19.34, 94 visible queries | Clear discovery and breadth gain: impressions +1,609%, 13 new clicks, position improved 20.97, breadth +348%. The page is still mostly page two and not ready for a snippet test. |
| `/tools/list-randomizer/` guardrail | 701 clicks, 61,194 impressions, 1.15% CTR, position 7.01, 684 visible queries | 1,342 clicks, 93,244 impressions, 1.44% CTR, position 6.86, 744 visible queries | Guardrail passes: clicks +91.4%, impressions +52.4%, CTR +0.29 pp, position improved 0.15. The later sitewide decline does not erase the equal-window gain. |
| `/tools/random-number-generator/` guardrail | 125 clicks, 9,860 impressions, 1.27% CTR, position 12.48, 504 visible queries | 171 clicks, 8,200 impressions, 2.09% CTR, position 11.04, 403 visible queries | Guardrail passes with a caveat: clicks +36.8%, CTR +0.82 pp, and position improved 1.44; impressions fell 16.8% and visible breadth fell 20.0%. Continue monitoring, but do not intervene while traffic efficiency and GA4 sessions are positive. |

## Query breadth and intent pickup

- The team tool added 64 visible queries. Team/group/classroom/student/order/name-related visible rows increased from 247 to 287. Examples with post-change visibility include `randomize teams of 2` (17 impressions, position 8.41), `randomize teams` (17 impressions, position 12.24), and `team generator based on skill` (20 impressions, position 7.95). These are useful demand signals, but most head terms remain too weak for a CTR test: `random team generator` had 270 impressions, 2 clicks, and average position 26.66.
- The classroom guide lost its already tiny footprint. None of the watched classroom/team phrases produced a reportable post-change row on that guide. GSC suppression means this is not proof of zero demand, but it is not evidence for scaling.
- The order guide expanded from 21 to 94 visible query rows. It reached 35 impressions for `random order` at position 18.0 and 27 impressions for `random order generator` at position 20.44. In the later 14-day slice the whole page improved to position 14.54 and 2.17% CTR, but the exact `random order generator` query was still only 12 impressions at position 27.75. The guide is maturing, not yet a reliable CTR-test candidate.
- The established list tool retained the main order demand, including 2,916 impressions, 41 clicks, 1.41% CTR, and position 6.75 for `random order generator`. Avoid changes that create intent overlap with it.

## GA4 Organic Search corroboration

| Page | Pre-change | Post-change | Read |
|---|---:|---:|---|
| `/tools/random-team-generator/` | 182 sessions, 147 users, 205 views, 39.6% engagement, 122.9s average session duration | 298 sessions, 227 users, 346 views, 33.9% engagement, 213.5s average session duration | Sessions +63.7%, users +54.4%, views +68.8%, and duration +73.8%; engagement rate fell 5.7 pp. Acquisition and depth are positive, but engagement-rate softness remains a watch item. |
| `/guides/random-team-generator-for-classroom/` | No reportable row | No reportable row | No corroborating traffic signal. |
| `/guides/random-order-generator/` | No reportable row | No reportable row | GSC pickup remains too small to create a reportable organic landing row. |
| `/tools/list-randomizer/` guardrail | 829 sessions, 642 users, 1,259 views, 44.3% engagement, 159.4s duration | 1,640 sessions, 1,260 users, 2,188 views, 46.0% engagement, 251.6s duration | Strong guardrail pass across acquisition and engagement. |
| `/tools/random-number-generator/` guardrail | 144 sessions, 108 users, 176 views, 40.3% engagement, 93.0s duration | 187 sessions, 141 users, 222 views, 41.2% engagement, 96.5s duration | Guardrail passes; sessions +29.9% and engagement is stable. |

## Decision

Continue observing. Do not revert or adjust the July 4 wording, do not scale classroom support content, and do not start a CTR test now.

The team-tool deepening has a supported positive result, and the order guide has achieved real discovery and query-breadth growth. Neither needs a wording rollback. However, new expansion during the current sitewide ranking-volatility incident would add another variable, the classroom guide has no measurable demand, and the order guide is not consistently close enough to page one on its primary queries for a clean snippet test.

Next gates:

- Preserve the team tool. Reconsider a narrow team/group support expansion only after seven consecutive complete GSC days of sitewide stabilization and only for a query family with at least 100 visible impressions or repeated positions 5-15 on the team tool.
- Leave the classroom guide unchanged. Do not add another classroom page until this guide or a distinct classroom query family earns at least 50 visible impressions in a 28-day window.
- Leave the order guide unchanged. Consider one title/meta CTR test only after the page has at least 500 impressions in a clean 28-day window and a relevant query family holds average position 8-15 with sub-benchmark CTR.
- Keep both guardrails active. Escalate the number page only if clicks or GA4 organic sessions also fall materially; impression/breadth contraction alone is not a tripped guardrail while CTR, position, and sessions improve.

## SOP-worthy lessons

Supported:

- Evaluate adjacent-cluster changes with equal windows, page/query breadth, GA4 corroboration, and protected winners as controls. This prevented a later sitewide ranking shock from being misread as a deployment-specific failure.
- Deepening an existing intent-matched tool can expand clicks, impressions, position, and query breadth without harming adjacent winners. The team tool supports this lesson.
- A support guide's discovery gain is not, by itself, permission to create more support pages. Require page-level traffic or distinct query-family demand first; the classroom and order guides support this restraint.

Not supported:

- No SOP for scaling classroom pages.
- No SOP for automatic CTR testing after an impression increase.
- No claim that the July 4 work caused all post-window growth; the period contains other site changes and later ranking volatility.

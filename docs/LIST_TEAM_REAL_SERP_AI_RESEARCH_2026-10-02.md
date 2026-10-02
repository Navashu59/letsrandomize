# List and Team Real SERP / AI Research

Date: 2026-10-02

## Scope and source hierarchy

This record uses first-party GSC data to select the work, Semrush/MopTools to estimate US desktop demand and difficulty, then live Google US/English SERPs and Google AI Mode to test the content and product gap. GSC remains the primary signal for an existing URL's actual opportunity; third-party volume and difficulty are planning signals, not a substitute for it.

Google AI citations are variable by account, locale, and time. They are a dated content-structure observation, not a ranking guarantee.

## First-party baseline

The 28-day complete-window comparison used 2026-09-02 through 2026-09-30 versus 2026-08-05 through 2026-09-01.

| Metric | Latest | Prior | Change |
| --- | ---: | ---: | ---: |
| Site clicks | 1,770 | 1,584 | +11.7% |
| Site impressions | 144,390 | 134,686 | +7.2% |
| Site CTR | 1.23% | 1.18% | +0.05pp |
| Average position | 9.37 | 12.23 | Improved |

High-opportunity query ownership is clear. The List tool, not a support article, owns the commercial/operational list intent.

| Query | Primary URL | Impressions | Clicks | CTR | Position |
| --- | --- | ---: | ---: | ---: | ---: |
| list randomizer | `/tools/list-randomizer/` | 11,850 | 37 | 0.3% | 7.6 |
| randomizer | `/tools/list-randomizer/` | 36,305 | 308 | 0.8% | 7.5 |
| random list generator | `/tools/list-randomizer/` | 6,410 | 34 | 0.5% | 7.6 |
| random order generator | `/tools/list-randomizer/` | 4,480 | 44 | 1.0% | 7.4 |
| random team generator | `/tools/random-team-generator/` | 316 | 1 | 0.3% | 19.7 |

No new List support page is justified: it would compete with the tool URL that already owns the head and operational queries.

## Semrush/MopTools market context

The US desktop snapshot on 2026-10-02 confirms that the broad terms are competitive rather than absent-demand opportunities.

| Query or cluster | US monthly volume | KD | Decision use |
| --- | ---: | ---: | --- |
| `list randomizer` | 14.8K | 72 (Hard) | Defend the existing tool rather than create a competing page. |
| `random list generator` | 8.1K | 78 | Same operational intent; keep it mapped to the List tool. |
| `randomize list` | 2.4K | 50 | Retain in the tool's natural copy; do not make a near-duplicate URL. |
| `how to randomize a list in excel` | 1.3K | 25 | Keep the answer on the existing spreadsheet guide, linked from the tool. |
| `how do I randomize a list in excel` | 720 | 21 | Same guide and answer unit; no second page. |
| `how to randomize a list in google sheets` | 140 | 14 | Keep the Sheets variant in that guide. |
| `random team generator` | 18.1K | 53 (Difficult) | Improve factual completeness of the existing tool; do not create a generic clone. |

For `random team generator`, Semrush reports a 68.7K-volume variation set, but prominent variants such as NBA, NFL, and MLB team generators have a different intent from splitting a supplied participant list. They are explicitly excluded from the site's target set.

## Live Google SERP observations

### `list randomizer`

Top visible natural results were RANDOM.ORG, PineTools, and Randraw. Their visible result framing was: list randomization, immediate random ordering, and participant-order use cases. Other first-page tools surfaced useful operational details: optional exact-duplicate cleanup, team splitting, output copying, and spreadsheet-friendly handling.

LetsRandomize appeared on the first page with a title and description that accurately state its supported list-shuffle and subset-pick behavior. The live tool already has an optional off-by-default exact-deduplication control, an input/result count, copy/share actions, and a direct link to the separate team tool.

Decision: no new page and no new duplicate feature. The product and content gaps identified in earlier research have already been closed. Do not claim RANDOM.ORG-style "true randomness" because LetsRandomize uses browser cryptographic randomness when available, not a hardware-noise source.

### `random team generator`

Top visible natural results were Random Lists, Picker Wheel, and LiveReacting. Common result-page patterns were: paste names, choose team count or people per team, produce roughly even groups, custom team names, export/copy, and a clear distinction between random groups and constrained/balanced groups. People Also Ask included `How to randomly generate teams?`, `Can you provide a random lineup generator?`, `What is a good name randomizer for teams?`, and `Is there an app to randomly pick teams?`.

LetsRandomize already supports team count, people per team, custom team names, random captains, copy, CSV copy, sharing, and separate guidance for classroom, skill-tier, and snake-draft workflows. The page did contain one factual mismatch: instructions said the selector supported 2 to 8 teams while the live selector supports 2 to 12. That copy has been corrected.

Decision: no unsupported automatic skill-balancing claim and no duplicate "random group generator" page. Future work may test a focused line-up/roster workflow only after GSC shows a meaningful query cluster; it is not justified by one PAA question.

## Live Google AI Mode observations

### `what is the fairest way to randomize a list`

AI Mode cited LetsRandomize for online list shuffling and cited Wikipedia/Stack Overflow and spreadsheet sources for Fisher-Yates, equal permutations, spreadsheet formulas, and implementation detail. The answer separated browser tools, spreadsheets, and programming workflows.

Site comparison: the List tool stays concise; the Excel 365/Sheets instructions, Fair Selection guide, algorithm examples, methodology, and distribution evidence already own the deeper answers. This structure should be preserved.

### `random order generator for names without duplicates`

AI Mode cited RANDOM.ORG, GiftList, GigaCalculator, and spreadsheet sources. The cited pattern was exact duplicate cleanup, one-name-per-line input, modern formula and helper-column workflows, and a distinction between an online shuffled list and a spreadsheet result.

Site comparison: LetsRandomize already has optional exact duplicate removal, a result count, guidance on same-name disambiguation, and a separate spreadsheet guide. The remaining work is measurement, not another duplicate article.

### `how to split names into random teams fairly`

AI Mode cited Random Lists, Picker Wheel, and AppSorteos. It separated standard random splitting from advanced constraints such as skill/gender balancing and preselected leaders. It also described team count versus people-per-team, spreadsheet alternatives, and live physical drawing.

Site comparison: supported standard features are already present. Random Captains is available, while skill balancing is correctly kept as a documented manual/tiered workflow instead of a false product claim.

## Decision matrix

| Opportunity | Evidence | Site state | Decision |
| --- | --- | --- | --- |
| Replace List title | Low CTR but first-page ranking; current title accurately matches tool and current result | No proven snippet mismatch | Hold; do not run an ungrounded title test |
| Exact duplicate removal | AI and competitors mention it | Already shipped, off by default, instrumented | Measure usage; do not reimplement |
| Modern Excel/Sheets | AI cites it | Already assigned to the spreadsheet guide | Preserve URL ownership |
| Fairness evidence | AI cites method sources | Algorithm, methodology, and distribution evidence already exist | Preserve concise tool-to-evidence linking |
| Team count/size, captains, copy/CSV | SERP and AI cite them | Already supported | Correct factual copy only |
| Automatic skill balancing | Competitors describe constrained grouping | Not supported and would overclaim | Do not add without a separately specified product feature |
| New random-lineup page | One PAA question only | No GSC demand cluster | Hold |

## DeepSeek review

DeepSeek was used as a secondary release reviewer for the two initially proposed title tests. It rejected both: the List proposal removed the established `random order` wording without proof of a CTR benefit, while the Team proposal narrowed supported intent to `equal groups` and removed classroom/work relevance. The final decision agrees: title changes are not shipped merely to create motion.

## Measurement gates

Review after 14 and 28 complete days from this record. Keep List, Number, and Yes/No page content stable during the observation window.

- Re-evaluate a List snippet experiment only if the same query family keeps position 5 to 10 and CTR is at least 30% below the expected site-level CTR at that position, after checking a fresh live SERP.
- Keep exact-deduplication if `duplicate_mode=remove_exact` has meaningful use without a material fall in successful List generations; investigate only if accidental-removal feedback or reversals appear.
- Consider a Team feature experiment only if the 28-day `random team`/`random group` query cluster gains at least 500 impressions while remaining below position 12, or if GA4 shows repeated unsuccessful generation attempts that map to a missing supported constraint.
- Do not infer success from AI citation alone. It is supporting evidence only when the cited URL and the cited statement are accurate.

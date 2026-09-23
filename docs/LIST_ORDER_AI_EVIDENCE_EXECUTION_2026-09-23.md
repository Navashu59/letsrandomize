# List / Order AI Evidence Execution

Date: 2026-09-23

## Reason and guardrails

The latest complete GSC data through 2026-09-21 showed 1,531 clicks, 135,021 impressions, 1.1% CTR, and average position 9.3 over 35 days. `/tools/list-randomizer/` remained the dominant page with 116,973 impressions, 1,288 clicks, 1.1% CTR, and average position 7.8. The work therefore protected its URL, title, description, H1, author, canonical, and primary interaction.

This release is not a snippet CTR experiment. The prior List description was already reverted on 2026-09-12, and the Number description test remains scheduled for its separate 2026-09-26 review. A future List title or description experiment must still change one field only and use a clean 14-day window.

## Query-to-URL ownership

| Query intent | Primary URL | Supporting role |
|---|---|---|
| list randomizer, random list generator, shuffle list | `/tools/list-randomizer/` | Operational tool and concise input/method notes |
| how to randomize a list, spreadsheet or CSV workflow | `/guides/how-to-randomize-a-list/` | Excel 365, older Excel, Sheets, CSV, frozen results |
| put names in random order | `/guides/random-name-order-generator/` | Same-name, duplicate, absence, and rotation handling |
| fair random selection, Fisher-Yates, random-source limits | `/guides/fair-random-selection-methods/` | Algorithms, code, evidence, and limitations |
| random teams | `/tools/random-team-generator/` | Operational split by team count or size |
| balanced teams and skill tiers | `/guides/how-to-create-balanced-teams/` | Tiered workflow and random-versus-balanced distinction |
| classroom constraints | `/guides/random-team-generator-for-classroom/` | Absences, uneven groups, repeat pairings, facilitator judgment |

## Google AI Mode baseline

The following live US/English AI Mode questions were checked on 2026-09-23. Citation sets can vary by location, account, and time; this is a dated baseline rather than a permanent ranking claim.

| Question | Visible cited or linked sources | Cited content pattern |
|---|---|---|
| `put names in random order` | RANDOM.ORG, LetsRandomize, Excel Easy | Paste one name per line, shuffle online, or use RAND and sort |
| `how to randomize a list of names` | RANDOM.ORG, LetsRandomize, Microsoft Learn, TrumpExcel | Online tools, SORTBY/RANDARRAY, helper-column workflow |
| `what is the fairest way to randomize a list` | Stack Overflow, Wikipedia, Reddit, TrumpExcel, Excel Easy, RANDOM.ORG | Fisher-Yates, equal permutations, biased shortcuts, spreadsheet and random-source differences |
| `how to split names into random teams fairly` | Picker Wheel, Lukky, TrumpExcel | Online grouping, spreadsheet grouping, random versus skill-tier balance |
| `random order generator for names without duplicates` | RANDOM.ORG, GigaCalculator, Stack Overflow, Excel/YouTube tutorials | Exact duplicate removal, Fisher-Yates, formula workflows, export-oriented tools |

## Implemented work

- Added an optional, off-by-default `Remove exact duplicate entries` control to List Randomizer. Matching is case-sensitive after trimming surrounding spaces. The page reports original count, removed count, and final count.
- Added analytics parameters `duplicate_mode` and `duplicates_removed_bucket` to the existing `list_randomizer` event.
- Changed the shared cryptographic integer mapper to rejection sampling so the implementation aligns with the site's unbiased-shuffle explanation.
- Added Excel 365 `SORTBY`/`RANDARRAY`, freeze-as-values, older Excel, Google Sheets, and CSV preparation guidance to the spreadsheet-owned guide.
- Added an explicit advanced/intermediate/beginner tier workflow and limitation statement to the balanced-team guide. The tool is not described as an automatic skill balancer.
- Added short JavaScript and Python algorithm examples to the fair-selection guide, with runtime and certification limits.
- Added a reproducible 100,000-run distribution script and public evidence page. The recorded run used a 10-item list, expected 10,000 observations per item-position cell, and had a maximum absolute deviation of 281 (2.81%).
- Added a standalone Editorial Policy covering page ownership, primary sources, testing, assisted drafting, claims to avoid, and corrections.
- Updated Methodology, About, sitemap, and `llms.txt` to expose the evidence and editorial pages.

## DeepSeek deputy review

DeepSeek was called through the configured API using `deepseek-chat`; the review used 1,530 tokens. Accepted findings included explicit duplicate rules, spreadsheet recalculation warnings, tier-label limitations, test reproducibility, and keeping page ownership distinct.

Rejected finding: adding modern spreadsheet formulas and both code examples directly to the List tool. That would conflict with the protected-page guardrail and make the already long tool page less focused. Those details were placed on their owned guides instead.

## Verification

- Content-quality audit passed for 74 indexable pages with zero failures, warnings, or similarity findings.
- Generator-data audit passed.
- All JSON-LD parsed successfully.
- Every sitemap URL resolves to a local output file.
- Distribution test completed successfully.
- Playwright checks passed at 1280x800 and 390x844 for the List tool and five changed support/trust pages.
- The duplicate test `Alice / Bob / Alice / Charlie` returned three result rows and reported one exact duplicate removed.
- No tested page produced horizontal overflow after responsive fixes.

## Measurement gates

Review after 14 and 28 complete days. Do not use the deployment day or incomplete current day.

Primary product and search metrics:

- `list_randomizer` event share using `duplicate_mode=remove_exact`.
- Distribution of `duplicates_removed_bucket`.
- GSC impressions, clicks, CTR, and position for `without duplicates`, `remove duplicates`, and name-order query families.
- Correct URL selection for the query-to-URL map.
- AI Mode citation presence and cited page for the five fixed questions.
- Indexing and first impressions for Editorial Policy and the distribution test.

Guardrails:

- List page impressions may not decline more than 10% against an equal comparable window without a broader site/control explanation.
- List average position may not worsen by more than 0.5 without review.
- Random Number, Yes/No, and Team remain controls; a material 15% click or impression loss requires attribution review before scaling.
- Do not start a List snippet test while this release lacks a clean 14-day observation window.

## Decision rules

- Keep exact-deduplication if it is used, does not reduce successful generations, and relevant query exposure improves or remains stable.
- Adjust wording or matching rules if users frequently remove unintended same-name entries or the event shows repeated reversals.
- Do not add fuzzy or case-insensitive deduplication without a separate product test.
- Treat an AI citation gain as supporting evidence only when Google cites the intended URL and the cited statement is accurate.
- Promote the method to a portfolio SOP only after the same page-ownership/evidence pattern produces measurable improvement on additional sites.

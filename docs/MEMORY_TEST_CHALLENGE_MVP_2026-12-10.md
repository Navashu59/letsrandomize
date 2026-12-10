# Memory Test Challenge MVP + Skill-Test GA4 — 2026-12-10

## Status

Feature branch only. **Do not merge to `main` and do not deploy** until the Memory Test SEO observation window after the 2026-12-10 content redesign is reviewed (target ~2026-12-24).

## Base

- Branch base: `84ba37dff7fdaa6f90af834bf8114a201d93fb73` — *Clarify sequence memory test scoring and content* (2026-12-10)
- Confirmed against live https://letsrandomize.org/tools/memory-test/ Title/H1/canonical for the Dec 10 redesign

## Observation window

`/tools/memory-test/` received an SEO/content redesign on 2026-12-10. Project rules call for a 7–14 day GSC observation window before further protected-page changes go live. This MVP may be developed and reviewed on a preview/feature branch now; production merge should wait for that window unless product explicitly overrides.

## Scope delivered

- **P0** Standalone `lr-analytics.js` on Memory, Reaction, CPS, Number Memory, Aim Trainer (no `app.js`, so FAQ/menu are not double-bound). Events: page view, `test_started`, `test_completed`, `tool_used` / `repeat_tool_use`. Hash stripped from `page_location`.
- **P1** Memory Test Challenge a Friend: seeded sequences, `#c=` challenge links, copy + native share, friend play without signup, head-to-head result, rematch / challenge another / retry, viral GA4 events.
- **P2** Result UI: comparison is the visual core; no duplicate win banner; button priority Challenge Another Friend → Send a Rematch → Retry/Play Again; unverified-score disclaimer.
- **P3** Fairness: Challenge Another Friend uses the just-played seed+score; Rematch forces play on a new seed before link creation; Retry is practice and labeled as such.
- **P4** Deferred: RQG / WYR / Wheel / auth / rankings / backend.

## Follow-up hardening (same branch)

- Practice scores cannot mint fair challenge links (CTA hidden + hard block).
- `lr_share_entry` is tool-scoped (`memory_test` only); other skill pages clear it and never inherit `share_entry` on ordinary events.
- Challenge opens report `visit_kind` (`unique`/`repeat`) via localStorage so refresh/new-tab does not inflate unique viral opens.
- After a fair challenge finishes, the same link reopens as practice-only (no new `challenge_started`, score not forwardable as a first fair result).
- `share_completed` uses `result_kind=local_action` (friend visits use `share_link_opened`).
- Hash boot uses poll/`hashchange` so invalid and valid challenge links are reliable after navigation.
- Automated tests abort GA4/GTM requests (measurement `G-M7ZMBBB3WB`) and assert zero unblocked collect calls.

## SEO guardrails

No intentional changes to Memory Test URL, Title, Meta Description, H1–H3, Canonical, JSON-LD, or internal links. Challenge state lives only in the URL fragment.

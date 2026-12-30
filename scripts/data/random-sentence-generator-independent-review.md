# Random Sentence Generator — independent second check

**This is a second check, not the source of truth.**

## How this second check was performed

Status: **unconfirmed**. The owner rule is that another model’s participation must be marked unconfirmed when the owner or reviewer cannot verify it from available records. This repository has no worker transcript or raw output for that second check. `/cursor/stores/bc-fdc2e654-e2b6-5779-a242-c4cb165de640` is empty, and the independent reviewer could not read a stored transcript. The review was not rerun for this round.

The implementing agent believes the following happened. These are unverified claims, not a confirmed second check:

- First classification: implementing agent **grok-4.7** (`bc-5b8c30b1-bae7-514e-aa2f-fbed52b24c1d`). That agent wrote the runtime tables. It is not the second check.
- Second check: the implementing agent requested a separate worker. `CreateAgent` requested model `grok-4.6`. The implementing agent believes the worker that ran was `bc-fdc2e654-e2b6-5779-a242-c4cb165de640` on `cursor-grok-4.6-high-fast`.
- A Claude worker launch was attempted first and failed on a usage limit. The implementing agent believes the grok-4.6 worker is the second check that actually ran.
- The implementing agent believes that grok-4.6 worker read the classification JSON, `random-engine.js`, and `random-sentence-generator.js`, used Wiktionary for high-risk verbs, and wrote the original review body below. Cambridge Dictionary returned 403 and was not retried.
- The implementing agent also did dictionary lookups during the first classification. Those lookups are not the second check.

### What the second check actually covered

Covered:
- Verb style and argument classification, including Simple versus Standard/Extended membership and empty-style exclusions.
- Noun classes for this generator’s chosen sense.
- Adjective use and determiner modes, including `other`, `same`, and `next`.
- Runtime determiner rules in `subjectDeterminers`, including the plural `same`/`next` gap.
- Inflection fields, as part of the table check. Inflection was not the only scope.

Not covered:
- The later owner standard that Simple removal requires a structural missing argument, not merely an odd random subject.
- A fresh independent re-review of the eight restored verbs. That rejudgment was done by the implementing agent from dictionary entries and is recorded on each verb’s `source` and `structural` fields.

## Owner rejudgment of eight Simple verbs

The previous blanket removal of `go`, `come`, `remain`, `stay`, `sell`, `happen`, `appear`, and `report` from Simple was not approved. The implementing agent **grok-4.7** rejudged each verb from common dictionary senses. This was not a new independent model review.

All eight were restored to Simple. Each has a common intransitive sense that forms a complete clause. Odd random subjects are treated as semantic oddness, not as a missing object, complement, or locative. `sell` and `report` also stay in Standard/Extended.

| Verb | Verdict | Dictionary basis |
|---|---|---|
| go | restore to Simple | Wiktionary intransitive “move through space”; Merriam-Webster intransitive “leave, depart”: “It’s late. We need to go.” |
| come | restore to Simple | Wiktionary intransitive “move nearer” and “arrive”. |
| remain | restore to Simple | Wiktionary “only 5 candidates remained”; Oxford intransitive “Only about half of the original workforce remains”; Cambridge B2 [I] “Only a few hundred of these animals remain today.” Copulative “remain hungry” is a separate unused sense. |
| stay | restore to Simple | Wiktionary intransitive “remain in a particular place”; “Stay, I command you”. |
| sell | restore to Simple; keep Standard/Extended | Wiktionary sense 1 is transitive, ditransitive, and intransitive: “Sorry, I’m not prepared to sell.” Ergative: “This old stock will never sell.” |
| happen | restore to Simple | Wiktionary intransitive “To occur or take place.” |
| appear | restore to Simple | Wiktionary intransitive “become visible”. Copulative “appear happy” is a separate unused sense. |
| report | restore to Simple; keep Standard/Extended | Wiktionary sense 1 is transitive and intransitive. Journalism sense is ambitransitive: “Andrew Marr reports now…”. |

Follow-up after the original second check: plural `people` + `same`/`next` now uses only `The`, so the generator no longer produces `Some same people` or `Some next people`.

Sample sentence batches in the tests are sample validation only. They do not show that every possible output is grammatical or natural.

Reviewed:

- `/agent/repos/letsrandomize/scripts/data/random-sentence-generator-classification.json` (review copy)
- `/agent/repos/letsrandomize/public/assets/js/random-engine.js` (`WORDS` lists only)
- `/agent/repos/letsrandomize/public/assets/js/random-sentence-generator.js` (runtime classification, pool building, determiner rules; not edited)
- Wiktionary (Cambridge Dictionary returned 403 and was not retried)

The JSON review copy matches the runtime tables in `random-sentence-generator.js` (140 nouns, 133 verbs, 98 adjectives; 0 field-level drift). `WORDS.nouns` lists `door` twice; both the JSON and runtime unique it.

After the owner rejudgment, Simple has 70 verbs. Standard and Extended still have 101 verbs. The eight rejudged verbs are back in Simple.

---

## 1. Overall verdict

**Agree.**

No noun class, verb-pool, or adjective use/mode would be changed on this check. Dual-style verbs were left dual where the claimed Simple and Standard senses are both real for this template generator. Empty-style exclusions were left empty. Pools were not inflated. Pools were not shrunk just to be safer.

Cambridge verb-valency pages were not available (HTTP 403). Wiktionary was used for the high-risk verbs (`die`, `give`, `put`, `set`, `allow`, `look`, `wish`, `see`) and for `time` / `education`.

---

## 2. Noun class disagreements

**None.**

Coverage: every unique `WORDS.nouns` lemma has a record (140/140). Classes used: 116 `singular_countable`, 22 `uncountable`, 1 `plural` (`people`), 1 `excluded` (`others`).

Checked against the stated rules (chosen sense for this generator, not absolute English labels):

| Word | Claimed class | Second-check class | Why this is not a disagreement |
|---|---|---|---|
| people | plural | plural | Only plural lemma. Takes base verb + Some/The; never This/That. |
| others | excluded | excluded | Pronoun-like; not a common noun for Art+adj+noun. |
| child | singular_countable | singular_countable | Lexicon has `child`, not `children`. |
| time | uncountable | uncountable | Wiktionary: countable *and* uncountable. Mass duration/clock-time sense is real: Some/The/This/That time. Counted “an occasion” is a different sense, correctly unused. |
| work | uncountable | uncountable | Mass labor, not a counted artwork. |
| life | singular_countable | singular_countable | “A/every life” is a real counted sense and fits Art+adj+noun. |
| education | uncountable | uncountable | Wiktionary: countable *and* uncountable. Mass “learning” is a real sense. Counted “a good education” also exists; that is an unused alternative, not an error. |
| history, art, power, hope, fear, truth, food, wind | uncountable | uncountable | Mass senses are real. Counted alternatives exist for some of these; shrinking to mass is a chosen-sense call, not a mislabel. |
| fire, light, stone, law, business, service, change, force | singular_countable | singular_countable | Counted senses named in the table are real (a fire, a lamp/beam, a rock, a statute, a firm, a service, an alteration, a force). |
| information, money, water, health, research, air, rain, snow, music, love, peace | uncountable | uncountable | Mass-only or overwhelmingly mass in this lexicon. “A health” / “an information” would be wrong; they are correctly blocked. |
| community, team | singular_countable | singular_countable | Group nouns; this generator uses singular agreement. Correct. |
| sun, moon, sky, earth, world | singular_countable | singular_countable | Definite uses are more typical, but counted/definite senses are real enough for a generator that already warns results may sound unnatural. |
| lot | singular_countable | singular_countable | Plot/set, not the quantifier “a lot of”. |
| home | singular_countable | singular_countable | Dwelling sense takes A/The. |
| door | singular_countable | singular_countable | Duplicate in `WORDS`; one classified lemma. |

No countable label was found that would force ungrammatical A/An on a mass-only noun. No plural other than `people`. `others` is correctly kept out of the plural pool.

---

## 3. Verb pool disagreements

**None.**

Coverage: every `WORDS.verbs` lemma has a record (133/133). At the time of the grok-4.6 check, the style split was 23 Simple-only, 54 Standard+Extended only, 47 Simple+Standard+Extended, 9 empty styles. After the owner rejudgment, that original split is restored.

Every verb that is in both Simple and Standard has a reason stating both senses were reviewed. Standard is always paired with Extended (Extended is the same object-taking pool plus an adverb). Irregular and regular 3sg/plural forms in the JSON match the runtime inflector (`is/are`, `has`, `does`, `goes`, `-ies`, `-es`).

### Empty-style exclusions (agree)

| Word | Claimed styles | Second-check styles | Why |
|---|---|---|---|
| be | [] | [] | Copula; needs a complement. Inflection is still defined, correctly unused in SV/SVO. |
| look | [] | [] | Wiktionary: intransitive often with *at*, or copulative. “Looks a noun” is not English. |
| give | [] | [] | Wiktionary: primarily ditransitive. One random object is the incomplete pattern the rules exclude. |
| put | [] | [] | Typical sense needs object + location. “Puts a book” is incomplete. |
| become, seem | [] | [] | Linking; need a complement. |
| let | [] | [] | Object + bare verb; this generator does not build that. |
| mean | [] | [] | Usually clausal or a tight complement. Random nouns are the wrong pattern. |
| wish | [] | [] | Wiktionary lists a rare transitive NP (“wish an aisle seat”) and a ditransitive “wish someone well”. Simple “wishes” is incomplete; random noun objects are the wrong pattern. Exclusion does not inflate. |
| die | ["simple"] | ["simple"] | Wiktionary: primarily intransitive “stop living”. Transitive use is the cognate “die a (specified) death”. Never Standard. Never “dies a sweet hand”. |

### Dual-style verbs (agree; not inflated)

`try`, `ask`, `leave`, `begin`, `help`, `hear`, `play`, `run`, `move`, `believe`, `write`, `lose`, `pay`, `continue`, `learn`, `change`, `understand`, `watch`, `stop`, `speak`, `read`, `grow`, `open`, `win`, `remember`, `serve`, `pass`, `sell`, `report`, `decide`, `develop`, `eat`, `draw`, `fight`, `sing`, `cook`, `drive`, `teach`, `climb`, `hide`, `paint`, `guess`, `burn`, `count`, `drop`, `drink`, `spread` each have a real intransitive SV reading *and* a real single-object reading. Dual membership is justified.

A later blanket removal took `sell` and `report` out of Simple. The owner rejudgment restored them to Simple and kept them in Standard/Extended.

### Simple-only (agree; not inflated)

`go`, `think`, `come`, `work`, `live`, `happen`, `sit`, `stand`, `walk`, `appear`, `wait`, `stay`, `fall`, `remain`, `sleep`, `dance`, `fly`, `jump`, `laugh`, `smile`, `travel`, `swim` complete an SV sentence in the named sense. Narrower transitives (`walk the dog`, `fly a plane`, `live a life`, `dance a dance`) were correctly left unused.

A later blanket removal took `go`, `come`, `happen`, `appear`, `stay`, and `remain` out of Simple. The owner rejudgment restored them because each has a complete intransitive sense. `live` stays in Simple.

### Standard+Extended only (agree; not inflated)

Object-taking common senses hold for `have`, `do`, `say`, `get`, `make`, `know`, `take`, `see`, `want`, `use`, `find`, `tell`, `call`, `need`, `feel`, `keep`, `show`, `hold`, `bring`, `provide`, `meet`, `include`, `lead`, `follow`, `create`, `add`, `spend`, `offer`, `love`, `consider`, `buy`, `send`, `expect`, `build`, `cut`, `reach`, `kill`, `suggest`, `raise`, `require`, `pull`, `carry`, `catch`, `choose`, `throw`, `fix`, `pour`, `push`, `miss`, `fill`, `plant`, `lift`.

Spot-checks that could have been disagreements, but are not:

- **see** vs **hear** / **watch**: Wiktionary’s common `see` is transitive perception. Simple “sees” is weaker than Simple “hears/watches”. Leaving `see` out of Simple does not inflate. Do not add it.
- **know** vs **understand**: `understand` is dual; `know` is Standard-only. “The teacher knows” can stand, but adding Simple would inflate. Leave as claimed.
- **set**: Wiktionary has locative “put down” *and* single-object “assign / settle / start (a fire) / set the table”. Claimed styles Standard+Extended are acceptable for the assign/settle/start sense. Do not treat like `put` unless the intended sense is only locative. Do not add Simple.
- **allow** vs **let**: Wiktionary’s permission sense is often catenative (`allow X to V`), like `let`. It also takes a single object (`allow a claim`, `allow an appeal`, `allow smoking`). Keep Standard; do not copy `let`’s exclusion.
- **bring** vs **put**: Direct object without a required locative is more available for `bring`. Correctly kept.
- **show** / **send** / **offer** vs **give**: Single-object readings are more available than for `give`. Correctly kept.
- **feel**: Simple “feels” needs a complement; Standard object/touch sense is real. Correct split.
- **appear** / **remain**: Simple stay/become-visible; not Standard linking (“appears a noun” is not English). Correct.
- A later blanket removal took both out of Simple. The owner rejudgment restored them. They remain unused in Standard.

---

## 4. Adjective disagreements

**None on `use` or `determinerMode`.**

Coverage: every `WORDS.adjectives` lemma has a record (98/98). 96 usable, 2 excluded.

| Word | Claimed | Second-check | Why |
|---|---|---|---|
| own | use false | use false | Not a free attributive after A/The/This. “An own house” is ungrammatical. |
| few | use false | use false | Quantifier, not Art+adj+noun. “A few” is outside this determiner set. |
| other | use true, mode `other` | same | No A/An other (runtime uses Another and drops the adjective). No Each other + noun. One/The/Every/This/That other are grammatical. |
| same | use true, mode `definite` | same | A/every/each same is ungrammatical. The/This/That same is the intended pattern. |
| next | use true, mode `definite` | same | A next + noun is ungrammatical. The/This/That next is the intended pattern. |
| able, sure, hungry, tired, busy, lazy, public, little, first, last | use true, default | use true, default | Attributive uses exist. Random pairings may sound odd; that is already in the page warning. |

Related runtime note, **historical / superseded**, **not** a table disagreement: at the time of this second-check write-up, `subjectDeterminers` ignored `determinerMode` for `plural`. The only plural noun is `people`, so `same`/`next` could still yield “Some same people” / “Some next people”. The adjective records themselves were correct; the plural branch did not apply `definite`. Later owner follow-up limited plural `same`/`next` to `The`. This note is historical and no longer describes the current runtime.

---

## 5. Missing required fields

**None at word level.**

Noun records all have `class`, `sense`, `reason`, `review` (`classified`). Classes are only `singular_countable` | `uncountable` | `plural` | `excluded`.

Verb `review` fields record the second-check result. The eight rejudged verbs also record a dictionary `source` and a `structural` note. Those fields are the implementing agent’s rejudgment, not a new second-check model call.

Verb records all have `base` (matches the key), `styles`, `sense`, `structure`, `reason`, `review`, `thirdSingular`, `plural`.

Adjective records all have `use`, `reason`, `review`, `determinerMode` (`default` | `other` | `definite`).

JSON top-level has `note`, `independentReview`, `nouns`, `verbs`, `adjectives`. There is **no** field that states unclassified-word handling or the determiner/verb-valency rules. Those live in the JS comment / `classifyLexicon` and in the first classifier’s claimed rules, not in this JSON. That is a documentation gap in the review copy, not a missing per-word field.

**Historical / superseded:** at the time of this second-check write-up, `independentReview.status` was `pending`, which was expected for that check. The current status is `unconfirmed`.

---

## 6. Unclassified-word handling

**Runtime behavior is described correctly in `random-sentence-generator.js`. The JSON review copy does not describe it.**

JS file header: “Unclassified lexicon entries never enter generation pools.”

`classifyLexicon`:

1. Unique `WORDS` lemmas are the input.
2. A noun/verb/adjective with **no table record** is pushed to `unclassified.*` and is **not** added to generation pools.
3. A noun with a record and `class === 'excluded'` is **not** unclassified; it is also omitted from the noun pool (`others`).
4. An adjective with a record and `use: false` is **not** unclassified; it is also omitted from the adjective pool (`own`, `few`).
5. A verb with a record and `styles: []` is **not** unclassified; it is still listed in `classified.verbs`, then dropped by `verbsForStyle` because it matches no Simple/Standard/Extended pool (`be`, `look`, `give`, `put`, `become`, `seem`, `let`, `mean`, `wish`).

That three-way split (unclassified vs classified-but-unusable vs pooled) is correct. It is easy to confuse (5) with unclassified; empty-style verbs are classified and still never generate.

With the current `WORDS` lists, unclassified counts are zero after uniquing `door`. Any later lexicon addition without a table row would be excluded from generation, which is the intended fail-closed behavior.

---

## 7. Mark

**This is a second check, not the source of truth.**

Runtime source of truth remains `public/assets/js/random-sentence-generator.js`. The grok-4.6 worker did not edit the repository. Later owner follow-up was applied by the implementing grok-4.7 agent. Sample tests do not establish that every possible sentence is grammatical.

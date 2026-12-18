# surveysmith v1 specification

Behavioral contract for `schemaVersion: 1` survey definitions, the headless `core` state machine, submission validation, hashing, CSV export and prefill. The schema ([schema/v1.json](../schema/v1.json)) is the structural source of truth; generated types live in `packages/core/src/types.generated.ts` and are never edited by hand. This spec covers all 15 question types; the first seven (`single`, `multi`, `grid`, `agree`, `text`, `longtext`, `info`) are implemented in phases 2-3 (LP §3, §5). Terms use `LP §N` for `docs/library-plan.md` sections, `A#`/`Q#` for LP §9 assumptions/decided questions, and "build plan" for `.research/orchestration/plan.md`.

## Scope, phases and deferred parts

- **Q3 clearing rule (LP §9 Q3, revised decision 3):** hidden answers stay in memory; they are dropped when a submission is built. See "Clearing and hidden answers".
- **Q13 fixture policy (build plan open question 13 / Q13 decision):** valid fixtures for phases 2-3 use first types only. Fixtures for the eight remaining types (`dropdown`, `number`, `boolean`, `nps`, `rating`, `date`, `slider`, `ranking`) live in `fixtures/schema-only/` and are skipped by parity and render suites until phase 8. Semantic runtime behavior for those types is still specified here so phase 8 adds no schema or logic design.
- **Core dependency rule (build plan decisions 2):** `dom` and `server` declare `@surveysmith/core` in `peerDependencies` and in `devDependencies` as `workspace:*`, never in `dependencies`. `core`, `dom` and `server` keep an empty `dependencies` field. `react` uses peers for `@surveysmith/core` and `react`; only `cli` has runtime dependencies (`yaml`, a JSON Schema validator, `@surveysmith/core`).
- **Deferred (LP §1 non-goals):** builder UI, hosted service, accounts, dashboards, storage, charts/results analysis, online-only types (image choice, file upload, signature, payment), UI translations beyond English (locale maps are accepted), loops/repeated sections, answer piping, quotas, computed scores, an expression-string condition language, direct agent submission, cross-reload persistence, Vue/Svelte/Solid adapters, survey-specific themes or exit effects. Exit transitions are `dom`'s `onExit` hook; `core` only emits events.
- **Runtime trust model (LP §4):** definitions are trusted after CLI validation; submissions never are. The browser and server do not re-validate definitions. `validateSubmission` re-checks every untrusted submission.

## Definition model

Top-level: `schemaVersion: 1`, `id` (survey slug `^[a-z][a-z0-9_-]*$`), `title`, `description?`, `pagination?` (default `single-page`), `hidden?`, `sections` (non-empty), `endings?`. Root `$schema` is optional editor metadata and is ignored everywhere including hashing.

- **Entity ids** (section, question, hidden field, grid row): `^[a-z][a-z0-9_]*$`. Section, question and hidden ids share one namespace and must be unique. `<id>.other` keys cannot collide because ids cannot contain `.`.
- **Reserved names:** no id, option value, grid row value or grid column value may be `__proto__`, `constructor` or `prototype` (`id/reserved-name`). No section, question or hidden id may be `hidden` (`id/reserved-hidden`); `hidden` is the prefix of hidden-field references. The literal option value `other` is reserved when a question has `other: true` (`id/other-value-reserved`).
- **Choices:** options are always `{ value, label, exclusive? }`; values are non-empty strings unique within the question; labels are localized text. Grid rows are `{ value, label }` with id-pattern values unique within the grid; grid columns are `{ value, label }` with any non-empty unique strings. `other` is the fixed sentinel option value for `single`/`multi` with `other: true` (not an authored option value then), and `na` is the fixed `agree` sentinel; authors should not use either as an authored value.
- **Flags:** `required` defaults `false`; `info` questions ignore `required` and `agent` with warnings (`type/required-on-info`, `type/agent-on-info`). `exclusive: true` is valid only on `multi` options (`type/exclusive-not-multi`). `other: true` exists on `single` and `multi` only; `shuffle: true` exists on `multi` only.
- **Hidden fields:** `hidden: [{ id, values? }]`. `values` is optional; when present it is a non-empty unique list of non-empty strings. Missing `values` accepts any non-empty string (open-ended). Hidden fields are declared once and initialised from the page query string or from `createSurvey`'s `hidden` option; the page can set hidden fields directly (for example `skin`).
- **Localized text:** a non-empty string or a non-empty map of language tags matching `^[a-z]{2,3}(-[A-Za-z0-9]+)*$` to non-empty strings. Adapters resolve a map with `options.locale`, then `en`, then the first key in map order; v1 UI chrome is English only.
- **Endings:** optional `{ complete?: { title, description? }, "screen-out"?: { title, description? } }`, at least one key when present. Outcomes are the literals `complete` and `screen-out`; `next` `end` references one of them (schema enum). If the matching screen is absent, adapters use fallback headings `Thank you` (complete) and `Survey ended` (screen-out) with no description.
- **Pagination setting:** `single-page | section | question` on the root; a section overrides with `section | question` only.

## Condition semantics

A condition is `{ all: Condition[] }`, `{ any: Condition[] }`, `{ not: Condition }` or a leaf `{ q, <operator>: <literal> }` with exactly two properties (one `q`, one operator). `all`/`any` arrays are non-empty. Evaluation short-circuits left to right. `not` negates its child.

- **Depth cap:** a leaf has depth 1; each `all`, `any` or `not` adds 1. Maximum allowed depth is 32. `validateDefinition` reports `logic/too-deep` at the condition root for depth > 32; evaluation aborts and returns `false` for the whole condition if depth exceeds 32 (evaluators must stop at 32, never recurse further).
- **Ordering/type compatibility:** ordering (`gt`, `gte`, `lt`, `lte`) only on numeric stored types; `contains` only on `multi`, `text`, `longtext`; equality (`eq`, `ne`, `in`, `notIn`) on scalar stored types, array-valued answers (membership semantics), grid rows and `<id>.other`; `answered` on all answerable targets; `info` accepts no operator. Existing valid fixtures use `notIn` on `multi` and `eq` on `hidden.<id>`, so those are allowed by design; any operator not listed for a target is a definition error (`type/operator-incompatible` or `type/contains-incompatible`).
- **Reference forms (`q`):**
  - `<id>` — question answer.
  - `<gridId>.<rowId>` — grid row answer; resolution checks grids before other-text.
  - `<id>.other` — free-text Other answer of a `single`/`multi` with `other: true`.
  - `hidden.<id>` — declared hidden field.
- **Evaluation inputs:** parsed definition, answers map (may contain stale answers to hidden questions), hidden-field values, and the set of questions already decided visible on the current single pass. A target is "hidden" when its question is not visible on the current path (section skipped/jumped over, or question `visibleIf` false). A hidden target is treated as unanswered even if the answers map retains a value (Q3).

### Leaf truth table by state

| Operator                                                        | Target visible and answered | Target visible and unanswered/empty | Target hidden (question or section not visible) |
| --------------------------------------------------------------- | --------------------------- | ----------------------------------- | ----------------------------------------------- |
| `eq`, `ne`, `in`, `notIn`, `gt`, `gte`, `lt`, `lte`, `contains` | compare per operator table  | `false`                             | `false`                                         |
| `answered: true`                                                | `true`                      | `false`                             | `false`                                         |
| `answered: false`                                               | `false`                     | `true`                              | `true`                                          |

Unanswered/empty means the target is absent, or one of the empty values in "Answer shape per type" (for example `""`, `[]`, `{}`, whitespace-only text, a grid with no answered row). `answered: false` is the only leaf that can be true for an unanswered or hidden target. Hidden fields are always visible to conditions; `hidden.<id>` is answered iff a non-empty value is present in `hidden`.

### Compatibility and comparison by target type

`—` means the operator is a definition error (`type/operator-incompatible`, or `type/contains-incompatible` for `contains`). Literals are checked by `type/unknown-option` (value must be a valid answer value for the target: an option/column value, agree 1-5 or `"na"` when allowed, boolean, finite number, string date, etc.).

Legend: **S** scalar strict equality/list membership; **A** array membership (`eq v`: non-empty and some element `=== v`; `ne v`: non-empty and no element `=== v`; `in [..]`: non-empty and some element appears in the list; `notIn [..]`: non-empty and no element appears in the list); **M** array includes; **N** numeric comparison with a number literal; **C** case-sensitive substring `value.includes(literal)` with a string literal; **ans** answered rules in the state table.

| Target               | Stored value                           | `eq`/`ne`/`in`/`notIn` | `gt`/`gte`/`lt`/`lte`         | `contains` | `answered`                              |
| -------------------- | -------------------------------------- | ---------------------- | ----------------------------- | ---------- | --------------------------------------- |
| `single`, `dropdown` | option value string                    | S                      | —                             | —          | ans                                     |
| `multi`              | unique option values string[]          | A                      | —                             | M          | ans                                     |
| `ranking`            | permutation string[]                   | A                      | —                             | —          | ans                                     |
| `agree`              | integer 1-5, or `"na"` with `naOption` | S                      | N; `"na"` answers are `false` | —          | ans                                     |
| `number`, `slider`   | finite number                          | S                      | N                             | —          | ans                                     |
| `nps`                | integer 0-10                           | S                      | N                             | —          | ans                                     |
| `rating`             | integer 1..`max` (default 5)           | S                      | N                             | —          | ans                                     |
| `boolean`            | `true` or `false`                      | S                      | —                             | —          | ans                                     |
| `date`               | `"YYYY-MM-DD"` string                  | S                      | —                             | —          | ans                                     |
| `text`, `longtext`   | string                                 | —                      | —                             | C          | ans                                     |
| `grid` question id   | row map                                | —                      | —                             | —          | ans (any row answered)                  |
| grid row `single`    | column value string                    | S                      | —                             | —          | ans                                     |
| grid row `multi`     | unique column values string[]          | A                      | —                             | —          | ans                                     |
| `<id>.other`         | trimmed string                         | S                      | —                             | —          | ans (other selected and text non-empty) |
| `hidden.<id>`        | non-empty string                       | S                      | —                             | —          | ans                                     |
| `info`               | no value                               | —                      | —                             | —          | —                                       |

Ordering operators are allowed only on stored numeric types (`agree`, `number`, `nps`, `rating`, `slider`). `contains` is allowed only on `multi` (array includes) and `text`/`longtext` (case-sensitive substring). Equality operators are allowed on the scalar types above, on array-valued answers with membership semantics, on grid rows and on `<id>.other`. Any other combination is a definition error. Comparisons never coerce types; a literal type mismatch is never coerced at runtime and is rejected by validation where listed.

### Condition ordering, references and checks

A condition may reference only a question that is strictly earlier in file order than the condition's owner, or any hidden field. Owner positions: a section's `visibleIf` is evaluated before the section's first question (only earlier sections' questions qualify); a question's `visibleIf` is evaluated in question order (earlier questions in the same section qualify, itself and later questions do not); a section's `next` rules are evaluated after all questions in that section (all questions in the section and earlier sections qualify). References to later or self questions are `logic/forward-reference`; unknown targets are `logic/unknown-question`, `logic/unknown-hidden`, `logic/unknown-grid-row` or `logic/unknown-other`; unresolved targets skip further literal/operator checks for that leaf. Hidden fields are always earlier than everything.

## Path resolution

`resolvePath(def, answers, hidden)` returns `{ sections: string[], visible: Set<string>, end: "complete" | "screen-out" }`. `sections` lists visible section ids in visit order; `visible` contains every visible question id (including `info`); hidden fields are not in `visible`.

1. Set `current = 0`, `sections = []`, `visible = {}`, `end = "complete"`. `answers` is read as-is but a question not yet marked visible in this walk counts as unanswered/hidden.
2. While `current < def.sections.length`:
   1. Let `S = def.sections[current]`. Evaluate `S.visibleIf` (absent means true) against the answers/hidden and the visibility decided so far. If false, advance `current += 1` and continue (skip S; its questions and next rules do not run).
   2. Append `S.id` to `sections`. For each question `Q` of `S.questions` in file order: evaluate `Q.visibleIf` (absent means true). If true add `Q.id` to `visible`; otherwise `Q` is hidden for this walk (answers to it remain in memory but are treated as unanswered for all later conditions).
   3. Evaluate `S.next` rules in file order. A rule with no `if` matches unconditionally; otherwise evaluate `if` against current answers/hidden and decided visibility. The first matching rule wins:
      - `goto`: set `current` to the index of the target section and continue the loop. The target may itself be skipped by its own `visibleIf`; skipped targets advance in file order, never re-run the earlier section's next rules.
      - `end`: set `end` to `"complete"` or `"screen-out"` and stop; return.
      - If no rule matches, advance `current += 1`.
3. If the loop ends without an `end` rule, `end` is `"complete"`. Return `{ sections, visible, end }`.

Forward-only definitions make the walk single-pass: `next.goto` always targets a later section index, so each section is visited at most once and no fixed point is needed. A section skipped by `visibleIf` or jumped over is absent from `sections` and its questions are not in `visible`; an earlier `next` rule is not reconsidered after a target is skipped. `resolvePath` is recomputed after every answer change; pagination does not affect path resolution.

### Clearing and hidden answers (Q3)

- **Memory:** when navigation or an answer change hides a question (its section drops out via `visibleIf`, a jump skips its section, or its own `visibleIf` becomes false), its answer and `<id>.other` stay in the answers map. They are not cleared on the spot. If the branch later shows the question again, the stored answer is still there.
- **Logic and validation:** hidden answers are ignored by condition evaluation (hidden target = unanswered) and by page validation. Required questions are validated only when visible on the current path. The page renders only visible sections/questions; hidden old answers are not shown and do not count toward `progress`.
- **Submission:** `toSubmission` includes only answered visible answerable questions (and `<id>.other` only when its base answer is visible and selects `"other"`). Hidden answers are dropped. The server recomputes visibility from the submitted answers; if a submission still contains an answer key for a hidden question or its `<id>.other`, it is rejected with `submission/hidden-answer`.
- **State mutation rule:** explicitly deselecting the Other choice (or selecting an exclusive option that clears it) removes `<id>.other` immediately. Deselecting an ordinary option updates the answer immediately. Only hiding by visibility/jump retains values.

## Pagination

Root `pagination` defaults to `single-page`. A section's effective mode is `section.pagination ?? def.pagination`. Pages are cut from the current resolved path's visible sections and visible questions; `info` counts as a visible question for placement but is not answerable.

| Effective mode | Page cutting                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `single-page`  | Consecutive visible sections with effective mode `single-page` merge into one page. The page's `sections` are those visible sections in path order that have at least one visible question; its `questions` are all their visible questions in file order (info stays inline). A section with no visible question contributes nothing.                                                                                                                 |
| `section`      | Each visible section with at least one visible question is its own page, with all its visible questions in file order (info inline). Adjacent `section`-mode sections do not merge.                                                                                                                                                                                                                                                                    |
| `question`     | Each visible answerable question in the section is its own page, with `info` blocks folded as below. `info` attaches to the next visible answerable question in the same section; consecutive `info` blocks before that question share its page. Any `info` with no later visible answerable question in the same section is its own page (so two trailing info blocks make two pages). A section with only `info` yields one page per visible `info`. |

A mixed definition walks the path in order: a `single-page` run is flushed when a `section` or `question` section begins, and vice versa. Every page is `{ sections: string[], questions: string[] }` (ids in path/file order) and is non-empty. If no page has any question, `pages` is empty.

**Info placement decision (question mode):** an `info` block attaches to the page of the next visible answerable question in the same section, or is its own page when no visible answerable question follows in that section; this keeps intro text with the first question instead of costing an extra click, while trailing text still renders.

**State and progress:**

- Pages are recomputed whenever answers change the resolved path or visibility. The state tracks an active page index, clamped to `0..totalPages-1` (`0` when there are no pages); the current page is that index.
- `State.page` is the active page (`{ sections: [], questions: [] }` when there are no pages).
- `State.progress` is `{ currentPage, totalPages, answered, total }`: `currentPage` is 1-based (`0` if `totalPages === 0`), `totalPages` is the number of pages on the current path, `total` is the number of visible answerable questions on the current path (info excluded), and `answered` is how many of those questions count as answered under "Answer shape per type". It is a snapshot, not a percentage; adapters may show `currentPage/totalPages` and/or `answered/total`.
- `isLastPage` is true when `totalPages === 0` or the active index is `totalPages - 1`. `canGoBack` is true when the active index is greater than 0 (and status is not terminal).
- `State.status` is `"in-progress"` until the last page is submitted with `next()`, then becomes the resolved outcome `"complete"` or `"screen-out"`. If the path has no pages at creation, status is the resolved outcome immediately. Terminal statuses reject further `next` and `back` navigation.

## Core state and events

- `createSurvey(def, { answers?, hidden?, locale?, types?, seed?, prefill?, startToken? })` initializes visible path/pages, merges initial `answers`/`hidden` (prefill values are validated by `parsePrefill` or the caller), stores `seed` for deterministic shuffle, and starts in-progress at page index 0. A custom type registered through `types` provides its `validate`, optional `isEmpty` and `csvColumns`.
- `setAnswer(id, value)` updates an answer for a visible answerable question id, `<id>.other`, or clears with an empty value. For `multi`, selecting an exclusive option clears every other selected value and `<id>.other`; selecting any non-exclusive option clears all exclusive options; removing `"other"` clears `<id>.other`. It recomputes path/pages/progress/errors and clears `State.errors`. It does not emit `answer-committed` until a transition commits.
- `State.errors` maps visible answerable question ids on the current page to one or more validation `Issue`s from a failed `next()`; it is an empty object when there are no errors and is cleared on `setAnswer`, `back()` or a successful `next()`.
- `next()` validates visible answerable questions on the current page (required + value rules). On failure it stores errors per question and returns without emitting events or moving. On success it commits changed answers: for each answer key on the leaving page whose value changed since the last commit, emit `answer-committed { id, value }` in question order (base id then `<id>.other`, with `value` equal to the new stored value or `null` when cleared); then advance status/page, recompute path/pages, and emit `step-changed { from, to, direction: "next" }` using 0-based page indices (`to` equals the old page count when moving to the ending screen). `answer-committed` therefore always precedes `step-changed` on every `next()`.
- `back()` returns to the previous page (allowed when `canGoBack`), commits changed answers the same way, recomputes path/pages, and emits `step-changed { from, to, direction: "back" }`.
- `toSubmission(hash, { client?, startToken? })` builds a submission from the current answers/hidden, re-evaluated path and outcome; see "Submission". `meta.client` is included as given; `meta.startToken` is the argument if supplied, else the value from `createSurvey`.
- `shuffle: true` on `multi` shuffles option display order only. With a `seed` the order is deterministic for that seed; core exposes the same order for the lifetime/seed; stored values, option order in CSV, and visibility never change. `shuffle` does not randomize grid rows/columns or ranking initial order.

## Answer shape per type

The answers map is keyed by question id, plus `<id>.other` for single/multi with `other: true`. Unanswered means the key is absent or holds the type's empty value; `toSubmission` omits unanswered keys and empty grid rows.

| Type       | Stored value                                                         | Empty / unanswered value                           | Required rule (when visible)                                                                         | Additional validation                                                                                                                                                               |
| ---------- | -------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `single`   | option value string; `"other"` when Other is chosen                  | absent or `""`                                     | a valid option value, or `"other"` with non-empty `<id>.other`                                       | value must be in options, or `"other"` only when `other: true`                                                                                                                      |
| `dropdown` | option value string                                                  | absent or `""`                                     | a valid option value                                                                                 | no `other`, no `shuffle`                                                                                                                                                            |
| `multi`    | array of unique option values (`"other"` included when Other chosen) | absent or `[]`                                     | non-empty array, and if `"other"` present, non-empty `<id>.other`                                    | each value in options or `"other"` when enabled; duplicates rejected; exclusive conflict rejected; order not significant (clean output uses option order)                           |
| `grid`     | single: `{ [row]: columnValue }`; multi: `{ [row]: columnValue[] }`  | absent, `{}`, or rows with empty value/`[]`        | **every row** answered (single: valid column string; multi: non-empty unique array of valid columns) | unknown row keys or column values rejected; optional grids may answer a subset; empty rows omitted from submission; multi row array order not significant (clean uses column order) |
| `agree`    | integer `1`-`5`, or `"na"`                                           | absent                                             | present valid value                                                                                  | `"na"` allowed only when `naOption` is defined                                                                                                                                      |
| `text`     | string, stored verbatim                                              | absent, `""`, or whitespace-only (`trim() === ""`) | trimmed length > 0                                                                                   | `minLength`/`maxLength` (effective max `min(maxLength ?? 5000, 5000)` code points); `format: email` regex below                                                                     |
| `longtext` | string, stored verbatim                                              | absent, `""`, or whitespace-only                   | trimmed length > 0                                                                                   | same length rules as `text`; no format                                                                                                                                              |
| `info`     | no value                                                             | always                                             | never required (`required`/`agent` warnings)                                                         | any answer key for an info question is rejected as unknown id                                                                                                                       |
| `number`   | finite JSON number                                                   | absent                                             | present finite number                                                                                | `min`/`max` inclusive bounds; if `step` defined, `(value - (min ?? 0)) / step` must be within `1e-9` of an integer; no `step` means any finite value in range                       |
| `boolean`  | `true` or `false`                                                    | absent (false is answered)                         | present boolean                                                                                      | none                                                                                                                                                                                |
| `nps`      | integer `0`-`10`                                                     | absent                                             | present integer 0-10                                                                                 | none                                                                                                                                                                                |
| `rating`   | integer `1`-`max` (`max` defaults 5, integer >= 2)                   | absent                                             | present valid integer                                                                                | none                                                                                                                                                                                |
| `date`     | string `YYYY-MM-DD`                                                  | absent or `""`                                     | present valid date                                                                                   | four-digit year 0001-9999, month 1-12, real Gregorian calendar day (leap-year aware); no time or zone                                                                               |
| `slider`   | finite number in `[min,max]`                                         | absent                                             | present valid number                                                                                 | `min <= max` required in definition; inclusive bounds; `step` defaults 1 and applies from base `min`: `(value - min) / step` within `1e-9` of an integer                            |
| `ranking`  | array containing every option value exactly once, in ranked order    | absent or `[]`                                     | present full permutation                                                                             | any present array must be a permutation (no missing/duplicate/unknown values); empty is unanswered, partial arrays are invalid                                                      |

**Text details.** Lengths count Unicode code points (`Array.from(value).length`). `text`/`longtext` are stored as entered (not trimmed) but whitespace-only counts as unanswered and fails required; the server rejects over-limit values. `format: email` requires the raw string to match `^[^\s@]+@[^\s@]+\.[^\s@]+$`; empty optional email skips the check. Default maximum length for `text`/`longtext` is 5000 code points and is always enforced even if `maxLength` is larger.

**`<id>.other` rules.** Valid only on `single`/`multi` with `other: true`. The base answer includes the literal value `"other"` and the separate key `<id>.other` holds the text. The text is stored trimmed of leading/trailing whitespace, must be non-empty after trimming when `"other"` is selected, and is limited to 5000 code points. A base answer that selects `"other"` without non-empty Other text is not a complete answer and counts as unanswered. It is stored only when `"other"` is selected; removing `"other"` clears it; when the base question is hidden it is retained in memory with the base answer but dropped from submission. Server rejects `<id>.other` without `"other"` selected (`submission/other-not-selected`) and `"other"` selected without usable text (`submission/missing-other`).

**Exclusive options.** `exclusive: true` is allowed only on `multi` options. In the state machine, selecting an exclusive option clears all other selected values and `<id>.other`; selecting a non-exclusive option clears any selected exclusive option. A valid submitted multi answer is a unique array containing either one exclusive option alone, or non-exclusive options (plus `"other"` if enabled). Any mix is rejected by the server (`submission/exclusive-conflict`).

**Required summary.** `required` defaults false and applies only to visible answerable questions on the current path. Empty whitespace-only text, empty arrays, empty grids, absent booleans/numbers/choices/dates/agrees and unanswered ranking all fail required. A required grid requires every row to be answered. `info` can never be answered or required.

## Meta, prefill and start token

Submission shape:

```json
{
  "schemaVersion": 1,
  "surveyId": "survey-id",
  "definitionHash": "sha256:<64 lowercase hex>",
  "answers": { "question_id": "value", "question_id.other": "text" },
  "hidden": { "src": "hn" },
  "meta": {
    "outcome": "complete",
    "prefilled": { "question_id": "value" },
    "startToken": "opaque",
    "client": {}
  }
}
```

- **`meta.outcome`:** always `"complete"` or `"screen-out"` in a core submission, taken from `resolvePath(...).end`. A completed walk with no `end` rule is `"complete"`; a matching `next` `end` rule is its outcome. A screened-out respondent is still submitted with `"screen-out"` (LP §9 A9); the handler decides storage.
- **`meta.prefilled`:** always present in core output, `{}` when none. Maps each accepted prefilled answer key (question id or `<id>.other`) to the value that arrived in the link, after validation/normalization. It is a snapshot of the original prefilled value; it is not updated when the respondent edits or deletes the answer. Rejected prefilled values are absent from `meta.prefilled` and listed in `parsePrefill().rejected`.
- **`meta.startToken`:** optional string, opaque to `core`. Core copies it into the submission unchanged and never parses or validates its contents; the server's `minTime` guard validates or rejects it (`submission/min-time`). Omitted if not supplied.
- **`meta.client`:** optional JSON object supplied by the page, default `{}`, stored as given. Never used in path resolution, answer validation, outcome or any other decision. The cap is **4096 bytes**: the UTF-8 byte length (`TextEncoder.encode(JSON.stringify(meta.client)).length`) of its compact JSON serialization. `validateSubmission` reports `submission/client-too-large` at `/meta/client` when the serialized size exceeds the cap (default `4096`, overridable by `validateSubmission`'s `{ maxClientBytes }` option). Key order in `client` does not affect validation; it does affect serialization byte length only as stored. Non-object `client` is a shape issue (`submission/wrong-shape`).

### Prefill encoding

- **Link:** `baseUrl` with any existing `#fragment` removed, plus `#prefill=` plus the percent-encoded UTF-8 bytes of the canonical JSON of the answers object. Canonical JSON uses the same serializer as hashing (sorted object keys by UTF-16 code unit order, no whitespace, arrays in order, `undefined` omitted) and `encodeURIComponent` percent-encoding. A link is deterministic for the same answers object. The fragment is never sent to the server.
- **`buildPrefillUrl(def, answers, baseUrl, { onWarning? }?)`:** builds the link from the provided answers without adding hidden fields. If the resulting URL string is longer than **2000 characters** (`PREFILL_WARNING_LENGTH = 2000`), it calls `onWarning(message)` when supplied (and the CLI prints the warning to stderr); the link is still returned. Threshold is a warning only, not a hard cap (LP §9 A14).
- **`parsePrefill(def, urlFragment)`:** returns `{ answers, rejected: Issue[] }`. No fragment / empty fragment / fragment not starting with `prefill=` returns empty answers and no issues. A `prefill=` payload that fails percent-decoding, JSON parsing or is not a plain object returns empty answers with one `submission/prefill-invalid` issue at `/prefill`. Each key/value is validated against the definition using the same answer rules as `validateSubmission`, processing keys in definition answer-key order (question id, then its `<id>.other`, across sections in file order): values are checked for shape, options/scale/length/format, option visibility and required completeness; unknown keys become `submission/unknown-id`, a value for a question hidden under the answers accepted so far becomes `submission/hidden-answer`, Other text without `"other"` becomes `submission/other-not-selected`, etc. Rejected entries are omitted from `answers` and reported as the same `submission/*` issue code with path `/prefill/<key>`. Accepted values are normalized like clean answers (multi/multi-row arrays in definition order, `<id>.other` trimmed). Hidden keys (`hidden.*`) are not prefillable.
- **Page behavior (LP §3, §4, §9 Q3):** the page fills accepted prefilled values, visibly marks each prefilled field, and shows the notice `N answers were prefilled, please review` where `N` is the number of keys in `meta.prefilled`; rejected values are dropped and reported (CLI/agent renders `rejected`). A prefilled answer is not trusted: it passes the same validation and `meta.prefilled` records accepted ids and values for analysis. Hidden fields come from the query string, not prefill.

## Definition hashing

`hashDefinition(def)` is async and returns `"sha256:" + lowercaseHex(SHA-256(UTF-8(canonical)))` where `canonical` is produced from the parsed definition object:

1. Copy the root object and remove a root `$schema` property if present (root only; editor metadata does not change the hash). YAML and JSON forms of one survey hash identically.
2. Serialize objects with keys sorted recursively by UTF-16 code unit order (JavaScript `<` comparison of key strings, not locale order). Omit object properties whose value is `undefined`. Arrays keep order; `undefined` array elements serialize as `null` (parsed JSON/YAML never contains them).
3. Use compact JSON: no whitespace; strings escaped by `JSON.stringify`; numbers/booleans/null by `JSON.stringify` (no NaN/Infinity in valid parsed definitions).
4. Hash the UTF-8 bytes of that string with SHA-256; prefix `sha256:` and lowercase hex.

Worked example — definition (the `$schema` property is removed before hashing):

```json
{
  "$schema": "https://nejcm.github.io/surveysmith/schema/v1.json",
  "schemaVersion": 1,
  "id": "hash-example",
  "title": "Hash example",
  "sections": [{ "id": "main", "questions": [{ "id": "q1", "type": "text", "title": "First" }] }]
}
```

Canonical string:

```text
{"id":"hash-example","schemaVersion":1,"sections":[{"id":"main","questions":[{"id":"q1","title":"First","type":"text"}]}],"title":"Hash example"}
```

Hash:

```text
sha256:cc10f5f8c370408f22d00c72627cd55fc341aecd5cec0f292e7328159a0e89c8
```

## Submission validation

`validateSubmission(def, submission, { maxClientBytes = 4096 }?)` is synchronous and returns `{ ok: true, clean }` or `{ ok: false, issues }`. `clean` is a normalized copy safe to store: only declared fields, visible answered answers (empty values omitted), multi/multi-grid arrays in definition option/column order, trimmed `<id>.other`, declared hidden fields with provided values, defaulted meta (`prefilled: {}`, `client: {}`), and no unknown fields.

Validation order and rules:

1. **Shape:** `submission` must be a plain object with only `schemaVersion`, `surveyId`, `definitionHash`, `answers`, `hidden`, `meta` (`submission/invalid-shape` at the offending pointer, `""` for root/unknown top-level fields). `schemaVersion` must be `1` (`submission/schema-version` at `/schemaVersion`). `surveyId` must equal `def.id` (`submission/survey-mismatch` at `/surveyId`). `definitionHash` must be a string (format checked by the server handler; handler compares with `hashDefinition` and returns 409 `submission/hash-mismatch` at `/definitionHash`). `answers` and `hidden` must be plain objects; `meta` must be a plain object; missing `answers`/`hidden`/`meta` is invalid shape.
2. **Meta:** `meta.outcome` must be `"complete"` or `"screen-out"` (`submission/invalid-metadata` at `/meta/outcome`). `meta.prefilled`, when present, must be a plain object mapping valid answer keys to values whose shape/options are valid for that key (`submission/invalid-metadata` at `/meta/prefilled` or `/meta/prefilled/<key>`); it is not required to match the final answers or pass visibility. `meta.startToken` when present must be a string (`submission/invalid-metadata` at `/meta/startToken`); core does not inspect its content. `meta.client` absent defaults to `{}`; when present it must be a plain JSON object (`submission/wrong-shape` at `/meta/client`) and its UTF-8 compact JSON length must not exceed `maxClientBytes` (`submission/client-too-large` at `/meta/client`). Unknown meta keys are `submission/invalid-shape` at `/meta/<key>`.
3. **Hidden fields:** each key in `hidden` must be a declared hidden field id (`submission/unknown-hidden` at `/hidden/<id>`); the value must be a non-empty string (`submission/wrong-shape` at `/hidden/<id>`), and when the definition declares `values`, it must be one of them (`submission/unknown-hidden-value` at `/hidden/<id>`).
4. **Path recomputation:** evaluate the single-pass path using the submitted answers and hidden values, treating a question not yet visible in the pass as hidden/unanswered. Visible answerable question ids and visible `<id>.other` are legitimate; all other known answer keys are hidden-answer errors.
5. **Answer checks:** for every key in `answers`: unknown answerable id or `<id>.other` base (including `info` ids and unknown ids) -> `submission/unknown-id` at `/answers/<key>`; known answerable question not visible on the recomputed path -> `submission/hidden-answer` at `/answers/<key>`; visible question -> check shape and type rules from "Answer shape per type" emitting the specific `submission/*` code at the pointer to the offending value/key. Empty values (as defined in the answer table, including `[]`, `{}`, whitespace-only text, `""`) are treated as unanswered: an optional empty is accepted and omitted from `clean`, while a required empty produces `submission/missing-required`. Answer keys for hidden questions are rejected even though the in-memory browser state may contain them. Duplicate values in multi/ranking/grid rows are shape/option errors as specified above.
6. Collect all issues (do not stop at the first). No answer value is trusted for coercion; unknown values are rejected, not dropped. `submission/client-too-large` is the only client-metadata validation besides shape/meta checks; client contents are never used in validation.

Server handler status mapping (LP §5 Phase 4): 200 with `clean` passed to the user's `onSubmit`; 400 with issues for validation failures; 409 `submission/hash-mismatch` for hash mismatch; 413 `submission/body-too-large`; 429 `submission/rate-limited`; guard rejections use their listed `submission/*` codes (`submission/invalid-json`, `submission/honeypot`, `submission/min-time`, `submission/turnstile-failed`). A throwing `onSubmit` returns 500 without leaking error text.

## CSV export (`surveysmith export`)

Input is JSON Lines: one response record per line in input order. A record is a submission object (fields `schemaVersion`, `surveyId`, `definitionHash`, `answers`, `hidden`, `meta`) plus optional server-added fields `id` (response id), `submittedAt` (ISO timestamp) and `durationSeconds` (number); missing optional fields become empty cells. The CSV always has a header row, UTF-8 without BOM, LF (`\n`) line endings, and RFC 4180 quoting: a field containing comma, double quote, CR or LF is wrapped in `"` with internal `"` doubled. Empty unanswered values are empty cells; booleans are `true`/`false`; numbers use canonical decimal string (`String(n)`); arrays/objects use compact `JSON.stringify` (no spaces); rows follow input order.

**Column order:**

1. **Meta columns**, omitted entirely with `--no-meta`, in this order: `response_id` (`id`), `submitted_at` (`submittedAt`), `duration_seconds` (`durationSeconds`), `survey_id` (`surveyId`), `definition_hash` (`definitionHash`), `outcome` (`meta.outcome`), `prefilled` (compact JSON of `meta.prefilled ?? {}`), `client` (compact JSON of `meta.client ?? {}`).
2. **Answer columns** in definition order (sections in file order, questions in file order), skipping `info` questions and every question whose id is excluded by `--exclude`:

| Question type                           | Column(s)                                                                                                                    | Cell                                                                                                  |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `single`                                | `<id>`; plus `<id>.other` immediately after if `other: true`                                                                 | option value string (`"other"` when Other chosen); other text in `<id>.other`                         |
| `dropdown`                              | `<id>`                                                                                                                       | option value string                                                                                   |
| `multi`                                 | `<id>.<optionValue>` for each option in definition option order; plus `<id>.other` after the option columns if `other: true` | `1` if selected, `0` otherwise; other text in `<id>.other`                                            |
| `grid` single                           | `<id>.<rowValue>` for each row in definition row order                                                                       | selected column value or empty                                                                        |
| `grid` multi                            | `<id>.<rowValue>` for each row in definition row order                                                                       | compact JSON array of selected column values in definition column order, or empty when row unanswered |
| `agree`                                 | `<id>`                                                                                                                       | `1`-`5` or `na`                                                                                       |
| `text`, `longtext`                      | `<id>`                                                                                                                       | raw string                                                                                            |
| `number`, `nps`, `rating`, `slider`     | `<id>`                                                                                                                       | number string                                                                                         |
| `boolean`                               | `<id>`                                                                                                                       | `true` / `false` / empty                                                                              |
| `date`                                  | `<id>`                                                                                                                       | date string                                                                                           |
| `ranking`                               | `<id>`                                                                                                                       | compact JSON array of all option values in ranked order, or empty                                     |
| `info`                                  | none                                                                                                                         | none                                                                                                  |
| any `single`/`multi` with `other: true` | `<id>.other`                                                                                                                 | trimmed other text or empty                                                                           |

3. **Hidden columns** in declaration order: `hidden.<id>` for each top-level hidden field; value or empty.

**Flags:** `--exclude` takes a comma-separated list (may be repeated) of question or hidden field ids; excluding a question drops every column derived from it (`<id>`, `<id>.<option>`, `<id>.<row>`, `<id>.other`); excluding a hidden id drops `hidden.<id>`. An unknown excluded id is a usage error (exit code 2). `--no-meta` drops all eight meta columns; it does not drop hidden or answer columns. `--exclude` and `--no-meta` compose.

### Worked CSV example

Definition:

```yaml
schemaVersion: 1
id: csv-example
title: 'CSV example'
hidden:
  - id: src
    values: ['web', 'email']
sections:
  - id: main
    title: 'Main'
    questions:
      - id: role
        type: single
        title: 'Role'
        other: true
        options:
          - { value: 'dev', label: 'Developer' }
          - { value: 'pm', label: 'Product manager' }
      - id: tools
        type: multi
        title: 'Tools'
        other: true
        options:
          - { value: 'a', label: 'Tool A' }
          - { value: 'b', label: 'Tool B' }
      - id: rating
        type: agree
        title: 'Agree?'
        naOption:
          label: 'N/A'
      - id: checks
        type: grid
        title: 'Checks'
        mode: single
        rows:
          - { value: 'r1', label: 'Row one' }
          - { value: 'r2', label: 'Row two' }
        columns:
          - { value: 'yes', label: 'Yes' }
          - { value: 'no', label: 'No' }
      - id: note
        type: longtext
        title: 'Note'
      - id: explain
        type: info
        title: 'Info'
```

Two response lines (the definition hash shown is the hash of the definition above, `sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5`):

```jsonl
{"id":"r1","submittedAt":"2026-12-18T10:00:00.000Z","durationSeconds":42,"schemaVersion":1,"surveyId":"csv-example","definitionHash":"sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5","answers":{"role":"other","role.other":"Designer","tools":["a","other"],"tools.other":"Script","rating":"na","checks":{"r1":"yes","r2":"no"},"note":"Line one, with comma"},"hidden":{"src":"web"},"meta":{"outcome":"complete","prefilled":{"role":"dev"},"client":{"screen":12}}}
{"id":"r2","submittedAt":"2026-12-18T10:05:00.000Z","durationSeconds":8,"schemaVersion":1,"surveyId":"csv-example","definitionHash":"sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5","answers":{"role":"pm","rating":4,"checks":{"r1":"no"}},"hidden":{"src":"email"},"meta":{"outcome":"screen-out","prefilled":{},"client":{}}}
```

CSV output (default flags):

```csv
response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,role,role.other,tools.a,tools.b,tools.other,rating,checks.r1,checks.r2,note,hidden.src
r1,2026-12-18T10:00:00.000Z,42,csv-example,sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5,complete,"{""role"":""dev""}","{""screen"":12}",other,Designer,1,0,Script,na,yes,no,"Line one, with comma",web
r2,2026-12-18T10:05:00.000Z,8,csv-example,sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5,screen-out,{},{},pm,,0,0,,4,no,,,email
```

## Error code catalogue

Codes are `<area>/<kebab-name>`. Issue objects are `{ code, severity, path, message, hint? }`; `path` is an RFC 6901 JSON Pointer into the parsed document (`""` is root, escaping `~` as `~0` and `/` as `~1`). The CLI maps each issue path back to a YAML/JSON line and column and adds `line`/`column` to output. Hint templates use `<...>` placeholders filled by the validator. All errors are `error` unless marked `warning`; warnings never make validation fail.

### Schema structural codes (`schema/*`)

Produced by the CLI from stock JSON Schema draft-07 Ajv errors against `schema/v1.json`; `path` is Ajv's `instancePath`. `additionalProperties` reports the object path with `params.additionalProperty` in the message/hint. The CLI maps Ajv keywords to the names below (dashed camelCase: `additionalProperties` -> `schema/additional-properties`, `minItems` -> `schema/min-items`, `exclusiveMinimum` -> `schema/exclusive-minimum`, `oneOf` -> `schema/one-of`, `anyOf` -> `schema/any-of`, `false schema` -> `schema/false-schema`, `if` -> `schema/if`). Loader errors come from the `yaml`/JSON parser.

| Code                           | Severity | Path convention                                 | Meaning                                                                                                                                  | Hint template                                                         |
| ------------------------------ | -------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `schema/parse-error`           | error    | `""`                                            | YAML/JSON syntax error                                                                                                                   | Fix syntax at line/column shown                                       |
| `schema/duplicate-key`         | error    | pointer to the mapping containing the duplicate | YAML mapping contains a duplicate key (`yaml` DUPLICATE_KEY)                                                                             | Remove one of the duplicate `<key>` entries                           |
| `schema/type`                  | error    | pointer to value                                | Value has the wrong JSON type (for example unquoted numeric option value/label)                                                          | Use a `<expectedType>`; quote YAML strings                            |
| `schema/required`              | error    | pointer to enclosing object                     | Required property is missing                                                                                                             | Add `<missingProperty>`                                               |
| `schema/enum`                  | error    | pointer to value                                | Value is not one of the allowed enum values (including invalid `next.end` outcome references, question types, pagination, agent, format) | Use one of: `<allowed>`                                               |
| `schema/const`                 | error    | pointer to value                                | `schemaVersion` is not `1`                                                                                                               | Set `schemaVersion: 1`                                                |
| `schema/pattern`               | error    | pointer to string                               | String violates an id/date/question-reference pattern                                                                                    | Match pattern `<pattern>` (lowercase id format `<sample>`)            |
| `schema/additional-properties` | error    | pointer to object                               | Unknown property `<additionalProperty>`                                                                                                  | Remove or rename `<additionalProperty>`                               |
| `schema/min-items`             | error    | pointer to array                                | Array is shorter than the minimum (sections, questions, options, rows, columns, next, hidden.values, condition all/any, in/notIn)        | Add at least `<limit>` item(s)                                        |
| `schema/min-properties`        | error    | pointer to object                               | Object has fewer properties than required (condition leaf missing an operator, empty endings)                                            | Add a required property / at least `<limit>` property                 |
| `schema/max-properties`        | error    | pointer to object                               | Condition leaf has more than one operator                                                                                                | Keep exactly one operator per leaf                                    |
| `schema/min-length`            | error    | pointer to string                               | String is empty/too short (localized text, option/column value, hidden value)                                                            | Use at least `<limit>` character(s)                                   |
| `schema/minimum`               | error    | pointer to number                               | Number below minimum (for example `rating.max < 2`)                                                                                      | Use a value >= `<limit>`                                              |
| `schema/exclusive-minimum`     | error    | pointer to number                               | `step` must be greater than 0                                                                                                            | Use a step greater than 0                                             |
| `schema/property-names`        | error    | pointer to object                               | Locale map key is not a valid language tag                                                                                               | Use a locale key such as `en` or `de`                                 |
| `schema/unique-items`          | error    | pointer to array                                | `hidden.values` contains a duplicate                                                                                                     | Remove the duplicate value                                            |
| `schema/one-of`                | error    | pointer to value                                | Value matches zero or multiple union alternatives (localized text, condition node, next rule)                                            | Match exactly one allowed shape; the CLI discriminates branches (R10) |
| `schema/any-of`                | error    | pointer to value                                | Value matches none of the allowed scalar types                                                                                           | Use a string, number or boolean as appropriate                        |
| `schema/if`                    | error    | pointer to object                               | Conditional branch failed (question type `then`)                                                                                         | Fix the field reported by the type sub-schema                         |
| `schema/false-schema`          | error    | pointer to property                             | Property is forbidden on this branch (for example `end` on `nextGoto`, `goto` on `nextEnd`)                                              | Remove `<property>`                                                   |

**R10 CLI branch selection.** Never print every `oneOf` branch for a malformed condition or `next` rule (the verifier saw 13 errors for one unknown operator). The CLI selects the matching sub-schema before validating: for a question, `definitions.question` `allOf` branch chosen by `type` -> `#/definitions/question<Type>`; for a condition, pick `conditionAll` if `all` is present, `conditionAny` if `any`, `conditionNot` if `not`, else `conditionLeaf`; for a `next` rule, pick `nextGoto` if `goto` is present else `nextEnd` if `end` is present (if both or neither, report both/neither required keys against the rule). Report only the selected sub-schema's errors plus the root discriminator error when needed; for an unknown leaf operator report `additionalProperties` at the leaf path with a hint listing valid operators: `eq, ne, in, notIn, gt, gte, lt, lte, contains, answered`.

### Definition validation codes (`validateDefinition`)

Run on parsed definitions after the schema passes; these are the codes phase 2 `validateDefinition` must report. Each has a single-defect fixture in `fixtures/invalid/logic/` with sidecar `{ code, path }` (warnings add `"severity": "warning"`).

- **Traversal and single-defect reporting:** ids are scanned in order (sections in file order, questions within sections, then hidden fields); duplicates report the later declaration. Conditions are validated once each: report `logic/too-deep` at the condition root and do not descend into that condition; otherwise resolve the target first (unknown-question/hidden/grid-row/other or forward-reference), then check operator/contains compatibility, then literal values. An incompatible operator skips `type/unknown-option` for that leaf. `logic/branch-on-optional-question` is emitted once per resolved leaf whose target question is not `required: true` (hidden fields exempt); unresolved targets do not emit it.
- **Reachability (`logic/unreachable-section`):** build the reachable set from section index 0. For each reachable section `i`: every `next` rule with `goto` reaches its target section; if section `i` has no unconditional rule (a rule without `if`), fallthrough reaches section `i + 1` when one exists. Repeat to a fixed point (forward-only makes this finite). Every section index not reached is unreachable. Structural reachability assumes any `visibleIf` can be true or false; it does not evaluate conditions.
- **Ending references:** the only ending references are `next[].end` values `"complete"` and `"screen-out"` (schema `enum`, `schema/enum`) and the fixed `endings` keys `complete`/`screen-out` (schema `additionalProperties`, `schema/additional-properties`). There are no named ending ids to resolve.

| Code                                | Severity | Path convention                                        | Meaning                                                                                                                             | Hint template                                                                  |
| ----------------------------------- | -------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `id/duplicate`                      | error    | pointer to later duplicate `id` field                  | An id is repeated across sections, questions or hidden fields (one namespace)                                                       | Rename one `<id>`; ids are unique across sections, questions and hidden fields |
| `id/reserved-name`                  | error    | pointer to offending id/value scalar                   | Id, option value, grid row value or column value is `__proto__`, `constructor` or `prototype`                                       | Rename `<value>`; it collides with JavaScript prototype properties             |
| `id/reserved-hidden`                | error    | pointer to offending `id` scalar                       | Section, question or hidden field id is `hidden`                                                                                    | Rename `<id>`; `hidden` prefixes hidden-field references                       |
| `id/duplicate-value`                | error    | pointer to later duplicate `value`                     | Duplicate option value, grid row value or grid column value in one question                                                         | Use each value once within its list                                            |
| `id/other-value-reserved`           | error    | pointer to option `value` field                        | Option value is `other` while the question has `other: true`                                                                        | Rename the option or disable `other`; `other` is the reserved Other sentinel   |
| `logic/unknown-question`            | error    | pointer to leaf `q` field                              | Condition references a question id that does not exist                                                                              | Use an existing question id (check spelling)                                   |
| `logic/unknown-hidden`              | error    | pointer to leaf `q` field                              | `hidden.<id>` references a hidden field not declared in top-level `hidden`                                                          | Declare the field in `hidden` or fix the id                                    |
| `logic/unknown-grid-row`            | error    | pointer to leaf `q` field                              | `<gridId>.<rowId>` base is not a grid or the row does not exist                                                                     | Use an existing grid row `<gridId>.<rowId>`                                    |
| `logic/unknown-other`               | error    | pointer to leaf `q` field                              | `<id>.other` references a question that is not `single`/`multi` with `other: true`                                                  | Set `other: true` on `<id>` or remove `.other`                                 |
| `logic/unknown-section`             | error    | pointer to `next` rule `goto` field                    | `goto` references a section id that does not exist                                                                                  | Use an existing section id                                                     |
| `logic/self-jump`                   | error    | pointer to `next` rule `goto` field                    | `next` rule targets its own section                                                                                                 | Point to a later section or use `end`                                          |
| `logic/backward-jump`               | error    | pointer to `next` rule `goto` field                    | `next` rule targets an earlier section                                                                                              | Only forward jumps are allowed; use `end` to finish                            |
| `logic/forward-reference`           | error    | pointer to leaf `q` field                              | Condition references itself or a question later in file order than its owner                                                        | Reference only earlier questions or hidden fields; reorder or split            |
| `logic/too-deep`                    | error    | pointer to condition root                              | Condition nesting depth exceeds 32 (leaf = 1, all/any/not add 1)                                                                    | Flatten the condition; maximum nesting is 32                                   |
| `logic/unreachable-section`         | error    | pointer to section object                              | No path from section 0 can reach this section                                                                                       | Add a reachable `goto` or remove the unconditional jump before it              |
| `logic/rule-never-fires`            | warning  | pointer to rule object in `next` array                 | `next` rule follows an unconditional rule in the same array, so it can never match                                                  | Move it before the unconditional rule or delete it                             |
| `logic/branch-on-optional-question` | warning  | pointer to leaf `q` field                              | Condition branches on a question not marked `required: true` (hidden fields exempt)                                                 | Mark `<id>` required or accept that unanswered is false                        |
| `type/operator-incompatible`        | error    | pointer to leaf operator property                      | Operator is not allowed for the referenced target type                                                                              | Use an operator allowed for `<type>`; see condition tables                     |
| `type/contains-incompatible`        | error    | pointer to leaf `contains` property                    | `contains` used on a target other than `multi`, `text` or `longtext`                                                                | Use `contains` only on multi or text/longtext; use equality for choices        |
| `type/unknown-option`               | error    | pointer to leaf operator literal (scalar or list item) | Literal is not a valid answer value for the referenced target (unknown option/column, agree not 1-5/`na`, wrong literal type, etc.) | Use a value from `<id>`'s options/scale or the right literal type              |
| `type/exclusive-not-multi`          | error    | pointer to option `exclusive` field                    | `exclusive: true` on an option of a non-`multi` question                                                                            | Use exclusive options only on multi questions                                  |
| `type/required-on-info`             | warning  | pointer to question `required` field                   | `required` on an `info` question is ignored                                                                                         | Remove `required`; info blocks have no answer                                  |
| `type/agent-on-info`                | warning  | pointer to question `agent` field                      | `agent` on an `info` question is ignored                                                                                            | Remove `agent`; info blocks have no answer                                     |
| `range/min-greater-than-max`        | error    | pointer to question `min` field                        | `number`/`slider` has `min > max`                                                                                                   | Set `min` less than or equal to `max`                                          |
| `range/length-min-greater-than-max` | error    | pointer to question `minLength` field                  | `text`/`longtext` has `minLength > maxLength`                                                                                       | Set `minLength` less than or equal to `maxLength`                              |

### Lint-only codes (`lint/*`, phase 5 CLI `lint`)

Not emitted by `validateDefinition`; they need source YAML node style or definition-wide heuristics. `path` is the JSON Pointer to the YAML node mapped as usual.

| Code                             | Severity | Path convention                     | Meaning                                                                                                                                                                                                                                                                         | Hint template                                                                     |
| -------------------------------- | -------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `lint/yaml-boolean-like`         | warning  | pointer to scalar node              | Unquoted YAML scalar that a YAML 1.1 parser reads as boolean (`yes`/`no`/`on`/`off`/`y`/`n`, case-insensitive) in a string position                                                                                                                                             | Quote `<value>` so YAML 1.2 and 1.1 parsers agree                                 |
| `lint/grid-too-wide`             | warning  | pointer to question `columns` array | Grid has more than 5 columns                                                                                                                                                                                                                                                    | Consider a different layout or split the grid; wide grids stack on narrow screens |
| `lint/locale-missing-en`         | warning  | pointer to localized text field     | Locale map has no `en` entry                                                                                                                                                                                                                                                    | Add an `en` entry; v1 UI is English                                               |
| `lint/long-choice-not-dropdown`  | warning  | pointer to question `options` array | `single`/`multi` choice question has more than 12 options and is not a dropdown                                                                                                                                                                                                 | Use `dropdown` or split the question                                              |
| `lint/estimated-completion-time` | warning  | `""`                                | Estimated completion time exceeds 900 seconds; estimate = 5s per `info`, 10s per `single`/`dropdown`/`boolean`/`date`/`number`/`nps`/`rating`/`slider`, 15s per `multi`/`agree`/`ranking`, 15s + 5s per grid row, 30s per `text`, 60s per `longtext`, summed over all questions | Consider splitting or shortening the survey                                       |

### Submission and server codes (`submission/*`)

`validateSubmission` emits the answer/hidden/meta codes; the server handler adds parsing/guard/hash codes. `path` is a JSON Pointer into the submission (`/answers/<id>`, `/hidden/<id>`, `/meta/...`), even when a missing key is reported.

| Code                              | Severity | Path convention                                                                                                     | Meaning                                                                                                                 | Hint template                                                 |
| --------------------------------- | -------- | ------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `submission/invalid-shape`        | error    | pointer to malformed part or `""`                                                                                   | Submission/meta/answers/hidden is not the expected object shape, missing top-level field, or unknown top-level/meta key | Send the fields defined by the submission shape               |
| `submission/schema-version`       | error    | `/schemaVersion`                                                                                                    | `schemaVersion` is not `1`                                                                                              | Send `schemaVersion: 1`                                       |
| `submission/survey-mismatch`      | error    | `/surveyId`                                                                                                         | `surveyId` does not equal the definition id                                                                             | Send the submission for this survey (`<id>`)                  |
| `submission/hash-mismatch`        | error    | `/definitionHash`                                                                                                   | Server handler: `definitionHash` is missing, malformed or differs from the served definition (HTTP 409)                 | Reload the survey; the definition changed                     |
| `submission/unknown-id`           | error    | `/answers/<key>`                                                                                                    | Answer key is not a known answerable question id or `<id>.other` (includes `info` ids)                                  | Remove the unknown key; use a question id from the definition |
| `submission/hidden-answer`        | error    | `/answers/<key>`                                                                                                    | Answer key is a defined question or `<id>.other` that is hidden on the recomputed path                                  | Do not send answers to questions the respondent could not see |
| `submission/wrong-shape`          | error    | pointer to value                                                                                                    | Value has the wrong JSON type/shape for its question or meta field                                                      | Send `<expectedShape>` for `<id>`                             |
| `submission/missing-required`     | error    | `/answers/<id>`                                                                                                     | Visible required question has no valid answered value                                                                   | Answer required question `<id>`                               |
| `submission/option-not-in-list`   | error    | pointer to offending value (`/answers/<id>`, `/answers/<id>/<i>`, `/answers/<id>/<row>`, `/answers/<id>/<row>/<i>`) | Value/option is not allowed (not in options/columns, `other` when disabled, `na` without `naOption`)                    | Use one of the question's options                             |
| `submission/exclusive-conflict`   | error    | `/answers/<id>`                                                                                                     | Multi answer selects an exclusive option together with another value                                                    | Select the exclusive option alone or clear it                 |
| `submission/other-not-selected`   | error    | `/answers/<id>.other`                                                                                               | Other text present without `"other"` in the base answer                                                                 | Remove `<id>.other` or select Other                           |
| `submission/missing-other`        | error    | `/answers/<id>.other`                                                                                               | `"other"` selected but Other text is missing/empty                                                                      | Provide non-empty `<id>.other` text                           |
| `submission/too-short`            | error    | `/answers/<id>`                                                                                                     | Text below `minLength`                                                                                                  | Use at least `<limit>` characters                             |
| `submission/too-long`             | error    | `/answers/<id>`                                                                                                     | Text/longtext/other exceeds effective maximum (`min(maxLength ?? 5000, 5000)`, other 5000 code points)                  | Shorten to at most `<limit>` characters                       |
| `submission/invalid-format`       | error    | `/answers/<id>`                                                                                                     | Text does not match its format (`email`)                                                                                | Enter a valid email address                                   |
| `submission/out-of-range`         | error    | `/answers/<id>`                                                                                                     | Number/scale outside bounds or domain (number/slider min/max, nps 0-10, rating 1..max, agree 1-5/na)                    | Use a value in `<min>..<max>` / allowed scale                 |
| `submission/step-mismatch`        | error    | `/answers/<id>`                                                                                                     | Number/slider is not on the step grid                                                                                   | Use a multiple of step `<step>` from `<base>`                 |
| `submission/invalid-date`         | error    | `/answers/<id>`                                                                                                     | Date is not a valid `YYYY-MM-DD` Gregorian date                                                                         | Use a real date in `YYYY-MM-DD` format                        |
| `submission/invalid-ranking`      | error    | `/answers/<id>`                                                                                                     | Ranking array is not a permutation of all option values                                                                 | Include every option exactly once in ranked order             |
| `submission/unknown-hidden`       | error    | `/hidden/<id>`                                                                                                      | Hidden key is not declared in the definition                                                                            | Send only declared hidden fields                              |
| `submission/unknown-hidden-value` | error    | `/hidden/<id>`                                                                                                      | Hidden value is not in the field's declared `values`                                                                    | Send one of the allowed values for `<id>`                     |
| `submission/invalid-metadata`     | error    | `/meta/outcome`, `/meta/prefilled`, `/meta/prefilled/<key>`, `/meta/startToken`                                     | Meta outcome/prefilled/startToken has an invalid shape or value                                                         | Fix the cited meta field                                      |
| `submission/client-too-large`     | error    | `/meta/client`                                                                                                      | Compact UTF-8 JSON of `meta.client` exceeds `maxClientBytes` (default 4096)                                             | Reduce `meta.client` or omit it                               |
| `submission/prefill-invalid`      | error    | `/prefill`                                                                                                          | Prefill fragment is not percent-encoded JSON object after `#prefill=`                                                   | Rebuild the link with `buildPrefillUrl`                       |
| `submission/invalid-json`         | error    | `""`                                                                                                                | Request body is not valid JSON                                                                                          | Send a JSON object body                                       |
| `submission/body-too-large`       | error    | `""`                                                                                                                | Request body exceeds the handler's `maxBodyBytes` (HTTP 413)                                                            | Send a smaller body                                           |
| `submission/honeypot`             | error    | `""`                                                                                                                | Honeypot field was filled                                                                                               | Leave the hidden anti-bot field empty                         |
| `submission/min-time`             | error    | `/meta/startToken`                                                                                                  | Start token is missing, forged, too recent or older than 24 hours                                                       | Reload the survey and submit again                            |
| `submission/turnstile-failed`     | error    | `""`                                                                                                                | Turnstile verification failed                                                                                           | Complete the human check                                      |
| `submission/rate-limited`         | error    | `""`                                                                                                                | Platform rate limiter rejected the request (HTTP 429)                                                                   | Retry later                                                   |

## Generated types and CLI notes

- `NextRule` is `NextGoto | NextEnd` with `end?: never` / `goto?: never`. Narrow with `rule.goto !== undefined` (or `typeof rule.goto === 'string'`) and `rule.end !== undefined`; `'goto' in rule` does not narrow in TypeScript (TS2322).
- Generated `ConditionLeaf` has all operators optional and `Endings` accepts `{}` even though the schema requires a non-empty endings object; runtime must read operator keys explicitly and schema validation enforces the structural bounds. `QuestionRanking.options` is typed `Option[]`; `Options` is the same alias for other choice types.
- `fixtures/schema.test.ts` checks valid fixtures, `fixtures/schema-only/`, the sample survey and `fixtures/invalid/logic/` against `schema/v1.json`, and checks each structural-invalid sidecar pins a specific Ajv path/keyword/params (non-empty `params`, no unknown keys). `fixtures/logic.test.ts` checks that every semantic fixture has a sidecar whose `code`/`severity` matches this catalogue and that every `id/*`, `logic/*`, `type/*`, `range/*` code has exactly one fixture. `fixtures/coverage.test.ts` asserts the named LP §3 features over valid fixtures and the sample survey.

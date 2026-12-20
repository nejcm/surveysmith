# Configuration

A definition requires `schemaVersion: 1`, a survey `id`, a `title` and a nonempty `sections` list. Each section has an `id` and a nonempty `questions` list. Section, question and hidden field IDs must be unique and match `^[a-z][a-z0-9_]*$`. Survey IDs also allow hyphens. Use strings or locale maps with an English entry for text. The interface is in English.

## Example

[Try this example live](index.md#try-a-branch).

[View source](survey.json)

## Question types

Give each question an `id`, `type` and `title`. Answers use question IDs as keys. Set `required: true` to block an empty answer.

- **single, dropdown** — choose one string from `options`, each with a stable `value` and a displayed `label`.
- **multi** — an array of selected values. Mark a mutually exclusive option with `exclusive: true`. Both single and multi support `other: true`, with extra text at `<id>.other`.
- **grid** — define `rows`, `columns` and `mode` (single or multi). Answers map row IDs to one value or a list.
- **agree** — 1–5 with an optional `naOption` for "na". **nps** uses 0–10 and **rating** uses 1 through `max` (default 5).
- **text, longtext** — strings with optional `minLength` and `maxLength`.
- **number, slider** — numeric values with `min`, `max` and `step`. Slider requires both bounds, defaults to step 1 and starts unanswered.
- **boolean** — true or false. False counts as an answer.
- **date** — a calendar date in YYYY-MM-DD format.
- **ranking** — all option values in order after the first move.
- **info** — display only, no answer.

## Pages and branches

Set `pagination` to `single-page` (default), `section` or `question`. A section can override with `section` or `question`. Use `visibleIf` on sections or questions. Combine conditions with `all`, `any` or `not`. Reference earlier questions or declared `hidden.<id>` fields. Use `eq`, `ne`, `in`, `notIn`, `gt`, `gte`, `lt`, `lte`, `contains` or `answered` as allowed by the target type. `createSurvey` drops undeclared, empty and disallowed hidden values when a field declares `values`; omitting `values` accepts any non-empty string.

A section's `next` list uses the first matching `if`. Use `goto` for a later section or `end` for `complete` or `screen-out`. An omitted condition always matches. Otherwise the survey continues in order. Answers hidden by a change stay in memory and are omitted on submit. Optional `endings` sets the `complete` and `screen-out` screens; a missing one shows a default heading.

See the [schema](schema.md) for exact constraints and [authoring](authoring.md) for validation.

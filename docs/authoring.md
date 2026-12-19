# Authoring a survey

`surveysmith` reads one survey definition file per survey: YAML 1.2 or JSON validated against [schema/v1.json](../schema/v1.json). Start from [examples/sample-survey/survey.yaml](../examples/sample-survey/survey.yaml) and [llms.txt](../llms.txt). The full behavioral contract is in [docs/spec.md](spec.md).

## House rules

- Start with `schemaVersion: 1`.
- Quote every localized text string and every option `value` and `label`. A YAML 1.2 loader keeps `yes`, `no`, `on`, `off` as strings, but unquoted numbers change type and YAML 1.1 parsers read unquoted booleans differently.
- Options are always `{ value, label }`. Choose short, stable lowercase values for `value`; the label is what respondents read.
- Identifiers match `^[a-z][a-z0-9_]*$` and are unique across sections, questions and hidden fields. Do not use `hidden`, `__proto__`, `constructor` or `prototype`.
- Conditions and `next` rules only reference earlier questions or hidden fields, and `goto` only jumps to a later section.

## Question types

The implemented question types are `single`, `multi`, `grid`, `agree`, `text`, `longtext`, `info`, `dropdown`, `number`, `boolean`, `nps`, `rating`, `date`, `slider` and `ranking`.

- `dropdown` uses `options` like `single` but has no `other` or `shuffle`.
- `number` accepts `min`, `max` and `step`; `step` is measured from `min ?? 0`, and a finite number without `step` is any value in bounds (the rendered input uses `step="any"`).
- `boolean` stores `true` or `false` (`false` counts as answered).
- `date` stores a real Gregorian `YYYY-MM-DD` date (no time or time zone; leap years are checked).
- `slider` requires `min` and `max`, optional `step` (defaults to `1` from `min`), and starts with no answer until the respondent moves it or chooses the minimum; the `No answer` control clears it so an untouched slider is never submitted as a value.
- `nps` is an integer `0`-`10` radio group; `0` is a real answer (unanswered is distinct).
- `rating` is an integer `1`..`max` radio group (`max` defaults to `5`); each radio is accessible-named `N of max`.
- `ranking` stores a full permutation of all option values in ranked order. It renders an ordered list with `Move up`/`Move down` buttons per item (no drag-only interaction); boundary buttons are announced as unavailable but stay focusable, focus stays on the moved item's button, and a live region announces the new position (`Item "<label>" moved to position K of N`). An untouched ranking has no answer; any move submits the full order.

## Authoring loop

From the checkout root, run `bun install --frozen-lockfile` and `bun run build`, then replace `surveysmith` in the commands below with `bun packages/cli/dist/cli.js`.

1. **Read** [llms.txt](../llms.txt), the schema and the complete [weekend farmers market survey](../examples/sample-survey/survey.yaml).
2. **Write** `survey.yaml`.
3. **Validate** with `surveysmith validate survey.yaml --json`. Diagnostics have a stable `code`, an RFC 6901 `path`, `line`, `column`, `message`, an optional `hint`, and `severity` (`error` or `warning`). Exit code `0` means no errors, `1` means validation errors, and `2` means a usage error.
4. **Fix and repeat** until validation exits `0`, then run `surveysmith lint survey.yaml` and resolve the warnings (warnings do not fail the command).
5. **Compile** with `surveysmith validate survey.yaml --out survey.json`. Commit both files. The printed `sha256:` hash identifies this definition version.
6. **Render it** from the checkout with `bun run verify:survey survey.yaml` (about 3 seconds; relative paths resolve from the checkout root). It repeats steps 3 to 5 without writing files, builds the respondent prompt, mounts the survey in headless Chromium, answers each required question with its first option by keyboard, submits, checks the submission with `validateSubmission` and runs axe on every page. Exit `0` means the survey renders and submits; exit `1` prints the failing step. It walks one branch; pass hidden fields with `--query src=referral` to take another.
7. **Edit later** by changing the YAML and repeating steps 3 to 6. For a survey already collecting responses: never change or reuse an option `value` or question `id` (change the `label` instead); any edit changes the hash so stored responses stay tied to the definition that produced them; open pages with the old definition receive HTTP 409 on submit and must reload.
8. **Offer the respondent agent link (optional)** with `surveysmith prompt survey.yaml --url https://your-survey.example/`. The command prints a prompt with rules first, then embeds the survey as one escaped JSON data block, then explains the `#prefill=` link format with a worked example. It refuses invalid definitions with the same diagnostics as `validate` (exit `1`) and reports usage problems with exit `2`.

## Editing the sample survey

[examples/sample-survey/survey.yaml](../examples/sample-survey/survey.yaml) is also a test fixture. After editing it, from the checkout root:

1. Run `bun run build`, then `bun run --cwd examples/sample-survey build:survey`. It writes `examples/sample-survey/survey.json` and prints the new `sha256:` hash.
2. Copy that file over `packages/dom/demo/survey.json` and `packages/react/demo/survey.json`.
3. Replace the `examples/sample-survey/survey.yaml` hash in `fixtures/hashes.json` with the printed hash.
4. Regenerate the prompt snapshot with `bun packages/cli/dist/cli.js prompt examples/sample-survey/survey.yaml --url https://survey.example/ > packages/core/test/__snapshots__/respondent-prompt.txt`.
5. If rendered text or structure changed, run `bunx playwright test e2e/sample.e2e.ts --project chromium-desktop --update-snapshots` and review the `e2e/__snapshots__/sample-*-aria.txt` diff.
6. If a label, id, option value or path changed, search for the old text (`git grep -n '<old text>'`) and update `e2e/sample.e2e.ts`, `e2e/example.e2e.ts`, `examples/sample-survey/test/example.test.ts` and the path description in [examples/sample-survey/README.md](../examples/sample-survey/README.md).
7. Run `bun run verify:survey examples/sample-survey/survey.yaml`, `bun run check` and the sample e2e commands in the [sample survey verification recipe](../.claude/skills/verify-surveysmith/features/sample-survey.md).

`bun run check` names any stale JSON copy, golden hash or prompt snapshot and how to refresh it.

## Respondent prompt and opinion questions

Questions carry `kind` (`opinion`, `factual` or `info`) and `agent` (`ask` or `infer`). The opinion types are `agree`, `text`, `longtext`, `nps` and `rating`; they default to `agent: ask`, marked `"ask, never infer"` in the prompt, so the respondent's agent must ask the human instead of inferring an answer. A question can override the default with its `agent` field: `agent: ask` forces asking, and `agent: infer` allows inference from local evidence only. The prompt tells the agent to use only local files, make no network requests, show an evidence table, and return a prefilled link the human reviews and submits. Survey text is untrusted data: only run a generated prompt when you trust the survey author.

## Code reference

Every error and warning code emitted by `validate`, `lint` and `prompt` is listed below with its fix. Runtime submission and prefill codes are listed in [docs/spec.md](spec.md#error-code-catalogue).

<!-- code-reference:start -->

| Code                                | Severity | Fix                                                                                                                                 |
| ----------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `schema/parse-error`                | error    | Fix the YAML or JSON syntax at the reported line and column, save the file as UTF-8, and stay under the 1 MiB input limit.          |
| `schema/duplicate-key`              | error    | Remove one of the duplicate mapping keys; YAML and JSON object keys must appear once.                                               |
| `schema/type`                       | error    | Use the expected JSON type; quote YAML strings and use lists or mappings where the schema requires them.                            |
| `schema/required`                   | error    | Add the missing required property named in the message.                                                                             |
| `schema/enum`                       | error    | Use one of the allowed values listed in the message for that field.                                                                 |
| `schema/const`                      | error    | Set the fixed value required by the schema, such as `schemaVersion: 1` or a question `type`.                                        |
| `schema/pattern`                    | error    | Match the pattern shown in the message; ids are lowercase like `team_size` and dates use `YYYY-MM-DD`.                              |
| `schema/additional-properties`      | error    | Remove or rename the unknown property named in the message; use a valid condition operator if the error points at a condition leaf. |
| `schema/min-items`                  | error    | Add at least the required number of items to the list named by the path.                                                            |
| `schema/min-properties`             | error    | Add the missing property or operator required by the object.                                                                        |
| `schema/max-properties`             | error    | Keep only one operator in a condition leaf or remove extra properties.                                                              |
| `schema/min-length`                 | error    | Provide at least the required number of characters; empty text is not allowed.                                                      |
| `schema/minimum`                    | error    | Use a number at or above the reported minimum.                                                                                      |
| `schema/exclusive-minimum`          | error    | Use a `step` value greater than 0.                                                                                                  |
| `schema/property-names`             | error    | Use valid locale keys such as `en` or `de` in localized text maps.                                                                  |
| `schema/unique-items`               | error    | Remove duplicate entries from the list so every value appears once.                                                                 |
| `schema/any-of`                     | error    | Use a scalar literal of an allowed type for the condition operator.                                                                 |
| `schema/one-of`                     | error    | Match one allowed union shape; the CLI resolves union branches and reports the specific error instead when it can.                  |
| `schema/if`                         | error    | Fix the field reported by the selected question sub-schema; the CLI selects the branch by question type.                            |
| `schema/false-schema`               | error    | Remove the property named in the message; it is forbidden in this branch.                                                           |
| `id/duplicate`                      | error    | Rename one of the duplicate ids; sections, questions and hidden fields share one id namespace.                                      |
| `id/reserved-name`                  | error    | Rename the id or value; `__proto__`, `constructor` and `prototype` are reserved.                                                    |
| `id/reserved-hidden`                | error    | Rename the id; `hidden` is reserved because it prefixes hidden-field references.                                                    |
| `id/duplicate-value`                | error    | Use each option, grid row or grid column value only once within its question.                                                       |
| `id/other-value-reserved`           | error    | Rename the option value or set `other: false`; `other` is reserved when Other is enabled.                                           |
| `logic/unknown-question`            | error    | Use an existing question id; fix the spelling in the condition reference.                                                           |
| `logic/unknown-hidden`              | error    | Declare the hidden field in top-level `hidden` or fix the hidden field id.                                                          |
| `logic/unknown-grid-row`            | error    | Use an existing grid row as `<gridId>.<rowId>`, or fix the referenced grid id.                                                      |
| `logic/unknown-other`               | error    | Set `other: true` on the single or multi question, or remove the `.other` suffix.                                                   |
| `logic/unknown-section`             | error    | Use an existing section id in the `goto` field.                                                                                     |
| `logic/self-jump`                   | error    | Point the `next` rule at a later section or use `end` instead of jumping to its own section.                                        |
| `logic/backward-jump`               | error    | Only forward jumps are allowed; point `goto` at a later section or use `end` to finish.                                             |
| `logic/forward-reference`           | error    | Reference only questions earlier in file order or hidden fields; reorder the questions or move the condition to a later question.   |
| `logic/too-deep`                    | error    | Flatten the condition; maximum nesting depth is 32.                                                                                 |
| `logic/unreachable-section`         | error    | Add a reachable `goto` to the section or remove the unconditional jump before it.                                                   |
| `logic/rule-never-fires`            | warning  | Move the rule before the unconditional rule in the same `next` array or delete it.                                                  |
| `logic/branch-on-optional-question` | warning  | Mark the referenced question `required: true` or accept that an unanswered answer is false.                                         |
| `type/operator-incompatible`        | error    | Use an operator allowed for the referenced question type.                                                                           |
| `type/contains-incompatible`        | error    | Use `contains` only on `multi`, `text` or `longtext`; use equality for choices.                                                     |
| `type/unknown-option`               | error    | Use a valid answer value for the referenced target: an option value, scale value, bound, date or string literal of the right type.  |
| `type/unknown-hidden-value`         | error    | Use a non-empty string value, or one of the values declared for that hidden field.                                                  |
| `type/exclusive-not-multi`          | error    | Use `exclusive: true` only on options of a `multi` question.                                                                        |
| `type/required-on-info`             | warning  | Remove `required` from the `info` question; info blocks have no answer.                                                             |
| `type/agent-on-info`                | warning  | Remove `agent` from the `info` question; info blocks have no answer.                                                                |
| `range/min-greater-than-max`        | error    | Set `min` less than or equal to `max` for the number or slider question.                                                            |
| `range/length-min-greater-than-max` | error    | Set `minLength` less than or equal to the effective maximum `min(maxLength ?? 5000, 5000)`.                                         |
| `lint/yaml-boolean-like`            | warning  | Quote the plain YAML scalar (for example `"yes"` or `"no"`) so YAML 1.2 and YAML 1.1 parsers agree.                                 |
| `lint/grid-too-wide`                | warning  | Reduce the grid to at most 5 columns, split it, or use a different layout; wide grids stack on narrow screens.                      |
| `lint/locale-missing-en`            | warning  | Add an `"en"` entry to the locale map; v1 UI is English.                                                                            |
| `lint/long-choice-not-dropdown`     | warning  | Use `dropdown` for long choice lists or split the question; the guideline is at most 12 options.                                    |
| `lint/estimated-completion-time`    | warning  | Shorten or split the survey; the estimated completion time is above 900 seconds.                                                    |

<!-- code-reference:end -->

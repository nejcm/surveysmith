# CLI

`@nejcm/surveysmith-cli` provides the `surveysmith` command with `validate`, `lint`, `export` and `prompt`. The package is an ESM executable for Node 22+ and Bun, and declares `@nejcm/surveysmith-core`, `ajv` and `yaml` as runtime dependencies.

## Usage

From the checkout root, run `bun install --frozen-lockfile` and `bun run build`, then replace `surveysmith` in the commands below with `bun packages/cli/dist/cli.js`.

```sh
surveysmith validate <file> [--json] [--out <file>]
surveysmith lint <file> [--json]
surveysmith export <definition> <responses.jsonl> [--out <file.csv>] [--exclude <ids>] [--no-meta]
surveysmith export --def <definition> --in <responses.jsonl> [--out <file.csv>] [--exclude <ids>] [--no-meta]
surveysmith prompt <file> --url <survey-url>
surveysmith --help
surveysmith --version
```

`validate` loads a survey YAML or JSON file, checks its structure against `schema/v1.json`, then runs `validateDefinition` from `@nejcm/surveysmith-core/validate`. It runs structural checks only after loading succeeds, and semantic checks only when no structural error was found.

Exit codes:

| Code | Meaning                                                                                                                                                                                  |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Valid definition or lint warnings only; `validate --out` and `export` succeeded (export hash/surveyId/unknown-id warnings on stderr do not fail)                                         |
| 1    | Validation errors (loader, schema structural, or semantic); lint input errors; export definition errors or malformed response records; prompt definition errors or prompt build failures |
| 2    | Usage error: no command, unknown command, missing/unreadable input file, unknown flag, wrong arguments, missing/invalid `--url`, unknown `--exclude` id, or `--out` write/input conflict |

Warnings never fail validation; `--json` reports them in `issues` with `"severity": "warning"` and `"ok": true`.

## Text output

Each issue prints on one line, followed by an indented hint line when a hint is present:

```text
survey.yaml:41:15 error logic/unknown-question Condition references "team_sise", which is not a question id.
  hint: Use an existing question id (check spelling)
```

Warnings use the same format with `warning` in place of `error`. Text output (including filenames and usage errors on stderr) escapes C0/C1 control characters and ESC as visible `\n`, `\r`, `\t`, `\xNN` or `\uNNNN` sequences; `--json` uses JSON string escaping. A clean file with no issues prints nothing unless `--out` is used.

## JSON output

`--json` prints one JSON object on stdout with this stable shape:

```json
{
  "file": "survey.yaml",
  "ok": false,
  "issues": [
    {
      "code": "logic/unknown-question",
      "severity": "error",
      "path": "/sections/0/questions/1/visibleIf/q",
      "line": 41,
      "column": 15,
      "message": "Condition references \"team_sise\", which is not a question id.",
      "hint": "Use an existing question id (check spelling)"
    }
  ]
}
```

- `file` is the input path as given on the command line.
- `ok` is `true` when there are no issues with `"severity": "error"`.
- `issues` is ordered by line, column, path, code and message. Each issue has `code`, `severity` (`error` or `warning`), RFC 6901 `path` into the parsed document, 1-based `line` and `column`, `message`, and optional `hint`.
- When `--out` succeeds, the object also has `hash`, the printed `sha256:` definition hash.

Input files, JSON paths, and the loader are shared with the other commands; golden files live under `fixtures/cli/` (`schema/`, `logic/`, `lint/`, and `export/`).

## `lint`

`surveysmith lint <file> [--json]` runs validation first. If the definition has any error, `lint` prints only the validation diagnostics (the same text or `--json` output as `validate`) and exits 1. If validation passes, `lint` adds the warning-only rules below, merges any validation warnings (`logic/*`, `type/*`) with them, sorts all issues in the same order, and exits 0 when there are only warnings. The text format, control-character escaping, `--json` shape (`{ file, ok, issues }`), and usage errors (exit 2) are shared with `validate`. A clean file prints nothing in text mode; `--json` still prints the object with `"issues": []`.

| Code                             | Severity | Path convention            | Trigger                                                                                                                                                           | Hint template                                                                       |
| -------------------------------- | -------- | -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `lint/yaml-boolean-like`         | warning  | pointer to scalar node     | Unquoted plain YAML scalar in a string position equal (case-insensitive) to `yes`, `no`, `on`, `off`, `y` or `n`, which a YAML 1.1 parser would read as a boolean | `Quote "<value>" so YAML 1.2 and 1.1 parsers agree`                                 |
| `lint/grid-too-wide`             | warning  | pointer to `columns` array | Grid has more than 5 columns                                                                                                                                      | `Consider a different layout or split the grid; wide grids stack on narrow screens` |
| `lint/locale-missing-en`         | warning  | pointer to localized field | Localized text is a locale map without an own `en` key                                                                                                            | `Add an "en" entry; v1 UI is English`                                               |
| `lint/long-choice-not-dropdown`  | warning  | pointer to `options` array | `single` or `multi` question has more than 12 options                                                                                                             | `Use "dropdown" or split the question`                                              |
| `lint/estimated-completion-time` | warning  | `""`                       | Estimated completion time is greater than 900 seconds                                                                                                             | `Consider splitting or shortening the survey`                                       |

`lint/yaml-boolean-like` reads the parsed YAML nodes: double-quoted, single-quoted, explicitly tagged (`!!str yes`) and block scalars are ignored, as are JSON strings. Only plain scalars (`yes` written without quotes) are reported, including unquoted mapping keys such as the Norwegian locale key `no:` in a locale map; quoted keys (`'no':`) are ignored. The diagnostic line and column point at the key when the scalar is a key. The loader keeps YAML 1.2 semantics, so these values remain strings in `validate` and at runtime; the warning protects downstream tools that read the same YAML with a YAML 1.1 parser.

Estimated completion time is a fixed heuristic summed over every question in the definition, including `info` blocks and questions behind conditions:

- 5 seconds per `info`.
- 10 seconds per `single`, `dropdown`, `boolean`, `date`, `number`, `nps`, `rating` or `slider`.
- 15 seconds per `multi`, `agree` or `ranking`.
- 15 seconds plus 5 seconds per grid row for `grid` (`15 + 5 * rows.length`).
- 30 seconds per `text`.
- 60 seconds per `longtext`.

The rule emits one warning with `path: ""` when the sum exceeds 900 seconds (exactly 900 does not warn). The message includes the question count and the seconds estimate. `--max-warnings` and `--strict` are not implemented; lint warnings still exit 0 and can be checked with `--json`.

## `prompt`

`surveysmith prompt <file> --url <survey-url>` loads and validates the definition with the same loader and validators as `validate` (input errors and validation errors print the usual diagnostics to stderr and exit `1`; options and a non-absolute or non-http(s) URL are usage errors with exit `2`), then prints the result of `buildRespondentPrompt(definition, { url })` to stdout and exits `0`. Warnings do not block the prompt. The output is deterministic: fixed rules first, then one escaped JSON data block containing the survey (sections, question ids, types, option values, constraints, opinion/factual marks, `agent` ask/infer instructions, required/optional flags and plain-language `visibleIf`), then the evidence-table steps and the `#prefill=` link format with a worked example generated by `buildPrefillUrl`. The `--url` value must be an absolute `http://` or `https://` URL of at most 2048 characters; credentials (`user:pass@`), whitespace, controls, bidi overrides, `<`, `>`, double quotes, backticks and backslashes are rejected before and after WHATWG URL normalization (usage error, exit `2`). The URL is normalized with WHATWG URL serialization with any `#fragment` removed, and the normalized URL is used as the base URL of the worked example and in the data block.

## Loader behavior

The loader uses the `yaml` package for both YAML and JSON (YAML 1.2 is a JSON superset) with the YAML 1.2 core schema (`schema: 'core'`, version `1.2`). `yes`, `no`, `on`, `off` remain strings; numeric scalars remain numbers; boolean strings are not coerced.

- **Duplicate keys are rejected.** `yaml` reports `DUPLICATE_KEY`; the CLI emits `schema/duplicate-key` at the mapping's JSON pointer with the duplicate key's line and column. This applies to YAML and JSON object syntax through the same parser.
- **Input size cap: 1 MiB (`1048576` bytes).** Files larger than the cap are rejected without parsing, with `schema/parse-error` and exit 1. Input is decoded with fatal UTF-8; invalid bytes also give `schema/parse-error` exit 1.
- **Source positions:** the loader parses a `yaml` `Document` with a `LineCounter` and keeps a pointer-to-range map for every node, including duplicate-key mapping paths. Every issue's JSON pointer is mapped back to its line and column; missing pointers fall back to the nearest ancestor node.
- **Anchors and aliases:** allowed for ordinary reuse, but `toJS` runs with `maxAliasCount: 100` (the `yaml` default). An alias expansion bomb that exceeds the cap is rejected as `schema/parse-error` (exit 1) instead of expanding. Dangling/unknown aliases (`*missing`) are parse errors; self-referential aliases resolve to cyclic values and are rejected by validation (`logic/too-deep` for cyclic conditions).
- **Merge keys (`<<`) are disabled.** The parser runs with `merge: false`, matching YAML 1.2 core. A `<<` key is treated as an ordinary property, so the schema rejects it as an unknown property (or `schema/parse-error` for an invalid value) rather than silently merging mappings. Authors should repeat fields or use explicit aliases instead of YAML 1.1 merge keys.
- **Empty files and multiple documents** are `schema/parse-error`. Parser errors are single-line messages at the parser-reported line and column with the hint `Fix syntax at line/column shown`.

## Structural validation and R10 branch selection

The CLI uses the stock `ajv` draft-07 validator against `schema/v1.json` (part of the CLI build output at `dist/schema/v1.json`) with `allErrors: true`, and maps Ajv keywords to `schema/*` codes (for example `additionalProperties` to `schema/additional-properties`, `minItems` to `schema/min-items`, `exclusiveMinimum` to `schema/exclusive-minimum`, `false schema` to `schema/false-schema`).

To avoid unreadable union errors (risk R10), the CLI validates the schema discriminators instead of printing every `oneOf`/`if` branch:

- **Questions:** the base discriminator checks `type` is present and one of the 15 built-in types. If it is valid, only that type's `question<Type>` sub-schema is validated; an unknown/missing type reports only the discriminator error (`schema/enum` or `schema/required`).
- **Conditions:** an object with `all` is validated as `conditionAll`, else `any` as `conditionAny`, else `not` as `conditionNot`, else it is validated as `conditionLeaf`. For an unknown leaf operator, report `schema/additional-properties` on the leaf object, with a hint listing the valid operators: `eq, ne, in, notIn, gt, gte, lt, lte, contains, answered`.
- **Next rules:** a rule with `goto` is validated as `nextGoto`, else with `end` as `nextEnd`, else as `nextGoto` (missing `goto`). A rule with both keys is validated as `nextGoto` and reports the forbidden `end` via `schema/false-schema`; a rule with neither reports the missing `goto` via `schema/required`.
- **Localized text:** non-plain-object values (strings, numbers, booleans, null, arrays) are validated against the string branch only, so a non-string reports `schema/type` at the value with the hint `Use a string; quote YAML strings`, and `""` reports `schema/min-length`. Plain objects are validated against the object branch (locale key pattern and string values).
- **`anyOf` scalar literals and `propertyNames`:** a failed `anyOf` reports only `schema/any-of` at the value; a bad locale key reports only `schema/property-names` at the object. `schema/one-of` and `schema/if` remain Ajv-level codes in the spec catalogue and are not emitted by the CLI.

Conditions are walked recursively with a depth cap of 32 (leaf depth 1; each `all`/`any`/`not` adds 1) so hostile deeply nested documents cannot overflow the stack. The core `validateDefinition` check still reports `logic/too-deep` at the condition root for depth over 32, matching the spec.

## `--out`

`surveysmith validate survey.yaml --out survey.json` is only written when validation has no errors. Root `$schema` is stripped from the normalized output to match hashing rules (nested `$schema` keys are preserved, as in canonical serialization). The output is normalized JSON: every object's keys are recursively sorted by UTF-16 code unit order (the same order as canonical JSON), formatted with 2-space indentation and a trailing newline. The printed `sha256:` hash is computed before writing with core `hashDefinition`, so it equals the hash of the written JSON after re-parsing. The output path must not be the input file (same resolved path or an existing symlink/hardlink with the same device and inode); that is refused as a usage error with exit 2. Writes are atomic: the content is written to a unique sibling temp file and renamed into place, with temp cleanup on failure. In text mode the hash is printed on stdout; with `--json` it is the top-level `hash` field and no separate line is printed.

## `export`

`surveysmith export <definition> <responses.jsonl> [--out <file.csv>] [--exclude <ids>] [--no-meta]` converts a JSON Lines response dataset to CSV. The two input paths can be given either positionally or with `--def <definition>` and `--in <responses.jsonl>` (`--def=<file>` / `--in=<file>` also work); the forms may be mixed, and specifying a definition or responses file twice is a usage error (exit 2). It first loads and validates `<definition>` with the same loader and validators as `validate`. A missing, unreadable or non-file definition path is a usage error (exit 2); an oversized, invalid UTF-8, schema-invalid or semantically invalid definition prints diagnostics to stderr and exits 1 (stdout stays empty and no output file is written). The canonical contract for columns and cells is the CSV export section of [spec.md](spec.md).

### Input

- Input is UTF-8 JSON Lines: one response record per line in input order. A record is a submission object (`schemaVersion`, `surveyId`, `definitionHash`, `answers`, `hidden`, `meta`) plus optional server-added fields `id` (response id), `submittedAt` (ISO timestamp) and `durationSeconds` (number). Missing optional fields become empty cells; missing `hidden` is treated as `{}`; missing answers become empty cells. Screen-out and incomplete responses are exported like any other record, with `outcome` taken from `meta.outcome`.
- Lines are streamed in chunks and never loaded as a whole file. Each line is capped at 1 MiB (`1048576` bytes); a longer line is a malformed-record error. `\n` and `\r\n` line endings are accepted, the final line may omit a newline, and an empty input file produces a header-only CSV. A blank line is not valid JSON and errors as a malformed record.
- A fatal line never leaves a partial result: with `--out`, the prior file stays unchanged and the temp file is removed; without `--out`, stdout stays empty.

### CSV format

- Encoding is UTF-8 without BOM; line endings are LF (`\n`). The CSV always has a header row. Fields containing a comma, double quote, CR or LF are wrapped in `"` with internal `"` doubled (RFC 4180). Header cells use the same quoting, so option or grid column values containing commas, quotes or newlines produce quoted multi-line headers.
- Empty unanswered values are empty cells; booleans are `true`/`false`; numbers use `String(n)`; arrays and objects use compact `JSON.stringify` with no spaces. Rows follow input order.

Column order:

1. **Meta columns** (all eight omitted by `--no-meta`), in order: `response_id` (`id`), `submitted_at` (`submittedAt`), `duration_seconds` (`durationSeconds`), `survey_id` (`surveyId`), `definition_hash` (`definitionHash`), `outcome` (`meta.outcome`), `prefilled` (compact JSON of `meta.prefilled ?? {}`), `client` (compact JSON of `meta.client ?? {}`). When `--exclude` drops a question or hidden id, matching keys in `meta.prefilled` and `meta.client` are scrubbed as described under `--exclude` below.
2. **Answer columns** in definition order (sections, then questions), skipping `info` and excluded questions:

| Question type                           | Column(s)                                                                                                 | Cell                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `single`                                | `<id>`; plus `<id>.other` immediately after if `other: true`                                              | option value string (`"other"` when Other is chosen); other text trimmed in `<id>.other` |
| `dropdown`                              | `<id>`                                                                                                    | option value string                                                                      |
| `multi`                                 | `<id>.<optionValue>` per option in definition order; plus `<id>.other` after the options if `other: true` | `1` if selected, `0` otherwise; other text trimmed in `<id>.other`                       |
| `grid` single                           | `<id>.<rowValue>` per row in definition order                                                             | selected column value or empty                                                           |
| `grid` multi                            | `<id>.<rowValue>` per row in definition order                                                             | compact JSON array of selected column values in definition column order, or empty        |
| `agree`                                 | `<id>`                                                                                                    | `1`-`5` or `na`                                                                          |
| `text`, `longtext`                      | `<id>`                                                                                                    | raw string                                                                               |
| `number`, `nps`, `rating`, `slider`     | `<id>`                                                                                                    | number string                                                                            |
| `boolean`                               | `<id>`                                                                                                    | `true` / `false` / empty                                                                 |
| `date`                                  | `<id>`                                                                                                    | date string                                                                              |
| `ranking`                               | `<id>`                                                                                                    | compact JSON array in ranked order, or empty                                             |
| `info`                                  | none                                                                                                      | none                                                                                     |
| any `single`/`multi` with `other: true` | `<id>.other`                                                                                              | trimmed other text or empty                                                              |

3. **Hidden columns** in declaration order: `hidden.<id>` for each top-level hidden field, cell value or empty.

### Formula-injection defense

Before RFC 4180 quoting, a non-empty cell whose first character is `=`, `+`, `-`, `@`, a tab (`\t`) or a carriage return (`\r`) is prefixed with a single quote (`'`). This is a deliberate CSV-injection defense for spreadsheet apps; the prefix is part of the exported value and is not stripped on re-import. It applies to every cell including headers and numeric cells, so a negative number answer `-3` is exported as `'-3` (and `=1+1` as `'=1+1`).

### Warnings and malformed records

`export` computes `hashDefinition(definition)` and checks each record. The following warnings print on stderr with the 1-based input line number, escaped like other CLI text output, while the record is still exported and the exit code stays 0:

Warnings are capped at 100 lines in memory and on stderr; when more warnings occur, the output ends with `... N more warnings` after the first 100 warning lines.

- `definitionHash` differs from the definition hash (the `definition_hash` cell preserves the record's own hash).
- `surveyId` is absent or differs from the definition `id`.
- An answer key is not a known answerable question id or `<id>.other` for a question with `other: true` (including `info` ids), or a hidden key is not declared. The CSV columns come only from the definition.

A malformed record is an error: print `line N: <reason>` on stderr, abort without creating or replacing the output file, and exit 1. Reasons include `invalid JSON`, `expected a JSON object`, `missing object "answers"`, `missing object "meta"`, `missing string "definitionHash"`, `"hidden" must be an object`, `invalid UTF-8`, `line exceeds 1048576 bytes`, `record nested too deeply`, and `record could not be serialized`. Every per-line parsing or serialization failure is reported with its line number and exit 1, including hostile deeply nested JSON values within the line cap.

### `--exclude`, `--no-meta` and privacy

`--exclude` accepts a comma-separated list and may be repeated. Each entry is a question id (dropping every column derived from it: `<id>`, `<id>.<option>`, `<id>.<row>`, `<id>.other`), a hidden field id (dropping `hidden.<id>`), or a meta column: `response_id`/`id`, `submitted_at`/`submittedAt`, `duration_seconds`/`durationSeconds`, `survey_id`/`surveyId`, `definition_hash`/`definitionHash`, `outcome`, `prefilled`, or `client`. If a token matches a question or hidden id, that definition id wins over a meta alias. An unknown entry is a usage error (exit 2).

When `--exclude` drops a question or hidden id, that id is also scrubbed from the derived meta cells so excluded answers do not leak through them: object keys equal to the excluded id, derived keys beginning `<id>.` (including `<id>.other`), and `hidden.<excluded-id>` are removed from `meta.prefilled` and recursively from `meta.client` (arrays and nested objects included). A non-object `meta.prefilled` value becomes `{}` when any definition id is excluded. Non-keyed values in `meta.client` (for example a free-text string value whose key is not an excluded id) cannot be identified and are left as is.

`--no-meta` drops all eight meta columns, including timestamps, response id, outcome and client metadata; it does not drop answer or hidden columns. `--exclude` and `--no-meta` compose. To share a dataset without contact details, timestamps or device metadata while keeping the definition id and hash, use something like `--exclude submitted_at,client,email,contact` (where `email` and `contact` are declared question/hidden ids); to strip timestamps but keep the outcome column, use `--exclude submitted_at,client` instead of `--no-meta`. Excluding a question id also scrubs its entries from `prefilled` and `client` cells, but anyone with the raw JSONL still has the data; exclude fields at export time only from a dataset that is safe to hand to the recipient.

### `--out`

With `--out <file.csv>`, the CSV is written to a unique sibling temp file and renamed into place atomically; stdout is empty and warnings still go to stderr. The output path must not resolve to the definition or responses file, including an existing symlink or hardlink with the same device and inode; that is refused with exit 2. Write failures exit 2 and clean up the temp file. Without `--out`, the CSV is written to stdout and warnings/errors go to stderr.

# CLI

`@surveysmith/cli` provides the `surveysmith` command. This page documents `surveysmith validate` (phase 5a); `lint` and `export` are added in phase 5b. The package is an ESM executable for Node 22+ and Bun, and declares `@surveysmith/core`, `ajv` and `yaml` as runtime dependencies.

## Usage

```sh
surveysmith validate <file> [--json] [--out <file>]
surveysmith --help
surveysmith --version
```

`validate` loads a survey YAML or JSON file, checks its structure against `schema/v1.json`, then runs `validateDefinition` from `@surveysmith/core/validate`. It runs structural checks only after loading succeeds, and semantic checks only when no structural error was found.

Exit codes:

| Code | Meaning                                                                                                                          |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Valid definition, including results with warnings only                                                                           |
| 1    | Validation errors (loader, schema structural, or semantic)                                                                       |
| 2    | Usage error: no command, unknown command, missing/unreadable input file, unknown flag, wrong arguments, or `--out` write failure |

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

Input files, JSON paths, and the loader are shared with future phases; golden files for every invalid fixture live under `fixtures/cli/`.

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

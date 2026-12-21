# Repository check

`bun run check` is the gate every change passes before it is reported done. It proves the packages build and match their generated types, the code is formatted, linted and typed, the unit and docs tests pass, bundles stay within size budgets and runtime dependencies follow the policy.

## Sub-features

- `check-build` builds every package and the TypeScript project references.
- `check-gen` confirms `packages/core/src/types.generated.ts` matches `schema/v1.json`.
- `check-style` runs `oxfmt --check` and both oxlint configs.
- `check-types` typechecks packages, scripts, e2e, the example and the site.
- `check-tests` runs `bun test`, including the docs test that builds the site, compiles fenced examples and resolves markdown links and headings, and `scripts/release.test.ts` for commit parsing, bump rules, `release-as`, changelog cutting, manifest/range rewrites and lockfile diff checks.
- `check-size` enforces size budgets.
- `check-deps` enforces the dependency policy.

## How to get to it (user POV)

- Run `bun run check` from the checkout root.
- Run one step while iterating: `bun run gen:check`, `bun run format:check`, `bun run lint`, `bun run typecheck`, `bun test <path>`, `bun run size`, `bun run deps:check`.

## Driving it with bun run check

Preconditions:

- `bun install --frozen-lockfile` has run.
- If [doctor](../SKILL.md#doctor) warns about Bun, use `bunx bun@1.5.0 install --frozen-lockfile` and `.claude/skills/verify-surveysmith/record.sh check -- bunx bun@1.5.0 run check` for size checks.

- **Full gate.** Run `.claude/skills/verify-surveysmith/record.sh check -- bun run check`. Exit `0`, a `bun test` summary with `0 fail`, and no `FAIL` lines from size or dependency checks. About 5 seconds warm.
- **Focused test.** Run `bun run build`, then `.claude/skills/verify-surveysmith/record.sh check-tests -- bun test <path>`. Exit `0` and `0 fail`.
- **Format fix.** A `format:check` failure is fixed with `bun run format`, then rerun the gate.
- **Proof.** The `check` log exits `0` at the commit being reported.

## Gotchas

- `bun test <path>` without a fresh `bun run build` tests the old `dist/` of other packages.
- The docs test runs `bun run site` and checks links in `AGENTS.md`, `README.md`, `docs/*.md`, `internal/*.md`, the example README and this skill. Moving a heading breaks every `#fragment` that points at it.
- `llms.txt` has a 4,000 character limit enforced by a test.
- `types.generated.ts` is generated; fix a `gen:check` failure with `bun run gen:types`, never by hand.
- `bun run knip` (unused files, exports and dependencies) is not part of `check`; CI runs it right after `check` in the same job. Run it before reporting done whenever you add, move, rename or stop using a file, export or dependency. Exit `0` with no findings.
- Packaging checks (`bun run pack:check`, `bun run pack:smoke`, `bun run release:check`) are not part of `check`. Run them for package manifest, export or release changes; see the `pack:*` and `release:*` scripts in `package.json` and `.github/workflows/publish.yml`.

# surveysmith verification map

This directory is the maintained source for verifying surveysmith changes. Pick the route in [SKILL.md](../SKILL.md), then use the matching feature file as the recipe.

## Baseline preconditions

- Run every command from the checkout root.
- Dependencies are installed with `bun install --frozen-lockfile`.
- `.claude/skills/verify-surveysmith/doctor.sh` exits `0`: every `dist/` is current and no other checkout holds ports 4173, 4174 or 8788.
- Never drive a server that this run or Playwright did not start.

## Driving conventions

- Wrap each command in `.claude/skills/verify-surveysmith/record.sh <feature-id> -- <command...>`.
- Treat every command as literal. Keep quoted paths, flags and project names unchanged.
- Prefer the `data-sv-*` attributes, ARIA roles and accessible names the specs already use over CSS position.
- Run only `chromium-*` and `webkit-*` Playwright projects.
- Revert fixture, snapshot and generated-file changes a failed attempt made. Keep `.research/verify/`.

## Proof and skip reporting

- CLI and script proof is the command, its `ok` or `FAIL` lines and the exit code.
- Playwright proof is the `N passed` line with the spec files and projects named, plus the trace in `test-results/` on failure.
- Record the feature ID and the route used with every log.
- Report a route you could not run with the command attempted and the unmet precondition.
- Do not report a skipped route as verified through a different one.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with <harness>` starts with `Preconditions:` and uses labeled bullets that pair each action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Survey definition](./survey-definition.md) covers validate, lint, prompt and the keyboard browser walk for any survey file.
- [Sample survey](./sample-survey.md) covers editing `examples/sample-survey/survey.yaml` and every copy, hash and snapshot that depends on it.
- [Repository check](./repository-check.md) covers the build, generated types, format, lint, types, unit and docs tests, size budgets and dependency policy.
- [DOM renderer](./dom-renderer.md) covers `@surveysmith/dom` in Chromium and WebKit through the Playwright specs.
- [React adapter](./react-adapter.md) covers `@surveysmith/react` hydration and the shared specs rendered by React.
- [Docs site](./docs-site.md) covers the static docs build, its links and its browser check.
- [Worker example](./worker-example.md) covers the sample Cloudflare Worker submit path, D1 rows, export and analysis.

## Last proof run

Filled by the most recent run that drove the map. Logs live in `.research/verify/` of the checkout that ran them. This run drove the uncommitted skill on top of `0a151cc`.

| Feature           | Command                                                                                                                                         | Result                                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| survey-definition | `bun run verify:survey examples/sample-survey/survey.yaml`, also with `--query src=referral`, a schema-invalid fixture and no arguments         | 2026-12-19: exit `0` with walk `... -> complete` and `Getting here -> screen-out`; exit `1` `FAIL validate`; exit `2` usage |
| sample-survey     | `verify:survey`, `bun run check`, `e2e/sample.e2e.ts e2e/exit.e2e.ts` on `chromium-desktop` and `webkit-desktop`, `bun run e2e:example`         | 2026-12-19: all exit `0`; YAML not edited, so the refresh steps were not exercised                                          |
| repository-check  | `bun run check`                                                                                                                                 | 2026-12-19: exit `0`, 579 pass, 0 fail, 5 s                                                                                 |
| dom-renderer      | `bunx playwright test e2e/sample.e2e.ts e2e/exit.e2e.ts --project chromium-desktop --project webkit-desktop`                                    | 2026-12-19: 40 passed, 16 s                                                                                                 |
| react-adapter     | `e2e/react-smoke.e2e.ts` on `chromium-desktop` and `webkit-desktop`; `e2e/sample.e2e.ts` on `chromium-react-desktop` and `webkit-react-desktop` | 2026-12-19: 34 passed, 12 passed                                                                                            |
| docs-site         | `bun run site`, then `e2e/site.e2e.ts` on `chromium-320`, `chromium-desktop`, `webkit-320`, `webkit-desktop`                                    | 2026-12-19: 4 passed, 11 s                                                                                                  |
| worker-example    | `bun run e2e:example`                                                                                                                           | 2026-12-19: 4 passed, 41 s                                                                                                  |
| all               | `bun run e2e`                                                                                                                                   | Not run (about 6 minutes)                                                                                                   |

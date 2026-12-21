# surveysmith verification map

This directory is the maintained source for verifying surveysmith changes. Pick the route in [SKILL.md](../SKILL.md), then use the matching feature file as the recipe.

## Baseline preconditions

- Run every command from the checkout root.
- Dependencies are installed with `bun install --frozen-lockfile`.
- `.claude/skills/verify-surveysmith/doctor.sh` exits `0`: Bun is installed, every `dist/` is current, no other checkout holds ports 4173 or 4174, and 8788 is free.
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
- Record the feature ID and the route used with every log. `record.sh` writes each run to `.research/verify/` (gitignored); report from those logs and do not commit them.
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
- [DOM renderer](./dom-renderer.md) covers `@nejcm/surveysmith-dom` in Chromium and WebKit through the Playwright specs.
- [React adapter](./react-adapter.md) covers `@nejcm/surveysmith-react` hydration and the shared specs rendered by React.
- [Docs site](./docs-site.md) covers the static docs build, its links and its browser check.
- [Worker example](./worker-example.md) covers the sample Cloudflare Worker submit path, D1 rows, export and analysis.

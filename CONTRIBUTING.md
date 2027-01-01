# Contributing to surveysmith

## Setup

Requires Bun 1.5.0 (packages target Node 22+ ESM). From a fresh clone:

```sh
bun install --frozen-lockfile
bun run check
```

## Layout

- `packages/core` — headless survey state machine, branching, validation and prefill (`@nejcm/surveysmith-core`)
- `packages/dom` — zero-dependency browser renderer and themes (`@nejcm/surveysmith-dom`)
- `packages/react` — React 19 component and `useSurvey` hook (`@nejcm/surveysmith-react`)
- `packages/server` — Fetch-standard submit handler and guards (`@nejcm/surveysmith-server`)
- `packages/cli` — `validate`, `lint`, `export` and `prompt` CLI (`@nejcm/surveysmith-cli`)
- `schema/v1.json` — JSON Schema for `schemaVersion: 1` definitions (`packages/core/src/types.generated.ts` is generated from it via `bun run gen:types`; never hand-edit it)
- `site/` and `docs/` — docs site (`bun run site` builds into `build/site/`) and reference docs
- `examples/sample-survey` — reference Cloudflare Worker + D1 deployment

## Checks

| Command              | Purpose                                                                                                        |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| `bun run check`      | Build, generated types check, format check, lint, typecheck, unit/doc tests, bundle sizes and dependency rules |
| `bun run format`     | Format with `oxfmt`                                                                                            |
| `bun run knip`       | Unused files, exports and dependencies (run in CI after `check`)                                               |
| `bun run site`       | Build the static docs and interactive demos into `build/site/`                                                 |
| `bun run pack:check` | Verify packed tarballs, manifests, `publint` and `@arethetypeswrong/cli`                                       |
| `bun run e2e`        | Playwright and axe accessibility tests against the built site and sample Worker                                |

Keep `core`, `dom`, `server` and `react` at zero runtime dependencies. Add or update tests for behavior changes and keep docs accurate. See [AGENTS.md](AGENTS.md) for full repository conventions.

## Commits, changelog and releases

Commits and PR titles that touch `packages/` or `schema/` must use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) (`feat:`, `fix:`, `perf:`, `revert:`, with `!` or `BREAKING CHANGE:` for breaks), because releases are cut automatically from them. Keep the `## Unreleased` section of [CHANGELOG.md](CHANGELOG.md) current for user-facing changes. See [internal/releasing.md](internal/releasing.md) for the release workflow.

## Security

Do not report security issues in public issues or pull requests. Follow [SECURITY.md](SECURITY.md).

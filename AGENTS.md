# Agent instructions

`surveysmith` is a TypeScript monorepo for accessible, schema-validated surveys. It contains a headless `core` state machine, `dom` and `react` adapters, a Fetch-standard `server` submit handler, a `cli`, and `examples/sample-survey` as the first consumer. Packages are ESM-only and run on Bun 1.5.0 with Node 22+ targets.

## Start here

- [Quick start](README.md), [configuration](site/config.md) and [custom types](site/custom.md); `bun run site` builds them into `build/site/`; `.github/workflows/pages.yml` deploys it to GitHub Pages.
- User-facing docs live in `site/`, `docs/` and `README.md` and describe API behavior and usage. Keep contributor notes in `internal/` and out of the user docs.
- React adapter usage: [docs/react.md](docs/react.md).
- Manual screen-reader and device checks: [internal/a11y-checklist.md](internal/a11y-checklist.md).
- Server handler, guards and deployment notes: [docs/server.md](docs/server.md).
- Adding a built-in question type: follow the checklist in [docs/spec.md](docs/spec.md#adding-a-built-in-type).
- Authoring or editing a survey definition: read [llms.txt](llms.txt) and [docs/authoring.md](docs/authoring.md), and use the `surveysmith validate` / `surveysmith lint` / `surveysmith prompt` loop.
- Releases: [internal/releasing.md](internal/releasing.md).

## Constraints

- Keep runtime dependencies small. `core`, `dom`, `server` and `react` must keep an empty `dependencies` field; `dom`, `server` and `react` declare `@nejcm/surveysmith-core` as a peer dependency, `react` also peers on `react`, and `cli` may depend on `@nejcm/surveysmith-core`, `yaml` and a JSON Schema validator.
- Never commit secrets, local environment files (`.dev.vars`, `.env`), generated credentials, or real user data. Never read or print `.env` or `.dev.vars`.
- Never bypass checks (`--no-verify`, skip flags); fix the cause.
- Always ask before anything irreversible or outward-facing: publish, release, force-push, deleting data.
- Unless the request names the change, ask before editing CI workflows, adding, removing, or upgrading dependencies (including lockfile changes), or editing shared config files (`tsconfig.base.json`, `oxlint.json`, `oxlint.react.json`, `.oxfmtrc.json`).
- `.research/` is local scratch; never commit it.
- CI pins actions by SHA, except the e2e Playwright container image: its tag tracks `@playwright/test` in `bun.lock` via `scripts/ci-changes.ts` so browsers always match the test runner.
- Approved dev dependencies: `typescript`, `@types/bun`, `oxlint`, `oxfmt`, `ajv`, `json-schema-to-typescript`, `@playwright/test`, `@axe-core/playwright`, `wrangler`, `react`, `react-dom`, `@types/react`, `knip`, `publint`, `@arethetypeswrong/cli`. Approved runtime dependencies for `cli` only: `yaml` and a JSON Schema validator. Ask before adding anything else.
- Keep `CHANGELOG.md` `## Unreleased` current for user-facing changes. Commits and PR titles that affect packages or `schema/` must use Conventional Commits (for example `feat:`, `fix:`, `perf:`, `revert:`, with `!` or a `BREAKING CHANGE:` footer for breaks) because releases are cut from them; see [internal/releasing.md](internal/releasing.md).

## Commands

| Purpose               | Command                         |
| --------------------- | ------------------------------- |
| Install               | `bun install --frozen-lockfile` |
| Build                 | `bun run build`                 |
| Format                | `bun run format`                |
| Format check          | `bun run format:check`          |
| Lint                  | `bun run lint`                  |
| Pack check            | `bun run pack:check`            |
| Pack smoke            | `bun run pack:smoke`            |
| Release check         | `bun run release:check`         |
| Release dry run       | `bun run release -- --dry-run`  |
| Generate types        | `bun run gen:types`             |
| Generated types check | `bun run gen:check`             |
| Typecheck             | `bun run typecheck`             |
| Test                  | `bun run test`                  |
| Size                  | `bun run size`                  |
| Dependency check      | `bun run deps:check`            |
| Unused code check     | `bun run knip`                  |
| End to end            | `bun run e2e`                   |
| Verify                | `bun run check`                 |
| Verify a survey file  | `bun run verify:survey <file>`  |

## Change workflow

- `packages/core/src/types.generated.ts` is generated from `schema/v1.json`; never hand-edit it.
- Trace the relevant code path and callers before editing shared behavior.
- Add or update tests for behavior changes and keep docs accurate.
- Do not weaken checks to make a change pass; explain intentional exceptions beside the config and here.
- `bun run knip` is not part of `bun run check`; CI runs it after `check`, so run it after adding, moving or removing files, exports or dependencies.
- Knip ignores the binaries invoked by path in `scripts/pack-check.ts` and the root-relative script paths spawned by `e2e/example.e2e.ts`.
- After any change, verify it with the `verify-surveysmith` skill ([.claude/skills/verify-surveysmith/SKILL.md](.claude/skills/verify-surveysmith/SKILL.md)).

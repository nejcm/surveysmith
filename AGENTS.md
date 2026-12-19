# Agent instructions

`surveysmith` is a TypeScript monorepo for accessible, schema-validated surveys. It contains a headless `core` state machine, `dom` and `react` adapters, a Fetch-standard `server` submit handler, a `cli`, and `examples/sample-survey` as the first consumer. Packages are ESM-only and run on Bun 1.4.5 with Node 22+ targets.

## Start here

- [Quick start](README.md), [configuration](site/config.md) and [custom types](site/custom.md). Run `bun run site` to assemble the static docs in `build/site/`. The docs test checks fenced examples and links. See [Pages deployment](docs/release.md#documentation-site).
- Read [docs/library-plan.md](docs/library-plan.md) before changing behavior; it is the design plan and phase map.
- React adapter usage: [docs/react.md](docs/react.md).
- Manual screen-reader and device checks: [docs/a11y-checklist.md](docs/a11y-checklist.md).
- Read [docs/decisions.md](docs/decisions.md) for the fixed decisions the plan is built on.
- Server handler, guards and deployment notes: [docs/server.md](docs/server.md).
- Authoring or editing a survey definition: read [llms.txt](llms.txt) and [docs/authoring.md](docs/authoring.md), and use the `surveysmith validate` / `surveysmith lint` / `surveysmith prompt` loop.

## Constraints

- Keep runtime dependencies small. `core`, `dom`, `server` and `react` must keep an empty `dependencies` field; `dom`, `server` and `react` declare `@surveysmith/core` as a peer dependency, `react` also peers on `react`, and `cli` may depend on `@surveysmith/core`, `yaml` and a JSON Schema validator.
- Never commit secrets, local environment files (`.dev.vars`, `.env`), generated credentials, or real user data. Never read or print `.env` or `.dev.vars`.
- Never bypass checks (`--no-verify`, skip flags); fix the cause.
- Always ask before anything irreversible or outward-facing: publish, release, force-push, deleting data.
- Unless the request names the change, ask before editing CI workflows, adding, removing, or upgrading dependencies (including lockfile changes), or editing shared config files (`tsconfig.base.json`, `oxlint.json`, `oxlint.react.json`, `.oxfmtrc.json`).
- `.research/` is local scratch; never commit it.
- Approved dev dependencies: `typescript`, `@types/bun`, `oxlint`, `oxfmt`, `ajv`, `json-schema-to-typescript`, `@playwright/test`, `@axe-core/playwright`, `wrangler`, `react`, `react-dom`, `@types/react`, `knip`, `publint`, `@arethetypeswrong/cli`. Approved runtime dependencies for `cli` only: `yaml` and a JSON Schema validator. Ask before adding anything else.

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
| Generate types        | `bun run gen:types`             |
| Generated types check | `bun run gen:check`             |
| Typecheck             | `bun run typecheck`             |
| Test                  | `bun run test`                  |
| Size                  | `bun run size`                  |
| Dependency check      | `bun run deps:check`            |
| End to end            | `bun run e2e`                   |
| Verify                | `bun run check`                 |

## Change workflow

- `packages/core/src/types.generated.ts` is generated from `schema/v1.json`; never hand-edit it.
- Trace the relevant code path and callers before editing shared behavior.
- Add or update tests for behavior changes and keep docs accurate.
- Run the narrowest relevant checks while working, then `bun run check` before reporting done.
- Run e2e only when the change touches `packages/dom/`, `packages/react/`, `site/`, `e2e/`, `playwright.config.ts`, the site build script or `examples/sample-survey/`; run only the affected spec files and projects. A core-only, server-only, cli-only or docs-only change runs `bun run check` and no e2e. CI still runs the full suite.
- Do not weaken checks to make a change pass; explain intentional exceptions beside the config and here.

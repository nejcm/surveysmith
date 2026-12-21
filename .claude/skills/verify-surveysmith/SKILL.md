---
name: verify-surveysmith
description: Verify a change in the surveysmith monorepo (core, dom, react, server and cli packages, schema, scripts, docs, the docs site, e2e specs, the sample survey and its Cloudflare Worker, and any survey definition file). Use every time you have changed something in this repo and need to check, test or prove it before reporting done, and whenever asked to verify, check or test a change here.
---

# Verify surveysmith

surveysmith is a library, so there is no single app to keep running. Verification means picking the route for the paths you changed, running its commands from the checkout root, and keeping the output as evidence. Times are local measurements with a warm build.

## Choose the route

Run the narrowest route while working, then `bun run check` before reporting done. A change that spans rows runs every matching row.

| Changed                                                                                                                                              | Run                                                                                                                                                                                                                                                                      | Feature                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| Any survey definition file                                                                                                                           | `bun run verify:survey <file>`, plus `--query` for other branches                                                                                                                                                                                                        | [survey-definition](features/survey-definition.md)                                   |
| `examples/sample-survey/survey.yaml`                                                                                                                 | The refresh steps, `bun run check`, the sample specs and `bun run e2e:example`                                                                                                                                                                                           | [sample-survey](features/sample-survey.md)                                           |
| `packages/core/src/adapter.ts`, `packages/core/src/adapter/`                                                                                         | `bun run check`, then the affected DOM and React specs with `--project chromium-desktop --project webkit-desktop --project chromium-react-desktop --project webkit-react-desktop` (for example `e2e/exit.e2e.ts`, `e2e/types-8b.e2e.ts`, `e2e/sample.e2e.ts`)            | [dom-renderer](features/dom-renderer.md), [react-adapter](features/react-adapter.md) |
| `core` (except `src/adapter.ts` and `src/adapter/`), `server`, `cli`, `schema/`, `scripts/` (except `scripts/site.ts`), docs, `llms.txt`, this skill | `bun run check` only, no e2e                                                                                                                                                                                                                                             | [repository-check](features/repository-check.md)                                     |
| `packages/dom/`, DOM specs in `e2e/` and the fixtures they load, `e2e/exit.html`                                                                     | `bun run check`, then the affected specs with `--project chromium-desktop --project webkit-desktop`                                                                                                                                                                      | [dom-renderer](features/dom-renderer.md)                                             |
| `packages/react/`, `e2e/react-*`                                                                                                                     | `bun run check`, then `e2e/react-smoke.e2e.ts` with `--project chromium-desktop --project webkit-desktop` and the affected shared specs with `--project chromium-react-desktop --project webkit-react-desktop`                                                           | [react-adapter](features/react-adapter.md)                                           |
| `site/`, `scripts/site.ts`, `e2e/site.e2e.ts`                                                                                                        | `bun run check`, `bun run site`, then `e2e/site.e2e.ts` with `--project chromium-320 --project chromium-desktop --project webkit-320 --project webkit-desktop`                                                                                                           | [docs-site](features/docs-site.md)                                                   |
| `examples/sample-survey/` Worker code or scripts, `e2e/example.e2e.ts`, `e2e/playwright.example.config.ts`                                           | `bun run check`, then `bun run e2e:example`                                                                                                                                                                                                                              | [worker-example](features/worker-example.md)                                         |
| Shared e2e infrastructure: `playwright.config.ts`, `e2e/server.ts`, `e2e/helpers.ts`, `e2e/harness.html`                                             | `bun run check`, `bun run site`, then `bunx playwright test --project chromium-desktop --project webkit-desktop --project chromium-react-desktop --project webkit-react-desktop`; for `e2e/harness.html` also `bun run verify:survey examples/sample-survey/survey.yaml` | [dom-renderer](features/dom-renderer.md), [react-adapter](features/react-adapter.md) |
| Release or CI parity                                                                                                                                 | `bun run e2e` (about 6 minutes: site build, full Playwright suite, Worker example)                                                                                                                                                                                       | all                                                                                  |

- Layout or styling changes add `chromium-320`, `chromium-375`, `chromium-zoom-200`, `webkit-320` and `webkit-375`, or their `*-react-*` equivalents. Only Chromium has a `-zoom-200` project.
- Run only Chromium and WebKit projects; the config defines no others.
- CI still runs the full suite. Do not weaken a check or skip a hook to get green; fix the cause.
- Screen-reader and device checks are manual: [internal/a11y-checklist.md](../../../internal/a11y-checklist.md). Name them as not run unless a human ran them.

## Launch

- Install once with `bun install --frozen-lockfile`.
- `bun test <path>` resolves `@nejcm/surveysmith-*` imports to `packages/*/dist`, and `bunx playwright test` serves `dist/`. Neither builds. Run `bun run build` after editing a package and before either. `bun run check`, `bun run site`, `bun run e2e:example` and `bun run verify:survey` build first.
- Playwright starts `bun e2e/server.ts` itself on `127.0.0.1:4173` (DOM fixtures) and `127.0.0.1:4174` (React fixtures, `E2E_REACT_FIXTURE=1`). It is ready when `/packages/dom/demo/` answers. Override the ports with `E2E_PORT` and `E2E_REACT_PORT`.
- `bun run e2e:example` starts the sample Worker with `wrangler dev` on `127.0.0.1:8788` (`E2E_EXAMPLE_PORT`) with fresh local D1 state in `examples/sample-survey/.wrangler/e2e-state` and test-only secrets. It never reuses a running server.
- `bun run verify:survey` needs no server: it routes `http://localhost:4199` requests to checkout files inside headless Chromium.
- To look at the DOM demo by hand, run `bun e2e/server.ts` and open `http://127.0.0.1:4173/packages/dom/demo/`. Stop it when done.

## Doctor

Run before the first drive and again after any surprising failure:

```sh
.claude/skills/verify-surveysmith/doctor.sh
```

It is read-only and prints the Bun version against the pinned `packageManager`, the current commit, whether each package's `dist/` is newer than its `src/`, and who holds ports `E2E_PORT`, `E2E_REACT_PORT` and `E2E_EXAMPLE_PORT` (default 4173, 4174 and 8788). Exit `1` means Bun is missing, a build is stale or missing (run `bun run build`, then doctor again), the ports cannot be checked, 4173 or 4174 is held by another checkout, or 8788 is held at all. A `warn` line for 4173 or 4174 held in this checkout means Playwright will reuse that server, so make sure it serves this build; `bun run e2e:example` never reuses one, so 8788 must be free.

Only the Bun version pinned by `packageManager` in `package.json` gives authoritative sizes for `scripts/dom-tree-shake.test.ts` and `bun run size`. On a Bun version `warn`, [run the check with the pinned Bun](features/repository-check.md#driving-it-with-bun-run-check) for any change to bundled output in core, dom, react, server or cli. For docs or tests alone, continue and report the version used.

## Drive

Each feature file holds the exact commands and the output that proves it. In short:

- Survey files: `bun run verify:survey <file> [--query name=value&...]`.
- Packages, schema, scripts and docs: `bun run check`; while iterating, `bun test <path>` after `bun run build`.
- Browser behavior: `bunx playwright test <spec files> --project <name>...`.
- Docs site: `bun run site`, then `bunx playwright test e2e/site.e2e.ts --project chromium-320 --project chromium-desktop --project webkit-320 --project webkit-desktop`.
- Worker example: `bun run e2e:example`.

## Evidence

Wrap each drive in the recorder so the output survives:

```sh
.claude/skills/verify-surveysmith/record.sh <feature-id> -- <command...>
```

It writes `.research/verify/<UTC time>-<feature-id>-<random>/run.log` with the commit (marked dirty when `git status --porcelain` shows changed or untracked files), the command, full output, exit code and duration, and copies `test-results/` there after Playwright runs, because the next Playwright run wipes it. `.research/` is gitignored; never commit it.

- Report the command, exit code and the summary lines named in the feature file. "It passed" without them is not evidence.
- Exercise the real path: the CLI on a file, the mounted survey driven by keyboard, the Worker over HTTP. Do not prove behavior through internal setters or by editing a fixture until it agrees.
- Check side effects as well as the screen: `validateSubmission` acceptance, the D1 rows, the exported CSV, the generated files `bun run check` compares.
- Name every route you did not run and why, including the manual a11y checklist.

## Cleanup

- Playwright stops the servers it started. If a run is interrupted, stop only the PID you started; `doctor.sh` shows the PID and working directory of each listener. Never kill by process name: a `bun e2e/server.ts` from another worktree may belong to someone else's run.
- `verify:survey` deletes its own temporary directory.
- `bun run e2e:example` resets `examples/sample-survey/.wrangler/e2e-state` on its next start; leave it.
- Revert any fixture or snapshot a failed attempt touched (`git status`), but keep `.research/verify/`.

## Helpers

- `doctor.sh`: `.claude/skills/verify-surveysmith/doctor.sh`, no arguments, exits `0` when the checkout is safe to drive.
- `record.sh`: `.claude/skills/verify-surveysmith/record.sh <feature-id> -- <command...>`, exits with the command's exit code and prints the evidence directory.

## Feature map

[features/README.md](features/README.md) indexes one file per feature, with preconditions, recipes, proof output and traps. Keep it in step with the scripts and specs it names; the `maintain-verification-skill` pass audits it against the source.

# DOM renderer

`@nejcm/surveysmith-dom` mounts a survey into a page: every question type, keyboard navigation, error summaries, prefill, exit handling and ARIA structure, at narrow, desktop and 200% zoom widths in Chromium and WebKit.

## Sub-features

- `dom-paths` completes the sample survey paths by keyboard.
- `dom-errors` shows a focused, linked error summary and accessible errors.
- `dom-prefill` applies prefill and reports invalid values.
- `dom-types` renders every built-in question type and custom renderers.
- `dom-aria` matches the committed ARIA snapshots and passes axe.
- `dom-exit` runs exit handlers and focus.
- `dom-layout` has no horizontal scroll at 320px and 200% zoom.

## How to get to it (user POV)

- Open `http://127.0.0.1:4173/packages/dom/demo/` after starting `bun e2e/server.ts`.
- Mount `e2e/harness.html?def=<fixture>` as the specs do.

## Driving it with Playwright

Preconditions:

- `bun run check` exits `0` (it builds `dist/`, which the server serves).
- `doctor.sh` shows ports 4173 and 4174 free or held by this checkout.

- **Affected specs.** Run `.claude/skills/verify-surveysmith/record.sh dom-specs -- bunx playwright test <spec files> --project chromium-desktop --project webkit-desktop`. Exit `0` and `N passed`, 15 to 60 seconds. Specs: `sample.e2e.ts` (paths, errors, prefill), `renderers.e2e.ts`, `types-8a.e2e.ts`, `types-8b.e2e.ts`, `fixtures.e2e.ts` (types and fixtures), `aria.e2e.ts`, `accessibility.e2e.ts` (ARIA and axe), `a11y-checklist.e2e.ts` (the mechanical part of the manual checklist, desktop projects only), `exit.e2e.ts` (exit).
- **Layout.** For layout or styling changes add `--project chromium-320 --project chromium-375 --project chromium-zoom-200 --project webkit-320 --project webkit-375`. Exit `0`.
- **Proof.** The log names the spec files and projects and ends in `N passed` with no `failed` or `flaky`.

## Gotchas

- Playwright reuses any server already listening on 4173 or 4174, even one from another worktree serving other code. Run `doctor.sh` first.
- The server serves `dist/`; without `bun run build` the specs test old code.
- ARIA snapshots in `e2e/__snapshots__/` are shared across projects; update them with `--update-snapshots` on `chromium-desktop` only and review the diff.
- Screen-reader and device behavior is in [internal/a11y-checklist.md](../../../../internal/a11y-checklist.md) and needs a human.

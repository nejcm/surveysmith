# Sample survey

`examples/sample-survey/survey.yaml` is the reference survey and a test fixture. An edit to it must reach its normalized JSON, the demo copies, the golden hash, the prompt snapshot, the ARIA snapshots, the specs that name its labels, and the Worker that serves it.

## Sub-features

- `sample-refresh` regenerates `survey.json`, the demo copies, `fixtures/hashes.json` and the respondent prompt snapshot.
- `sample-walk` walks the edited survey by keyboard.
- `sample-check` confirms every committed copy, hash and snapshot matches the YAML.
- `sample-paths` drives every sample path, errors, prefill and exit in Chromium and WebKit.
- `sample-worker` submits every path to the Worker, then exports and analyzes.

## How to get to it (user POV)

- Edit `examples/sample-survey/survey.yaml`, then follow [Editing the sample survey](../../../../docs/authoring.md#editing-the-sample-survey) steps 1 to 6.

## Driving it with verify:survey, bun run check and Playwright

Preconditions:

- The refresh steps in docs/authoring.md are done.
- `doctor.sh` exits `0` after `bun run build`.

- **Walk.** Run `.claude/skills/verify-surveysmith/record.sh sample-walk -- bun run verify:survey examples/sample-survey/survey.yaml`. Exit `0` and `ok browser smoke`, about 3 seconds.
- **Copies and hashes.** Run `.claude/skills/verify-surveysmith/record.sh sample-check -- bun run check`. Exit `0`, about 5 seconds. A stale JSON copy, golden hash or prompt snapshot fails with its name and the refresh command.
- **Browser paths.** Run `.claude/skills/verify-surveysmith/record.sh sample-paths -- bunx playwright test e2e/sample.e2e.ts e2e/exit.e2e.ts --project chromium-desktop --project webkit-desktop`. Exit `0` and `N passed`, about 15 seconds.
- **Worker.** Run `.claude/skills/verify-surveysmith/record.sh sample-worker -- bun run e2e:example`. Exit `0` and `4 passed`, about 40 seconds. See [Worker example](./worker-example.md).
- **Proof.** All four logs exit `0` at the same commit.

## Gotchas

- Run `bun run build` before `build:survey`; it calls the built CLI.
- Never change or reuse an option `value` or question `id` on a live survey; change the `label`.
- If rendered text or structure changed, refresh the ARIA snapshots with `--update-snapshots` on `chromium-desktop` only and review the `e2e/__snapshots__/sample-*-aria.txt` diff before rerunning.
- A changed label, id, option value or path also needs `e2e/sample.e2e.ts`, `e2e/example.e2e.ts`, `examples/sample-survey/test/example.test.ts` and the path description in `examples/sample-survey/README.md`.

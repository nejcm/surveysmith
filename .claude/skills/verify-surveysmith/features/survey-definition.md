# Survey definition

A survey author changes a YAML or JSON survey definition and needs to know it validates, lints clean, produces a respondent prompt, and renders and submits in a real browser by keyboard with no accessibility violations.

## Sub-features

- `def-validate` validates against `schema/v1.json` and prints the `sha256:` definition hash.
- `def-lint` reports lint warnings.
- `def-prompt` builds the respondent prompt.
- `def-walk` mounts the survey in headless Chromium at 375px, answers each required question by keyboard and submits.
- `def-submission` checks the submission with `validateSubmission` and runs axe on every page and the ending.
- `def-branch` takes another branch through hidden fields.

## How to get to it (user POV)

- Run `bun run verify:survey <file>` from the checkout; relative paths resolve from the checkout root.
- Run `bun packages/cli/dist/cli.js validate|lint|prompt <file>` for one step, as in [docs/authoring.md](../../../../docs/authoring.md).

## Driving it with verify:survey

Preconditions:

- The file exists and Playwright Chromium is installed (`bunx playwright install chromium` if launch fails).
- `doctor.sh` exits `0`. `verify:survey` builds first, so a stale `dist/` is repaired by the run.

- **Default path.** Run `.claude/skills/verify-surveysmith/record.sh def-walk -- bun run verify:survey examples/sample-survey/survey.yaml`. Exit `0` in about 3 seconds and five `ok` lines: `validate sha256:...`, `lint`, `prompt (N characters)`, `walk: <page headings> -> complete`, and `browser smoke (Chromium 375px, keyboard, axe WCAG 2.2 AA, validateSubmission)`.
- **Hidden-field branch.** Run `.claude/skills/verify-surveysmith/record.sh def-branch -- bun run verify:survey examples/sample-survey/survey.yaml --query src=referral`. Exit `0`; the `walk:` line ends in `-> screen-out`.
- **Failure shape.** A broken file exits `1` with `FAIL <step>` and the diagnostics or browser failures; exit `2` is a usage error.
- **Proof.** The `walk:` line names every page heading visited and the outcome, and the final `ok browser smoke` line means `validateSubmission` accepted the submission and axe found nothing.

## Gotchas

- It answers only required questions and picks the first option, so it walks one branch. Cover the others with `--query` or an e2e spec.
- It drives `e2e/harness.html` (`?def=`, `/__definition`, `surveysmithE2eMounted`, `surveysmithE2eMountError`, `#submission[data-ready="true"]`), the DOM attributes `data-sv-id`, `data-sv-state="error"`, `data-sv-page-heading`, `data-sv-action="next"` and `"submit"`, `data-sv-other-input` and `data-sv-rank-move="down"`, the classes `.sv-ending` and `.sv-submit-error`, and native `radio`, `checkbox`, `text`, `email`, `url`, `tel`, `number`, `date` and `range` inputs, `textarea` and `select`. Renaming any of them needs a matching edit in `scripts/verify-survey.ts`.
- Any page error or console error in the browser fails the run, even when the walk reaches the ending.
- It writes no files. Compiling to `survey.json` is a separate `validate --out` step.
- A green walk does not prove other viewports, WebKit or screen readers.

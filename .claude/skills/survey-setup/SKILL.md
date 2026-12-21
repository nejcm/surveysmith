---
name: survey-setup
description: Create, wire or customize a surveysmith survey in a project. Use when writing or editing a surveysmith survey definition (YAML or JSON), running `surveysmith validate`, `lint` or `prompt`, mounting a survey with `@nejcm/surveysmith-dom` or `@nejcm/surveysmith-react`, adding an `@nejcm/surveysmith-server` submit handler, or adding branching, endings, prefill links, styling, locales, exit effects or custom question types.
---

# Survey setup

Recipe and route map. Links are relative to the surveysmith repository; outside a checkout, open them at `https://github.com/nejcm/surveysmith/blob/main/<path>`.

## Install

- After npm publication: `npm install @nejcm/surveysmith-core @nejcm/surveysmith-dom`, or `@nejcm/surveysmith-core @nejcm/surveysmith-react react@19 react-dom@19`. Add `@nejcm/surveysmith-server` for the endpoint and `@nejcm/surveysmith-cli` as a dev dependency.
- Until then: clone the repository, run `bun install --frozen-lockfile` and `bun run build`, and run the CLI as `bun <checkout>/packages/cli/dist/cli.js`. `bun add <checkout>/packages/dom` fails because the `@nejcm/surveysmith-core` peer resolves from npm. See [From a checkout](../../../README.md#from-a-checkout).

## Fastest path

In a checkout, replace `surveysmith` with `bun <checkout>/packages/cli/dist/cli.js`.

1. Copy the shape of [site/survey.json](../../../site/survey.json) (small) or [examples/sample-survey/survey.yaml](../../../examples/sample-survey/survey.yaml) (branching, endings). Follow the [house rules](../../../docs/authoring.md#house-rules): `schemaVersion: 1`, quoted text and option values, section, question and hidden ids matching `^[a-z][a-z0-9_]*$` (the survey `id` may also use `-`).
2. Run `surveysmith validate survey.yaml --json`. Fix each issue by its `code` with the [code reference](../../../docs/authoring.md#code-reference) until exit `0`.
3. Run `surveysmith lint survey.yaml`. Resolve the warnings; they do not change the exit code.
4. Run `surveysmith validate survey.yaml --out survey.json`. Ship the JSON and keep the printed `sha256:` hash with it.
5. Mount it with one adapter (below) and POST the whole submission to a server handler.
6. Optional: `surveysmith prompt survey.yaml --url <survey-url>` prints a prompt for a respondent's agent that returns a `#prefill=` link.

## Mount

- No framework: `@nejcm/surveysmith-dom`. Call this after the target element exists; call `destroy()` on the result to unmount.
- React 19: `<Survey definition={definition} onSubmit={...} />`, same POST and throw. See [`<Survey>`](../../../docs/react.md#survey).

```ts
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { mount } from '@nejcm/surveysmith-dom';
import '@nejcm/surveysmith-dom/styles.css';
import definition from './survey.json';

export function mountSurvey(target: HTMLElement) {
  return mount(target, definition as SurveyDefinition, {
    async onSubmit(submission) {
      const response = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(submission),
      });
      if (!response.ok) throw new Error('Submission failed');
    },
  });
}
```

- Throwing shows an error alert with a Try again button; the thrown message is not shown. Hashing needs Web Crypto: HTTPS or localhost.
- Server: [site/server.md](../../../site/server.md) has the handler; [docs/server.md](../../../docs/server.md) has status codes, guards and a Cloudflare Workers example. Use the same definition and `types` on both sides. HTTP 409 means the definition changed: reload.

## Customize

| Need                                                      | Read                                                                                                                                                                  |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Question types and their fields                           | [config](../../../site/config.md#question-types), [authoring](../../../docs/authoring.md#question-types), [schema](../../../schema/v1.json)                           |
| `visibleIf`, `next`, `goto`, `end`                        | [pages and branches](../../../site/config.md#pages-and-branches), [operators per type](../../../docs/spec.md#compatibility-and-comparison-by-target-type)             |
| Pagination                                                | [pagination](../../../docs/spec.md#pagination)                                                                                                                        |
| Endings, hidden fields from the query string, locale maps | [definition model](../../../docs/spec.md#definition-model)                                                                                                            |
| Prefill links, opinion questions, `agent: ask`            | [respondent prompt](../../../docs/authoring.md#respondent-prompt-and-opinion-questions), [prefill encoding](../../../docs/spec.md#prefill-encoding)                   |
| DOM `mount` options, `onExit` transitions                 | [DOM adapter](../../../docs/spec.md#dom-adapter)                                                                                                                      |
| React props, `useSurvey`, SSR and hydration               | [React adapter](../../../docs/react.md)                                                                                                                               |
| Headless state machine                                    | [core state and events](../../../docs/spec.md#core-state-and-events)                                                                                                  |
| Custom question type and renderer                         | [custom types](../../../site/custom.md), [runnable source](../../../site/custom.tsx), [contract](../../../docs/spec.md#custom-question-types-programmatic-only-in-v1) |
| Theme, CSS variables, stable selectors                    | [styling](../../../site/styling.md)                                                                                                                                   |
| CLI flags, JSON output, CSV export                        | [CLI](../../../docs/cli.md)                                                                                                                                           |
| Runtime submission codes                                  | [error catalogue](../../../docs/spec.md#error-code-catalogue)                                                                                                         |

- Custom types are code-only: the schema and CLI reject them. Validate built-in parts with the CLI and register the same `types` on the server.
- The interface text is English; locale maps translate only survey content.

## Done

- `surveysmith validate survey.yaml` exits `0` and `surveysmith lint survey.yaml` prints nothing, or each remaining warning is a deliberate choice.
- `survey.json` was regenerated from the final YAML.
- Conditions and `next` rules branch on `required: true` questions.
- Custom controls are labelable and focusable: DOM returns `focus()`, React spreads `controlProps`. Overrides keep focus outlines and contrast.
- The client throws on a non-2xx response, and the server validates with the same definition and `types`.
- On a survey already collecting responses, ids and option `value`s are unchanged; only labels changed. See step 7 of the [authoring loop](../../../docs/authoring.md#authoring-loop).
- In a surveysmith checkout, `bun run verify:survey survey.yaml` exits `0`: it renders, answers, submits and runs axe. Add `--query name=value` for other branches.
- Screen-reader and device checks are manual: [a11y checklist](../../../internal/a11y-checklist.md).

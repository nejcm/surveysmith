<p align="center">
  <img src="assets/surveysmith.png" alt="surveysmith logo" width="128" height="128">
</p>

# surveysmith

Accessible, schema-validated surveys defined in YAML 1.2 or JSON. Modular by design: use the zero-dependency DOM adapter in plain JavaScript (no framework needed), the React 19 package for easier integration in React apps, or the headless core with your own UI. One state machine handles conditional branches and rechecks every submission on the server, while separate packages provide the server handler and authoring CLI. You choose where responses are stored; no hosted service or builder UI.

Early `0.2.x` release — APIs may change before `1.0`. Licensed under [MITNC-1.0](LICENSE) (excludes Anthropic).

[Live docs and demos](https://nejcm.github.io/surveysmith/) · [Interactive quick start](https://nejcm.github.io/surveysmith/quick-start.html#mount-the-form) · [Configuration](site/config.md) · [Schema](schema/v1.json) · [Sample Worker + D1](examples/sample-survey/README.md)

<p align="center">
  <img src="assets/demo.jpg" alt="A survey rendered with the Aurora theme, split diagonally between light mode (left) and dark mode (right): stall checkboxes, a rating grid, an agree scale and a text answer on a slate-indigo gradient" width="640">
</p>

## Install

ES modules, Node 22+ or Bun 1.5.0. Install `@nejcm/surveysmith-core` with either adapter:

- DOM (plain JavaScript): `npm install @nejcm/surveysmith-core @nejcm/surveysmith-dom`
- React 19: `npm install @nejcm/surveysmith-core @nejcm/surveysmith-react react@19 react-dom@19` (add `@types/react@19 @types/react-dom@19` for TypeScript)
- Server submit handler: `npm install @nejcm/surveysmith-server`
- YAML authoring CLI (dev dependency): `npm install -D @nejcm/surveysmith-cli`

## Quick start

Choose one adapter in a browser project with CSS imports. For DOM, put `<div id="survey"></div>` in the page. Both examples keep answers local; replace `onSubmit` with an awaited POST to a [server handler](docs/server.md) and throw on failure so the respondent can retry.

```ts
import { mount } from '@nejcm/surveysmith-dom';
import '@nejcm/surveysmith-dom/styles.css';

const questions = [{ id: 'again', type: 'boolean' as const, title: 'Would you visit again?', required: true }];
mount(
  document.getElementById('survey')!,
  { schemaVersion: 1, id: 'visit', title: 'Your visit', sections: [{ id: 'main', questions }] },
  { onSubmit: ({ answers }) => console.log(answers) },
);
```

For React, render this component in your app.

```tsx
import { Survey } from '@nejcm/surveysmith-react';
import '@nejcm/surveysmith-react/styles.css';

export function Visit() {
  const questions = [{ id: 'again', type: 'boolean' as const, title: 'Would you visit again?', required: true }];
  return (
    <Survey
      definition={{ schemaVersion: 1, id: 'visit', title: 'Your visit', sections: [{ id: 'main', questions }] }}
      onSubmit={({ answers }) => console.log(answers)}
    />
  );
}
```

For larger surveys, [write YAML](docs/authoring.md), run `surveysmith validate survey.yaml --out survey.json`, then pass the compiled object as the definition. See the [CLI](docs/cli.md), [React guide](docs/react.md) and the [live interactive demo](https://nejcm.github.io/surveysmith/quick-start.html#mount-the-form).

**Custom questions** can share a page with built-ins. Define a type with `defineQuestionType` in core. Pass `types: [tag]` and `renderers: { tag: renderTag }` to `mount`, or use `<Survey definition={definition} types={[tag]} renderers={{ tag: Tag }} onSubmit={save} />`. Register the same validator on the server. Use a programmatic definition because the v1 schema and CLI accept only built-ins. See the [working example](site/custom.md), [source](site/custom.tsx) and [headless API](docs/spec.md#core-state-and-events).

### From a checkout

Run `bun install --frozen-lockfile` and `bun run build` at the repository root. Use `bun packages/cli/dist/cli.js` in place of `surveysmith`, for example `bun packages/cli/dist/cli.js validate site/survey.json --json`.

The root has no `@nejcm/surveysmith-*` aliases. For a scratch file at the root, import `./packages/core/dist/index.js` or `./packages/dom/dist/index.js` and the corresponding CSS from `./packages/dom/dist/styles.css` (or `./packages/dom/dist/themes/aurora.css` after it for Aurora). To use the package imports above unchanged, put the file under `site/` where Bun and TypeScript read [the local path mappings](site/tsconfig.json). Run `bun run site` to build the docs and demos in `build/site/`.

## Why surveysmith (and when not to use it)

Use surveysmith when you want surveys authored as reviewed YAML or JSON in Git (by humans or coding agents), validated against a JSON Schema with stable CLI diagnostics, rendered with accessible zero-dependency DOM or React adapters, and rechecked on your own server before writing to your own database.

Skip it if you want a visual drag-and-drop form builder for non-developers, turnkey hosted response storage, or built-in reporting dashboards and team admin UI — hosted or all-in-one suites such as SurveyJS or Formbricks fit those workflows better.

## Agent-first

A survey is a config file, and the tooling is built for an agent to write, validate and wire it. Paste a prompt like this into your coding agent:

> Read https://nejcm.github.io/surveysmith/llms.txt. Create a surveysmith survey that asks our event attendees about the venue, the talks and the food. Validate and lint it until both pass, then mount it with the DOM adapter and add a submit endpoint.

- Point your coding agent at [llms.txt](llms.txt) or the [survey-setup skill](.claude/skills/survey-setup/SKILL.md) (for Claude Code, copy it into `.claude/skills/`). They link the schema, authoring loop and examples.
- `surveysmith validate` and `surveysmith lint` print stable codes, paths and hints, so the agent can fix and repeat until validation exits clean.
- To go live, the agent can follow the [sample Worker deploy steps](examples/sample-survey/README.md#deploy): create the D1 database, apply migrations, set secrets and run `wrangler deploy`. The submit handler is Fetch-standard, so it also fits other runtimes.
- `surveysmith prompt survey.yaml --url <url>` prints a prompt for respondents' own agents: answer from local evidence only, ask about opinion questions, and return a `#prefill=` link the human reviews and submits.

## Features

- **15 question types** — single and multi choice (with "Other" and exclusive options), grid, agree scale, short and long text, info blocks, dropdown, number, boolean, NPS, rating, date, slider and ranking.
- **Branching and endings** — `visibleIf` conditions on sections and questions, forward-only `next` jumps, `complete` and `screen-out` endings, and optional pagination by section or question.
- **Headless core** — the same state machine runs in the browser, in React and on the server; submissions are revalidated against visibility and answer rules, with answers to hidden questions rejected.
- **DOM and React adapters** — accessible WCAG 2.2 AA markup, keyboard and screen-reader support, error summaries and focus handling, SSR and hydration for React.
- **Server handler and guards** — Fetch-standard submit endpoint with definition-hash checks, body limits, honeypot, minimum time, Turnstile and rate-limit hooks.
- **CLI authoring and results** — `validate`, `lint`, `prompt` and CSV `export`, with stable error codes, paths and hints.
- **Agent workflow** — `llms.txt`, a `survey-setup` skill and respondent prompts that produce reviewable `#prefill=` links.
- **Custom question types** — extend core with validators and register matching DOM or React renderers.
- **Styling and flexibility** — two built-in themes (the default and Aurora), easy customization through CSS variables or your own theme file, stable selectors, an unstyled mode, locale maps for content, hidden query-string fields, an exit-transition hook and opt-in draft restore after reload.
- **Small and self-contained** — zero runtime dependencies in `core`, `dom`, `server` and `react`, no hosted service and no storage lock-in.

## Documentation

- [Authoring surveys](docs/authoring.md) — house rules, authoring loop, error codes and fixes
- [Configuration](site/config.md) — 15 question types, branches and pagination
- [CLI](docs/cli.md) — validate, lint, export and prompt
- [React](docs/react.md) — component, hook, SSR and hydration
- [Server](docs/server.md) — Fetch submit handler, guards and Workers deployment
- [Styling](site/styling.md) — default and Aurora themes, customizing with CSS variables, writing your own theme, cascade layers and stable selectors
- [Custom types](site/custom.md) — `defineQuestionType` and renderers
- [Specification](docs/spec.md) — conditions, prefill, validation and CSV
- [Agent index](llms.txt) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [MIT + NO CLAUDE License (MITNC-1.0)](LICENSE)

## Styling and browsers

Both adapters export `SV_CLASS` (e.g. `root` → `sv-root`) and `SV_ATTR` (e.g. `id` → `data-sv-id`). Two built-in themes ship: the default (zinc surfaces, ink buttons, indigo selection/focus, automatic dark mode) in `styles.css`, and Aurora (warm neutral surfaces, layered borders and shadows, pill-shaped buttons with indigo primary actions, automatic dark mode) in `themes/aurora.css`, imported after the default. Both use cascade layers `sv.base` and `sv.theme`. Theming is easy to customize: override a few CSS variables such as `--sv-color-accent`, `--sv-font-family`, `--sv-space-4` or `--sv-radius` on `.sv-root` in unlayered CSS, write your own theme file in the `sv.theme` layer on top of the default stylesheet, or omit the stylesheet entirely and set `unstyled`. See [styling](site/styling.md) for the full variable list and a theme template.

Target modern browsers with Web Crypto (HTTPS or localhost). Playwright tests Chromium and WebKit, including 320 px widths. Physical iOS Safari and Android Chrome checks remain manual.

## Packages

Minified gzip sizes in KiB from `bun run size`, with peers and CLI dependencies external. The `agent` and `adapter` subpaths share code with core, and `@nejcm/surveysmith-dom` and `@nejcm/surveysmith-react` import `@nejcm/surveysmith-core/adapter` (bundled with core: `dom+core` is 23.34 KiB, `react+core` is 24.25 KiB).

| Entry                             | Purpose                                   |   KiB |
| --------------------------------- | ----------------------------------------- | ----: |
| `@nejcm/surveysmith-core`         | State, navigation, validation and hashing |  9.63 |
| `@nejcm/surveysmith-core/adapter` | Adapter-author helpers                    |  5.45 |
| `@nejcm/surveysmith-core/agent`   | Respondent prompts and prefill links      | 10.59 |
| `@nejcm/surveysmith-dom`          | Browser renderer                          | 10.09 |
| `@nejcm/surveysmith-react`        | React 19 component and hook               | 11.57 |
| `@nejcm/surveysmith-server`       | Fetch handler and guards                  |  4.78 |
| `@nejcm/surveysmith-cli`          | Validate, lint, export and prompt         | 12.09 |

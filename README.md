# surveysmith

Define accessible surveys in YAML 1.2 or JSON. The same headless state machine drives DOM and React forms, follows conditional branches, and rechecks submissions on the server. You choose where to store responses. No hosted service required.

[Documentation](https://nejcm.github.io/surveysmith/) (pending Pages enablement) · [Quick start](site/quick-start.md) · [Configuration](site/config.md) · [Schema](schema/v1.json) · [Behavior and error codes](docs/spec.md) · [Sample Worker + D1](examples/sample-survey/README.md)

## Install

ES modules, Node 22+ or Bun 1.4.5. These packages are awaiting their [first npm release](docs/release.md). After publication, run `npm install @surveysmith/core @surveysmith/dom` or `npm install @surveysmith/core @surveysmith/react react@19 react-dom@19`. Add `@surveysmith/cli` as a dev dependency for YAML authoring. For TypeScript with React 19, add `npm install -D @types/react@19 @types/react-dom@19`.

### From a checkout

Run `bun install --frozen-lockfile` and `bun run build` at the repository root. Use `bun packages/cli/dist/cli.js` in place of `surveysmith`, for example `bun packages/cli/dist/cli.js validate site/survey.json --json`.

The root has no `@surveysmith/*` aliases. For a scratch file at the root, import `./packages/core/dist/index.js` or `./packages/dom/dist/index.js` and the corresponding CSS from `./packages/dom/dist/styles.css`. To use the package imports below unchanged, put the file under `site/` where Bun and TypeScript read [the local path mappings](site/tsconfig.json). Run `bun run site` to build the docs and demos in `build/site/`.

## Quick start

Choose one adapter in a browser project with CSS imports. For DOM, put `<div id="survey"></div>` in the page. Both examples keep answers local. Replace the callback with an awaited POST to a [server handler](docs/server.md) and throw on failure so the respondent can retry.

```ts
import { mount } from '@surveysmith/dom';
import '@surveysmith/dom/styles.css';

const questions = [{ id: 'again', type: 'boolean' as const, title: 'Would you visit again?', required: true }];
mount(
  document.getElementById('survey')!,
  { schemaVersion: 1, id: 'visit', title: 'Your visit', sections: [{ id: 'main', questions }] },
  { onSubmit: ({ answers }) => console.log(answers) },
);
```

For React, render this component in your app.

```tsx
import { Survey } from '@surveysmith/react';
import '@surveysmith/react/styles.css';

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

For larger surveys, [write YAML](docs/authoring.md), run `surveysmith validate survey.yaml --out survey.json`, then pass the compiled object as the definition. See the [CLI](docs/cli.md) and [React guide](docs/react.md).

**Custom questions** can share a page with built-ins. Define a type with `defineQuestionType` in core. Pass `types: [tag]` and `renderers: { tag: renderTag }` to `mount`, or use `<Survey definition={definition} types={[tag]} renderers={{ tag: Tag }} onSubmit={save} />`. Register the same validator on the server. Use a programmatic definition because the v1 schema and CLI accept only built-ins. See the [working example](site/custom.md), [source](site/custom.tsx) and [headless API](docs/spec.md#core-state-and-events).

## Styling and browsers

Both adapters export `SV_CLASS` (e.g. `root` → `sv-root`) and `SV_ATTR` (e.g. `id` → `data-sv-id`). The optional stylesheet uses cascade layers `sv.base` and `sv.theme`. Override `--sv-color-accent`, `--sv-font-family`, `--sv-space-4` or `--sv-radius` on `.sv-root` in unlayered CSS, or omit the import for your own theme. See [styling](site/styling.md).

Target modern browsers with Web Crypto (HTTPS or localhost). Playwright tests Chromium and WebKit, including 320 px widths. Physical iOS Safari and Android Chrome checks remain manual.

## Packages

Minified gzip sizes in KiB from `bun run size`, with peers and CLI dependencies external. The agent subpath is an alternate entry and shares code with core.

| Entry                     | Purpose                                   |   KiB |
| ------------------------- | ----------------------------------------- | ----: |
| `@surveysmith/core`       | State, navigation, validation and hashing |  9.74 |
| `@surveysmith/core/agent` | Respondent prompts and prefill links      | 10.42 |
| `@surveysmith/dom`        | Browser renderer                          | 12.99 |
| `@surveysmith/react`      | React 19 component and hook               | 13.71 |
| `@surveysmith/server`     | Fetch handler and guards                  |  3.70 |
| `@surveysmith/cli`        | Validate, lint, export and prompt         | 12.01 |

[Design plan](docs/library-plan.md) · [MIT license](LICENSE)

# Quick start

Use a browser bundler with JSON and CSS imports. Install `@nejcm/surveysmith-core` and `@nejcm/surveysmith-dom` together (`npm install @nejcm/surveysmith-core @nejcm/surveysmith-dom`), or follow the [React setup](react.md). In a repository checkout, run `bun install --frozen-lockfile` and `bun run site`, then serve `build/site/` on localhost.

In the checkout, put scratch files in `site/` so Bun and TypeScript resolve package imports through `site/tsconfig.json`. A file at the repository root can instead import `./packages/dom/dist/index.js` and `./packages/dom/dist/styles.css` directly.

## Mount the form

Save [survey.json](survey.json) beside your entry point. Add `<div id="demo"></div><output id="receipt"></output>` to your HTML. Import `@nejcm/surveysmith-dom/styles.css` for the default [theme](styling.md), or import `@nejcm/surveysmith-dom/themes/aurora.css` after it for the [Aurora theme](styling.md#aurora-theme). Run this TypeScript after the elements exist.

[View source](demo.ts)

<div id="demo"></div>
<output id="receipt"></output>

The local callback displays the payload's answers. In production, POST the **whole submission** as JSON to your [handler](server.md) and throw on non-2xx. Use HTTPS for definition hashing. Call `destroy()` on the returned mount when removing it.

### Keep answers on reload

Pass `draft: () => sessionStorage` to `mount` to restore answers and the current page after a reload in the same tab. The entry is removed once `onSubmit` resolves. Drafts are off by default and stored as plain text on the device. Prefer `sessionStorage`; `localStorage` keeps drafts after the tab closes, is shared by every tab and account on the browser profile, and needs a per-account key wrapper on shared devices. To start over, call `destroy()`, remove the `surveysmith:draft:<survey id>` entry, then mount again; destroying first stops the old mount from writing the draft back.

## Start from YAML

Install `@nejcm/surveysmith-cli` as a dev dependency (`npm install -D @nejcm/surveysmith-cli`), or in a checkout invoke it from the root as `bun packages/cli/dist/cli.js`. Save this as `survey.yaml` and run `surveysmith validate survey.yaml --out survey.json`. The CLI checks the schema and branching rules. The TypeScript assertion above assumes validated input.

```yaml
schemaVersion: 1
id: visit
title: 'Your visit'
sections:
  - id: main
    questions:
      - id: again
        type: boolean
        title: 'Would you visit again?'
        required: true
```

Next, [add a conditional question](config.md#example).

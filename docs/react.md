# React adapter

`@nejcm/surveysmith-react` renders the same accessible markup and behavior as `@nejcm/surveysmith-dom` from a headless `@nejcm/surveysmith-core` survey. It supports all 15 question types: `single`, `multi`, `grid`, `agree`, `text`, `longtext`, `info`, `dropdown`, `number`, `boolean`, `nps`, `rating`, `date`, `slider` and `ranking`.

The package has an empty `dependencies` field and peers on `@nejcm/surveysmith-core` and React. Two built-in themes ship, both copied at build time from the DOM adapter and neither loaded automatically: the default in `styles.css` (zinc surfaces, ink buttons, indigo selection/focus) and Aurora in `themes/aurora.css` (warm neutral surfaces, layered borders and shadows, pill-shaped buttons with indigo primary actions), imported after the default. Both follow the system light or dark preference.

For TypeScript with React 19, install `@types/react@19` and `@types/react-dom@19` as dev dependencies. The latter supplies declarations for `react-dom/client` and `react-dom/server`.

For a [custom question](../site/custom.md), pass `types={[tag]}` and `renderers={{ tag: Tag }}` to `<Survey>`. The component renders alongside built-ins. Both registrations are required even for hidden questions. Use [`useSurvey`](#usesurvey) if you want to build the whole view yourself.

## `<Survey>`

```tsx
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { Survey } from '@nejcm/surveysmith-react';
import '@nejcm/surveysmith-react/styles.css';
import definition from './survey.json';

export function SurveyPage() {
  return (
    <Survey
      definition={definition as SurveyDefinition}
      onSubmit={async (submission) => {
        const response = await fetch('/api/submit', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(submission),
        });
        if (!response.ok) throw new Error('Submission failed');
      }}
    />
  );
}
```

Props:

- `definition: SurveyDefinition` (required).
- `options?: SurveyOptions`: initial core options (`answers`, `prefilled`, `hidden`, `locale`, `types`, `seed`, ...). The initial options are read when the prepared survey is created.
- `onSubmit?: (submission: Submission) => void | Promise<void>`: called once on the last page after `hashDefinition` and `validateSubmission` pass. A missing `onSubmit` still renders the ending screen.
- `definitionHash?: string`: supply a precomputed hash instead of computing it on submit.
- `locale?: string`: locale for localized text maps.
- `unstyled?: boolean`: adds `sv-unstyled` and skips motion CSS.
- `prefill?: string`: explicit prefill fragment (`#prefill=...`). Without it, `location.hash` is read once after hydration; explicit prefill is parsed synchronously for deterministic SSR.
- `hidden?: HiddenValues`: explicit hidden field values. Query-string hidden fields are read once after hydration together with this prop.
- `types?: readonly QuestionType[]` supplies validators for prefill, survey creation and submission validation. This prop takes precedence over `options.types`.
- `renderers?: Readonly<Record<string, Renderer>>` maps custom type names to components for this survey. Built-in names are reserved. Each component receives `RendererContext` with `question`, `value`, `setAnswer`, `errors`, `prefilled` and `controlProps`. Spread `controlProps` onto the focusable input, read `value` and call `setAnswer(nextValue)` on change. Define components outside render so React can preserve focus.
- `onExit?: (el: HTMLElement, context: ExitContext) => Promise<void>`: exit transition hook. The answer is committed before `onExit` is called; the promise is bounded by `exitTimeoutMs` (default `1500` ms), a rejected or synchronous throw is treated as resolved, reduced motion skips the hook and uses the CSS fade, and the header shows a `Skip animations` checkbox. During an exit the leaving page is `inert` and `aria-hidden`, clicks and key presses skip, and Back cancels a forward in-progress exit.
- `exitTimeoutMs?: number`.
- `onSurvey?: (survey: Survey) => void`: called once when the core survey instance is created (and again if the prepared survey is recreated after hydration/prefill props change). Useful for reading state or subscribing to core events.
- `draft?: () => DraftStorage`: opt-in [draft persistence](spec.md#drafts), off when absent. Pass `() => sessionStorage` (recommended) or `() => localStorage`. See [Drafts](#drafts).

Changing the definition's canonical content resets the survey synchronously with a fresh core state. A structurally identical cloned definition (including key order changes or a root `$schema`) preserves the survey and its answers. Unrelated parent re-renders and inline `options` object identities do not reset an in-progress survey or wipe answers.

## Drafts

Pass `draft={() => sessionStorage}` to keep answers, hidden values, the shuffle seed and the current page in the `surveysmith:draft:<survey id>` entry and restore them after a reload. Render never calls the getter, so server markup and the first client render are always the fresh first page. The entry is read in the post-hydration effect, which recreates the prepared survey once before the respondent can interact (so `onSurvey` is called again) and replays to the saved page. Saved answers override `options.answers` key by key, and an explicit `options.seed` wins over the saved seed. A changed definition or a different hidden value discards the entry. Every state change while in progress is saved; the entry is removed once `onSubmit` resolves, and a failed submit keeps it on the last page. Unmounting stops saving and keeps the entry. Under `StrictMode` the entry is opened once and the duplicate subscribe is harmless.

Drafts are stored as plain text on the device. `sessionStorage` survives a reload in the same tab and is cleared when the tab closes. `localStorage` is shared by every tab and account on the browser profile, and the last writer wins; on shared devices pass a wrapper that namespaces keys per account. To start over, remove the entry and change the component's `key`.

`useSurvey` has no `draft` option. To add drafts to a headless view, call `openDraft(definition, () => sessionStorage, hidden, seed)` from `@nejcm/surveysmith-core/adapter` in an effect (never during render), and when it returns a draft, mount the component that calls `useSurvey(definition, { answers: draft.answers, hidden: draft.hidden, seed: draft.seed })`. In that component's effect call `draft.resume(survey)` before `survey.subscribe(draft.save)` and return the unsubscribe; resuming first keeps the replay from saving intermediate pages, and `resume` does nothing once on the saved page, so `StrictMode`'s second run is harmless. Because the hook creates the survey during render, the first paint shows the first page until the effect replays; `<Survey draft>` avoids that by resuming before its runtime renders. The spec's rule that `resume` runs before any subscriber is relaxed here only for the hook's own store subscription, which just re-renders; attach `survey.on` listeners after `resume` so they miss the replayed `step-changed` events. Call `draft.clear()` after the submission is stored. `openDraft` returns `null` when storage is unavailable; render without drafts then.

## `useSurvey`

```tsx
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { useSurvey } from '@nejcm/surveysmith-react';

export function CustomForm({ definition }: { definition: SurveyDefinition }) {
  const { survey, state } = useSurvey(definition, { seed: 'demo' });
  return (
    <div>
      <p>
        Page {state.progress.currentPage} of {state.progress.totalPages}
      </p>
      <button type="button" onClick={() => survey.next()}>
        Next
      </button>
    </div>
  );
}
```

`useSurvey(definition, options)` creates one core survey and subscribes with `useSyncExternalStore`. It returns `{ survey, state }`; `state` is the stable core snapshot and is safe to read during server rendering. Like `<Survey>`, it resets when the canonical definition content changes and preserves state for structurally identical clones. It never touches `window` or `document` during render, so `renderToString` works for every valid fixture, schema-only fixture and sample survey, and it is safe under `StrictMode`.

## Renderer helpers

`rendererFor(type: string)` looks up a built-in component in `QUESTION_RENDERERS` and returns `undefined` for an unknown type. The components expect a question, a heading level and a render context with the adapter's event handlers. Pass custom components through the `renderers` prop. This lookup only contains built-ins.

Custom views can call `errorMessage(issue)` for English built-in messages. For `submission/invalid-value` it returns “Enter a valid answer.” even when the issue has custom text. Show the validator's `issue.message` directly for that case. See the [public rendering helpers](spec.md#rendering-helpers) for signatures.

## Server rendering and hydration

`renderToString(createElement(Survey, { definition }))` works without `window` or `document`. Pass `prefill` and `hidden` props when the server already knows them to keep the server markup deterministic; otherwise `location.hash` and query-string hidden fields are applied once in a post-hydration effect without a hydration mismatch. Use the same tree for `hydrateRoot` on the client.

```tsx
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { Survey, type SurveyProps } from '@nejcm/surveysmith-react';

export function render(props: SurveyProps) {
  return renderToString(createElement(Survey, props));
}

export function hydrate(container: Element, props: SurveyProps) {
  return hydrateRoot(container, createElement(Survey, props));
}
```

For `<textarea>` controls, React's SSR markup carries the value as text content while `@nejcm/surveysmith-dom` sets the live value property; the live `.value`, classes, attributes, ARIA wiring and `data-sv-*` markers are identical. StrictMode double-invokes effects in development, but navigation, `onExit` and `onSubmit` each fire once. With `draft`, storage is read only in the post-hydration effect, so the server markup and hydration never depend on it.

## Prefill, hidden fields and errors

Prefill accepts the same `#prefill=` fragment format as the other adapters (`parsePrefill` validates the payload). Prefilled values are marked with `data-sv-prefilled`, the prefilled note is shown, and the notices report the prefilled count and rejected count. Hidden fields come from the definition query string and/or the `hidden` prop; page-supplied values win.

`number` and `date` use live DOM validity checks (`validity.badInput`): on Next/Submit, partial dates, exponent text and unparseable numbers are passed to `survey.next({ blocked })`, so blocked and sibling page errors land in `state.errors` and notify `subscribe` listeners while surfacing normal inline and error-summary errors without running `onExit`. Bad inputs are never written into core answers or events and preserve the raw DOM input while invalid. Editing clears displayed errors locally without mutating core answers until the next `setAnswer` or navigation, and programmatic `setAnswer` replaces the DOM value. Number inputs use `step="any"` when no step is defined, an appropriate `inputmode`, and blur on wheel while focused.

`ranking` renders an ordered list with `Move up` and `Move down` buttons. Boundary buttons are focusable with `aria-disabled="true"` and activation is a no-op; moving keeps focus on the moved item's same button and announces `Item "<label>" moved to position K of N` in a live region that resets on Back/Next, visibility changes, external `setAnswer`, and unmount.

## Accessibility and tests

The markup contract is shared with the DOM adapter: the same stable classes (`SV_CLASS`), data attributes (`SV_ATTR`), required markers, fieldset/legend radio groups, error summary links, focus behavior, ending screens and progress status regions. `packages/react/test/markup-compare.test.ts` compares the class and attribute snapshot against `@nejcm/surveysmith-dom` for every valid fixture, schema-only fixture and the sample survey across untouched, answered, errors, prefilled, exit, ending, ranking-moved and bad-input states. The shared Playwright and axe suite also runs against React fixture pages across Chromium and WebKit at 320 px, 375 px, desktop and 200% zoom; the DOM adapter patch-internals tests for host-injected nodes stay DOM-only.

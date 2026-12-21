# React

Install React 19, React DOM 19, `@nejcm/surveysmith-core` and `@nejcm/surveysmith-react`. For TypeScript add `@types/react@19` and `@types/react-dom@19` as dev dependencies. Save [survey.json](survey.json) beside your component. The CSS import is optional; two themes ship, the default in `styles.css` and Aurora in `themes/aurora.css` (import it after the default).

```tsx
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { Survey } from '@nejcm/surveysmith-react';
import '@nejcm/surveysmith-react/styles.css';
import definition from './survey.json';

export function Visit() {
  return <Survey definition={definition as SurveyDefinition} onSubmit={({ answers }) => console.log(answers)} />;
}
```

The example logs locally. For remote storage, await your [submit endpoint](server.md) and throw if it rejects the response. Changing definition content starts a new survey. Recreating an identical definition keeps the answers.

## Keep answers on reload

Pass `draft={() => sessionStorage}` to restore answers and the current page after a reload in the same tab. The entry is read after hydration, so server rendering never touches storage, and it is removed once `onSubmit` resolves. Drafts are off by default and stored as plain text on the device. Prefer `sessionStorage`; `localStorage` keeps drafts after the tab closes, is shared by every tab and account on the browser profile, and needs a per-account key wrapper on shared devices. To start over, remove the `surveysmith:draft:<survey id>` entry and change the component's `key`.

## Server rendering

Pass the same `prefill` fragment and `hidden` values on both sides for deterministic hydration. Otherwise the browser reads them after hydration. Pass `types` and `renderers` to add a [custom control](custom.md). Use `useSurvey(definition, options)` for a fully headless view, with a subscribed state snapshot and the core survey instance.

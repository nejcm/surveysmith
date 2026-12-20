# React

Install React 19, React DOM 19, `@surveysmith/core` and `@surveysmith/react`. For TypeScript add `@types/react@19` and `@types/react-dom@19` as dev dependencies. Save [survey.json](survey.json) beside your component. The CSS import is optional; two themes ship, the default in `styles.css` and Aurora in `themes/aurora.css` (import it after the default).

```tsx
import type { SurveyDefinition } from '@surveysmith/core';
import { Survey } from '@surveysmith/react';
import '@surveysmith/react/styles.css';
import definition from './survey.json';

export function Visit() {
  return <Survey definition={definition as SurveyDefinition} onSubmit={({ answers }) => console.log(answers)} />;
}
```

The example logs locally. For remote storage, await your [submit endpoint](server.md) and throw if it rejects the response. Changing definition content starts a new survey. Recreating an identical definition keeps the answers.

## Server rendering

Pass the same `prefill` fragment and `hidden` values on both sides for deterministic hydration. Otherwise the browser reads them after hydration. Pass `types` and `renderers` to add a [custom control](custom.md). Use `useSurvey(definition, options)` for a fully headless view, with a subscribed state snapshot and the core survey instance.

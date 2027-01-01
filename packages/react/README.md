# @nejcm/surveysmith-react

Accessible React 19 `<Survey>` component, `useSurvey` hook and themes for [surveysmith](https://nejcm.github.io/surveysmith/) surveys. Supports SSR and hydration with zero runtime dependencies beyond its peers.

## Install

```sh
npm install @nejcm/surveysmith-core @nejcm/surveysmith-react react@19 react-dom@19
```

## Usage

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

For the Aurora theme, also import `@nejcm/surveysmith-react/themes/aurora.css` after `styles.css`.

## Documentation

- [React guide](https://nejcm.github.io/surveysmith/react.html)
- [Styling and themes](https://nejcm.github.io/surveysmith/styling.html)
- [Custom question types](https://nejcm.github.io/surveysmith/custom.html)
- [Repository](https://github.com/nejcm/surveysmith)

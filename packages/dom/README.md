# @nejcm/surveysmith-dom

Zero-dependency, accessible DOM renderer and themes for [surveysmith](https://nejcm.github.io/surveysmith/) surveys. Use it with plain JavaScript (no framework needed), or use `@nejcm/surveysmith-react` for easier integration in React apps.

## Install

```sh
npm install @nejcm/surveysmith-core @nejcm/surveysmith-dom
```

## Usage

```ts
import { mount } from '@nejcm/surveysmith-dom';
import '@nejcm/surveysmith-dom/styles.css';

const questions = [{ id: 'again', type: 'boolean' as const, title: 'Would you visit again?', required: true }];
const form = mount(
  document.getElementById('survey')!,
  { schemaVersion: 1, id: 'visit', title: 'Your visit', sections: [{ id: 'main', questions }] },
  { onSubmit: ({ answers }) => console.log(answers) },
);
```

For the Aurora theme, also import `@nejcm/surveysmith-dom/themes/aurora.css` after `styles.css`.

## Documentation

- [Quick start](https://nejcm.github.io/surveysmith/quick-start.html)
- [Styling and themes](https://nejcm.github.io/surveysmith/styling.html)
- [Custom question types](https://nejcm.github.io/surveysmith/custom.html)
- [Repository](https://github.com/nejcm/surveysmith)

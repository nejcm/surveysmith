# @nejcm/surveysmith-core

Headless state machine, branching engine, submission validator and prefill helpers for [surveysmith](https://nejcm.github.io/surveysmith/) surveys. Zero runtime dependencies.

## Install

```sh
npm install @nejcm/surveysmith-core
```

## Usage

```ts
import { createSurvey, hashDefinition, validateSubmission } from '@nejcm/surveysmith-core';

const definition = {
  schemaVersion: 1 as const,
  id: 'visit',
  title: 'Your visit',
  sections: [
    {
      id: 'main',
      questions: [{ id: 'again', type: 'boolean' as const, title: 'Would you visit again?', required: true }],
    },
  ],
};

const survey = createSurvey(definition);
survey.setAnswer('again', true);
survey.next();

const submission = survey.toSubmission(await hashDefinition(definition));
const result = validateSubmission(definition, submission);
```

Subpath exports: `@nejcm/surveysmith-core/validate`, `@nejcm/surveysmith-core/agent` (respondent prompts and `#prefill=` links), and `@nejcm/surveysmith-core/adapter` (adapter-author helpers).

## Documentation

- [Docs and live demos](https://nejcm.github.io/surveysmith/)
- [Configuration](https://nejcm.github.io/surveysmith/config.html)
- [Specification](https://github.com/nejcm/surveysmith/blob/main/docs/spec.md)
- [Repository](https://github.com/nejcm/surveysmith)

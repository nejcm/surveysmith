# @nejcm/surveysmith-server

Fetch-standard submit handler and abuse guards (`honeypot`, `minTime`, `rateLimit`, `submissionLimit`, `turnstile`) for [surveysmith](https://nejcm.github.io/surveysmith/) surveys. Zero runtime dependencies.

## Install

```sh
npm install @nejcm/surveysmith-core @nejcm/surveysmith-server
```

## Usage

```ts
import type { Submission, SurveyDefinition } from '@nejcm/surveysmith-core';
import { createSubmitHandler, honeypot } from '@nejcm/surveysmith-server';

export function endpoint(definition: SurveyDefinition, save: (value: Submission) => Promise<void>) {
  return createSubmitHandler(definition, {
    guards: [honeypot()],
    onSubmit: save,
  });
}
```

## Documentation

- [Server and guards](https://nejcm.github.io/surveysmith/server.html)
- [Full server reference and Cloudflare Worker deploy](https://github.com/nejcm/surveysmith/blob/main/docs/server.md)
- [Repository](https://github.com/nejcm/surveysmith)

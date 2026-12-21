# Server and guards

Use the same validated [survey.json](survey.json) on both sides. Route POST requests to the returned Fetch handler. Supply a storage callback that persists the clean submission and rejects on failure.

```ts
import type { Submission, SurveyDefinition } from '@nejcm/surveysmith-core';
import { createSubmitHandler, honeypot } from '@nejcm/surveysmith-server';
import definition from './survey.json';

export function endpoint(save: (value: Submission) => Promise<void>) {
  return createSubmitHandler(definition as SurveyDefinition, {
    guards: [honeypot()],
    onSubmit: save,
  });
}
```

Send the full submission with `Content-Type: application/json`. The handler caps the body at 256 KiB by default, checks the definition hash and recomputes visibility and answer validity before running guards. HTTP 409 means the survey changed. Reload before retrying. HTTP 400 can indicate invalid answers or a rejected guard. HTTP 429 supplies `Retry-After`.

## Guard inputs

- **honeypot** reads `meta.client.honeypot`. Add a hidden trap input and copy its value into the body. A missing field passes.
- **minTime** checks `meta.startToken`. Issue it server-side with `issueStartToken(secret)` when serving the page. Reuse the secret only on the server.
- **rateLimit** needs a limiter with a `limit({ key })` method. The default key is the trimmed `CF-Connecting-IP` header; requests without it share one `"anonymous"` key. Off Cloudflare, pass a `key` function that reads a trusted source.
- **submissionLimit** accepts at most `N` submissions per respondent network for each survey, forever (`limit: '1'`) or per window (`limit: '1/1800'`); `'unlimited'` turns it off. It stores only an HMAC of the survey id and the IPv4 address or IPv6 `/64` in a `SubmissionLimitStore` you supply (`createMemorySubmissionLimitStore()` for development). A missing client address fails closed with `500`. Put it last, after `turnstile`.
- **turnstile** verifies `meta.client["cf-turnstile-response"]` with Cloudflare. Render the widget yourself and keep the verification secret on the server.

Guards run in order. Strip guard fields before storage when unnecessary. Apply platform limits separately for malformed traffic.

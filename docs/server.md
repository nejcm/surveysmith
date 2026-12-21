# Server handler and guards

`@surveysmith/server` is the Fetch-standard submission endpoint for surveys built with `@surveysmith/core`. It has no runtime dependencies (`@surveysmith/core` is a peer dependency) and uses only Fetch, Streams, `TextEncoder`/`TextDecoder`, `AbortController`, and Web Crypto globals. It runs on Bun 1.5.0, Node 22+, and Cloudflare Workers.

## Quick start

```ts
import { createSubmitHandler, honeypot, minTime } from '@surveysmith/server';
import type { Submission, SurveyDefinition } from '@surveysmith/core';

export function endpoint(
  definition: SurveyDefinition,
  secret: string,
  store: (value: Submission, request: Request) => Promise<void>,
) {
  return createSubmitHandler(definition, {
    guards: [honeypot(), minTime({ secret })],
    onSubmit: (submission, { request }) => store(submission, request),
  });
}
```

`createSubmitHandler(definition, options)` returns `(request: Request) => Promise<Response>`.

Options:

| Option           | Default             | Meaning                                                                                                                                                 |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onSubmit`       | required            | Called with the validated `clean` submission and `{ request, now }`. Return nothing for `200 {"ok":true}`, or return a `Response` to send it unchanged. |
| `guards`         | `[]`                | Guards run in order after validation; the first rejection responds and later guards do not run.                                                         |
| `maxBodyBytes`   | `262144` (256 KiB)  | Request body size cap in bytes.                                                                                                                         |
| `maxClientBytes` | core default `4096` | Forwarded to `validateSubmission` for `meta.client`.                                                                                                    |
| `types`          | none                | Custom question types forwarded to `validateSubmission`.                                                                                                |
| `now`            | `Date.now`          | Clock for the submit context and guards; `minTime` uses its own `now` option when set, otherwise this clock.                                            |

## Request pipeline

1. Non-`POST` requests get `405` with `Allow: POST` (`submission/method-not-allowed`, path `""`).
2. A `Content-Type` whose media type is not `application/json` gets `415` (`submission/unsupported-media-type`, path `""`). Parameters such as `; charset=utf-8` are accepted.
3. The body is read from the `Request.body` stream and bytes are counted as they arrive. `Content-Length` is never trusted: missing, smaller, or false values do not bypass the cap. Exceeding `maxBodyBytes` cancels the stream and returns `413` (`submission/body-too-large`, path `""`).
4. Invalid JSON (including an empty body or invalid UTF-8 bytes, decoded with `TextDecoder` in fatal mode) gets `400` (`submission/invalid-json`, path `""`).
5. For a JSON object body, `definitionHash` is compared with `hashDefinition(definition)` (cached per handler after first use). A missing, non-string, or different hash gets `409` (`submission/hash-mismatch`, path `/definitionHash`) before answer validation.
6. `validateSubmission(definition, parsed, { maxClientBytes?, types? })` runs the core gate. Failure returns `400` with `{"ok":false,"issues":[...]}` (plus `"truncated":true` when core truncated at 100 issues). Non-object JSON bodies fall through to core and get `400` `submission/invalid-shape`.
7. Guards run in array order on the clean submission. A guard rejection returns its issue/status/headers; built-in guards use `400`, except `rateLimit` (`429`).
8. `onSubmit(clean, { request, now })` is called. A returned `Response` is sent as-is; otherwise the handler returns `200 {"ok":true}`. Any thrown/rejected `onSubmit` or unexpected error produces `500 {"ok":false,"issues":[{"code":"submission/internal-error",...}]}` with no exception text, stack, secret, or untrusted input in the body or headers.

Generated JSON responses use `content-type: application/json; charset=utf-8` and `cache-control: no-store`. Issues follow the core `Issue` shape `{ code, severity, path, message, hint? }`; their paths are JSON pointers (`""` at the root).

## Status codes

| Status | Code(s)                                                                                                                                                                      | When                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `200`  | -                                                                                                                                                                            | Accepted; `{"ok":true}` or the `Response` returned by `onSubmit`.            |
| `400`  | `submission/invalid-json`, `submission/invalid-shape`, all core `submission/*` validation codes, `submission/honeypot`, `submission/min-time`, `submission/turnstile-failed` | Malformed JSON, invalid/tampered submission, or guard rejection.             |
| `405`  | `submission/method-not-allowed`                                                                                                                                              | Method is not `POST`; includes `Allow: POST`.                                |
| `409`  | `submission/hash-mismatch`                                                                                                                                                   | `definitionHash` missing, malformed, or unequal to the served definition.    |
| `413`  | `submission/body-too-large`                                                                                                                                                  | Streamed body exceeded `maxBodyBytes`.                                       |
| `415`  | `submission/unsupported-media-type`                                                                                                                                          | `Content-Type` is not `application/json`.                                    |
| `429`  | `submission/rate-limited`                                                                                                                                                    | `rateLimit` guard rejected; includes `Retry-After` in seconds.               |
| `500`  | `submission/internal-error`                                                                                                                                                  | Unexpected server error or throwing `onSubmit`; no error detail is returned. |

## Guard inputs

Guard-specific values travel inside the normal submission so the body stays a valid core submission:

- `meta.startToken` (string): signed page-serve timestamp for `minTime`.
- `meta.client` (object, capped at 4096 bytes): page-supplied values. `honeypot` reads `meta.client.honeypot` by default; `turnstile` reads `meta.client["cf-turnstile-response"]` by default.

`meta.client` is part of the clean submission passed to `onSubmit`; strip guard fields there if you do not want to store them.

## Guards

A guard is `{ name: string, check(context): GuardResult | Promise<GuardResult> }`, where `context` is `{ request, submission, now }` and a result is `{ ok: true }` or `{ ok: false, issue, status?, headers? }`. `status` defaults to `400`; built-in rejections use fixed, untrusted-input-free messages.

### `honeypot(options?)`

```ts
import { honeypot } from '@surveysmith/server';

honeypot({ field: 'honeypot' });
```

Reads `meta.client[field]`. Missing, `null`, or `""` accepts. Any other value (non-empty/whitespace string, number, array, object) rejects with `400` `submission/honeypot` at `""`. Render a hidden input in the page (not via the library) and copy its value into `meta.client[field]` in the submit request.

### `minTime(options)` and `issueStartToken(secret)`

```ts
import { minTime, issueStartToken } from '@surveysmith/server';

export async function timing(secret: string) {
  return { guard: minTime({ secret, seconds: 3 }), token: await issueStartToken(secret) };
}
```

Token format: `v1.<issuedAtMillis>.<64 lowercase hex HMAC-SHA256>`. The HMAC is computed with Web Crypto over `v1.<issuedAtMillis>` using the UTF-8 secret. Verification recomputes the MAC and compares the 32-byte values with a constant-time XOR accumulation before checking age. The configured minimum accepts `age >= seconds * 1000`; `24 * 60 * 60` seconds (`START_TOKEN_MAX_AGE_SECONDS = 86400`) is the maximum accepted age. Age is `now - issuedAtMillis`.

Flow: the page-serving endpoint calls `await issueStartToken(secret)` and embeds the token in the page; the client sends it as `meta.startToken`. With `createSurvey`, pass it as `startToken` or `toSubmission(hash, { startToken })`; with `mount`, attach it in the `onSubmit` wrapper because `mount` has no start token option yet. A draft resumed after a reload is sent with the reloaded page's fresh token, so submitting within `seconds` of the reload returns `submission/min-time`; retrying after the wait succeeds because the page stays put.

Missing, empty, malformed, forged, wrong-secret, tampered-signature or tampered-timestamp, future (too recent), younger than `seconds`, oversized, and older than 24 hours tokens all return the same `400` `submission/min-time` at `/meta/startToken` (hint tells the respondent to reload). `issueStartToken(secret, 0)` is accepted (timestamp `v1.0.<hmac>`). The secret must be a non-empty string; configuration errors never include its value, and the package performs no logging. Tokens are not single-use: a token remains valid for the whole 24-hour window, so replay protection relies on rate limiting and Turnstile if needed. `minTime` uses its `now` option when supplied, otherwise the handler's `now` clock (default `Date.now`); pass the same timestamp to `issueStartToken(secret, fixedNow)` for deterministic tests.

### `turnstile(options)`

```ts
import { turnstile } from '@surveysmith/server';

export function challenge(secret: string) {
  return turnstile({ secret, field: 'cf-turnstile-response', timeoutMs: 5000 });
}
```

Optional `remoteip(request)` returns an IP string or undefined. To replace the default global fetch, pass `fetch`. Its type `TurnstileFetch` is exported from `@surveysmith/server`. Reads token from `meta.client[field]`; it must be a non-empty string of at most 2048 characters (otherwise rejects without calling siteverify). Sends `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` with `content-type: application/json` and JSON body `{ secret, response }`, adding `remoteip` when the option returns a non-empty string. Accepts only a 2xx response whose JSON is an object with `success === true`; non-2xx response bodies are cancelled and ignored. Non-2xx, invalid/non-object JSON, `success` not `true`, network errors, thrown fetch errors, and timeouts all fail closed with `400` `submission/turnstile-failed` at `""`. The request is bounded by `AbortController` and a timeout race, so a hung fetch rejects even if it ignores the abort signal. No secret, token, Cloudflare error code, or exception text is returned in the response body or headers.

Cloudflare documentation checked 2026-12-19 (`https://developers.cloudflare.com/turnstile/get-started/server-side-validation/`): verified the siteverify URL, `POST` method, JSON/form-encoded request bodies, required `secret` and `response` fields, optional `remoteip` and `idempotency_key`, JSON response `{ success, "error-codes", challenge_ts, hostname, action, cdata, metadata }`, token maximum of 2048 characters, 300-second token validity, single-use intent, timeout guidance, and fail-closed error handling. `idempotency_key` is supported by the API but not sent by this guard. This guard checks only `success`; it does not verify `hostname` or `action`. If one sitekey is shared across hostnames or widgets, validate those fields yourself or use a dedicated sitekey per deployment.

The DOM adapter does not load the widget. The page loads Cloudflare's Turnstile script, renders the widget (which produces the `cf-turnstile-response` field), and copies the token into `meta.client["cf-turnstile-response"]` in the submit request wrapper.

### `rateLimit(options)`

```ts
import { createMemoryRateLimiter, rateLimit } from '@surveysmith/server';

rateLimit({ limiter: createMemoryRateLimiter({ limit: 30 }), retryAfterSeconds: 60 });
```

Calls `await limiter.limit({ key })` and accepts only when the returned object has `success === true`. Rejection returns `429` `submission/rate-limited` at `""` with `Retry-After: <retryAfterSeconds>`. If `limiter.limit()` rejects or throws, the handler fails closed with `500` `submission/internal-error` and no leaked error text; it never falls back to allowing the request.

Key derivation:

- If `key` is a string, that constant key is used (for example a per-route key).
- If `key` is a function, it is called with the `Request`; a throwing key function fails closed with `500` `submission/internal-error`.
- Otherwise the default key is the trimmed `CF-Connecting-IP` header when non-empty, else `"anonymous"`. `X-Forwarded-For` is deliberately ignored: its leftmost entry is client-controlled and append-style reverse proxies do not make the rightmost entry reliable without knowing the trusted proxy chain. `CF-Connecting-IP` is only trustworthy when Cloudflare (or a trusted proxy that overwrites/strips it) sets it; outside such a deployment clients can spoof it, so pass a `key` function derived from trusted server-side/proxy metadata. An empty/non-string function result falls back to `"anonymous"`.

Cloudflare documentation checked 2026-12-19 (`https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/`): verified the Workers Rate Limiting binding exposes `env.BINDING.limit({ key })` taking `{ key: string, delta?: number }` and resolving to `{ success: boolean }`, configured in Wrangler under `ratelimits` with `name`, `namespace_id`, and `simple: { limit, period }` where `period` is `10` or `60` seconds. The binding is approximate, per Cloudflare location, and eventually consistent; use Durable Objects for strict global limits. That shape matches `RateLimiter`; `delta` is not used by this guard.

`createMemoryRateLimiter({ limit, windowMs?, maxKeys?, now? })` is exported for tests and local development. It is a fixed-window in-memory limiter: the first `limit` calls per key in each window succeed, rejected calls do not increment the count, `maxKeys` (default `10000`) evicts the oldest inserted key, `windowMs` defaults to `60000`, and `reset()` clears all windows. It is process-local and lost on restart; use the Cloudflare binding (or a Durable Object) in production.

Because guards run after validation, invalid or hash-mismatched requests do not consume guard rate limits or call siteverify. Put a platform-level rate limit in front of the endpoint if malformed traffic needs limiting too.

## Cloudflare Workers example (not deployed)

A complete, runnable version of this Worker with D1 migrations, an unlinked `contacts` table, the Turnstile test keys, local dump/export/analyze scripts and the Playwright e2e test lives in [examples/sample-survey](../examples/sample-survey/README.md). The snippet below shows the minimal handler shape; the example adds the D1 `responses`/`contacts` split, scrubs the optional contact answer and guard fields before storage, and wires the Workers rate-limit binding as `SUBMIT_RATE_LIMITER`. Public deployment and real Turnstile/Worker secrets are open human gates.

```toml
# wrangler.toml
name = "survey-worker"
main = "src/worker.ts"
compatibility_date = "2026-01-01"

[[d1_databases]]
binding = "DB"
database_name = "survey"
database_id = "replace-me"

[[ratelimits]]
name = "SUBMIT_RATE_LIMITER"
namespace_id = "1001"

[ratelimits.simple]
limit = 30
period = 60
```

```ts
// src/worker.ts
import { createSubmitHandler, honeypot, issueStartToken, minTime, rateLimit, turnstile } from '@surveysmith/server';
import type { Submission, SurveyDefinition } from '@surveysmith/core';
import definition from './survey.json';

interface Env {
  DB: D1Database;
  START_TOKEN_SECRET: string;
  TURNSTILE_SECRET_KEY: string;
  SUBMIT_RATE_LIMITER: { limit(input: { key: string }): Promise<{ success: boolean }> };
  TURNSTILE_SITE_KEY: string;
}

const handlers = new WeakMap<Env, ReturnType<typeof createSubmitHandler>>();

function submitHandler(env: Env) {
  const existing = handlers.get(env);
  if (existing) return existing;
  const handler = createSubmitHandler(definition as SurveyDefinition, {
    guards: [
      honeypot(),
      minTime({ secret: env.START_TOKEN_SECRET }),
      rateLimit({ limiter: env.SUBMIT_RATE_LIMITER }),
      turnstile({ secret: env.TURNSTILE_SECRET_KEY }),
    ],
    async onSubmit(submission: Submission) {
      await env.DB.prepare(
        'INSERT INTO responses (survey_id, definition_hash, outcome, answers, meta) VALUES (?, ?, ?, ?, ?)',
      )
        .bind(
          submission.surveyId,
          submission.definitionHash,
          submission.meta.outcome,
          JSON.stringify(submission.answers),
          JSON.stringify(submission.meta),
        )
        .run();
    },
  });
  handlers.set(env, handler);
  return handler;
}

function inlineJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/submit') return submitHandler(env)(request);
    if (url.pathname === '/') {
      const startToken = await issueStartToken(env.START_TOKEN_SECRET);
      const html = `<!doctype html>
<meta charset="utf-8">
<title>Survey</title>
<div id="survey"></div>
<form id="hp-form" hidden><input id="hp" name="honeypot" tabindex="-1" autocomplete="off"></form>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
<div class="cf-turnstile" data-sitekey="${env.TURNSTILE_SITE_KEY}"></div>
<script type="module">
import { mount } from '/assets/dom.js';
const definition = ${inlineJson(definition)};
const startToken = ${inlineJson(startToken)};
mount(document.getElementById('survey'), definition, {
  async onSubmit(submission) {
    const honeypot = document.getElementById('hp').value;
    const turnstileToken = document.querySelector('[name="cf-turnstile-response"]')?.value ?? '';
    const body = {
      ...submission,
      meta: {
        ...submission.meta,
        startToken,
        client: { ...submission.meta.client, honeypot, 'cf-turnstile-response': turnstileToken },
      },
    };
    const response = await fetch('/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) return;
    const payload = await response.json().catch(() => undefined);
    const code = payload?.issues?.[0]?.code;
    if (response.status === 400) throw new Error(code ?? 'Submission rejected');
    if (response.status === 409) throw new Error('Survey changed; reload');
    if (response.status === 429) throw new Error('Rate limited; retry later');
    throw new Error('Submission failed');
  },
});
</script>`;
      return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8' } });
    }
    return new Response('Not found', { status: 404 });
  },
};
```

`mount` treats a resolved `onSubmit` as success and renders the ending screen, so the example must `await fetch` and throw on every non-2xx; returning the `Response` directly would silently accept 400/409/429/500. `mount` catches the rejection and shows its generic error summary with a `Try again` button; the thrown message is not displayed. Status handling: `400` is a validation or guard rejection (read `issues[0].code` from the JSON body; for `submission/min-time` keep the page and retry, refreshing the start token only if it is older than 24 hours; for `submission/turnstile-failed` call `window.turnstile?.reset()` so retry sends a fresh single-use token); `409` `submission/hash-mismatch` means the definition changed and the respondent must reload the page; `429` `submission/rate-limited` includes `Retry-After` seconds to wait before retrying (the Turnstile token is still unspent because rate limiting runs before it); `5xx` and failed `fetch('/submit')` calls are retryable after `window.turnstile?.reset()`. For custom messages or automatic reload on 409, inspect the status in your own submit wrapper or add a page-level UI around `mount`. The example caches the handler per `env` object in a `WeakMap` so `definitionHash` is reused across requests, and `inlineJson` escapes `<` to `\u003c` so survey text containing `</script>` cannot break out of the inline module script.

The snippet assumes the survey definition JSON and `@surveysmith/dom` bundle are served as static assets and that a D1 `responses` table exists; the full example app is [examples/sample-survey](../examples/sample-survey/README.md). Secrets come from Worker secrets, never client code; only the Turnstile site key is public. Keep siteverify and start-token secrets server-side, and never log them. The worker uses Fetch/WebCrypto globals only and needs no Node compatibility flags beyond a recent compatibility date.

## Testing and Node smoke

`bun test packages/server` covers the gate, body cap (including chunked bodies with no/false `Content-Length`), hash mismatch, malformed JSON, prototype-pollution keys, huge arrays, guards with mocked Turnstile fetch and injectable clocks, and 500 responses without leaked error text. A Node smoke script at `packages/server/test/node-smoke.mjs` imports the built `packages/server/dist/index.js` and exercises one valid and one tampered request with `new Request(...)` under Node (`node packages/server/test/node-smoke.mjs` after `bun run build`). Local Node is v26; Node 22 is exercised in CI.

Bundle budget: `scripts/size.ts` measures the server main entry with `@surveysmith/core` external against a 6 KB gzipped budget. `core`, `dom`, and `server` keep an empty `dependencies` field.

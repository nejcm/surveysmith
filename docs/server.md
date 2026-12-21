# Server handler and guards

`@nejcm/surveysmith-server` is the Fetch-standard submission endpoint for surveys built with `@nejcm/surveysmith-core`. It has no runtime dependencies (`@nejcm/surveysmith-core` is a peer dependency) and uses only Fetch, Streams, `TextEncoder`/`TextDecoder`, `AbortController`, and Web Crypto globals. It runs on Bun 1.5.0, Node 22+, and Cloudflare Workers.

## Quick start

```ts
import { createSubmitHandler, honeypot, minTime } from '@nejcm/surveysmith-server';
import type { Submission, SurveyDefinition } from '@nejcm/surveysmith-core';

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

`honeypot` and `minTime` only stop naive bots. A script can fetch a fresh start token from your page, wait out `seconds`, and reuse the token for 24 hours because tokens are not single-use. For a public endpoint, add a CAPTCHA guard, a rate limit, or both; see [Bot protection layers](#bot-protection-layers).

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
7. Guards run in array order on the clean submission. A guard rejection returns its issue/status/headers; built-in guards use `400`, except `rateLimit` and `submissionLimit` (`429`).
8. `onSubmit(clean, { request, now })` is called. A returned `Response` is sent as-is; otherwise the handler returns `200 {"ok":true}`. Any thrown/rejected `onSubmit` or unexpected error produces `500 {"ok":false,"issues":[{"code":"submission/internal-error",...}]}` with no exception text, stack, secret, or untrusted input in the body or headers.

Generated JSON responses use `content-type: application/json; charset=utf-8` and `cache-control: no-store`. Issues follow the core `Issue` shape `{ code, severity, path, message, hint? }`; their paths are JSON pointers (`""` at the root).

## Status codes

| Status | Code(s)                                                                                                                                                                      | When                                                                          |
| ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `200`  | -                                                                                                                                                                            | Accepted; `{"ok":true}` or the `Response` returned by `onSubmit`.             |
| `400`  | `submission/invalid-json`, `submission/invalid-shape`, all core `submission/*` validation codes, `submission/honeypot`, `submission/min-time`, `submission/turnstile-failed` | Malformed JSON, invalid/tampered submission, or guard rejection.              |
| `405`  | `submission/method-not-allowed`                                                                                                                                              | Method is not `POST`; includes `Allow: POST`.                                 |
| `409`  | `submission/hash-mismatch`                                                                                                                                                   | `definitionHash` missing, malformed, or unequal to the served definition.     |
| `413`  | `submission/body-too-large`                                                                                                                                                  | Streamed body exceeded `maxBodyBytes`.                                        |
| `415`  | `submission/unsupported-media-type`                                                                                                                                          | `Content-Type` is not `application/json`.                                     |
| `429`  | `submission/rate-limited`                                                                                                                                                    | `rateLimit` or `submissionLimit` rejected; includes `Retry-After` in seconds. |
| `500`  | `submission/internal-error`                                                                                                                                                  | Unexpected server error or throwing `onSubmit`; no error detail is returned.  |

## Bot protection layers

Every layer is opt-in; with no guards, the handler accepts any valid submission. Layers combine, and guards run in array order, so put cheap checks before ones that call out to a network service.

| Layer                    | Stops                                                                     | Needs                                                                                                     | Cost                                                                                 |
| ------------------------ | ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `honeypot()`             | Form-filling bots that fill every input.                                  | A hidden input on the page copied into `meta.client.honeypot`.                                            | None for respondents; trivially bypassed by a targeted script.                       |
| `minTime({ secret })`    | Instant submits and submits without a token served by your page.          | A server secret and a start token embedded in each served page.                                           | A short wait; does not stop scripts that fetch a token and wait (see Quick start).   |
| `rateLimit({ limiter })` | Bursts from one key (address, route, or anything a `key` function picks). | A `RateLimiter` shared by every instance that serves the endpoint, and a trusted `key` (see `rateLimit`). | One limiter call per submission; shared networks (offices, carrier NAT) share a key. |
| `submissionLimit(...)`   | Repeat submissions from the same respondent over a long window.           | A server secret, a durable `SubmissionLimitStore`, and a trusted client address.                          | A storage write per submission; respondents behind one address are limited together. |
| CAPTCHA guard            | Most scripted submissions, including token replay.                        | A provider account, its widget on the page, and a server-side verify call.                                | A widget interaction for some respondents and a network call per submission.         |

`turnstile` is the built-in CAPTCHA guard. For hCaptcha, reCAPTCHA, or a self-hosted proof-of-work check, write a [custom guard](#custom-guards). Platform-specific wiring for Cloudflare (default rate-limit key, Workers rate-limit binding, Turnstile widget, D1) is in [Cloudflare Workers](#cloudflare-workers).

## Guard inputs

Guard-specific values travel inside the normal submission so the body stays a valid core submission:

- `meta.startToken` (string): signed page-serve timestamp for `minTime`.
- `meta.client` (object, capped at 4096 bytes): page-supplied values. `honeypot` reads `meta.client.honeypot` by default; `turnstile` reads `meta.client["cf-turnstile-response"]` by default.

`meta.client` is part of the clean submission passed to `onSubmit`; strip guard fields there if you do not want to store them.

## Guards

A guard is `{ name: string, check(context): GuardResult | Promise<GuardResult> }`, where `context` is `{ request, submission, now }` and a result is `{ ok: true }` or `{ ok: false, issue, status?, headers? }`. `status` defaults to `400`; built-in rejections use fixed, untrusted-input-free messages.

### `honeypot(options?)`

```ts
import { honeypot } from '@nejcm/surveysmith-server';

honeypot({ field: 'honeypot' });
```

Reads `meta.client[field]`. Missing, `null`, or `""` accepts. Any other value (non-empty/whitespace string, number, array, object) rejects with `400` `submission/honeypot` at `""`. Render a hidden input in the page (not via the library) and copy its value into `meta.client[field]` in the submit request.

### `minTime(options)` and `issueStartToken(secret)`

```ts
import { minTime, issueStartToken } from '@nejcm/surveysmith-server';

export async function timing(secret: string) {
  return { guard: minTime({ secret, seconds: 3 }), token: await issueStartToken(secret) };
}
```

Token format: `v1.<issuedAtMillis>.<64 lowercase hex HMAC-SHA256>`. The HMAC is computed with Web Crypto over `v1.<issuedAtMillis>` using the UTF-8 secret. Verification recomputes the MAC and compares the 32-byte values with a constant-time XOR accumulation before checking age. The configured minimum accepts `age >= seconds * 1000`; `24 * 60 * 60` seconds (`START_TOKEN_MAX_AGE_SECONDS = 86400`) is the maximum accepted age. Age is `now - issuedAtMillis`.

Flow: the page-serving endpoint calls `await issueStartToken(secret)` and embeds the token in the page; the client sends it as `meta.startToken`. With `createSurvey`, pass it as `startToken` or `toSubmission(hash, { startToken })`; with `mount`, attach it in the `onSubmit` wrapper because `mount` has no start token option yet. A draft resumed after a reload is sent with the reloaded page's fresh token, so submitting within `seconds` of the reload returns `submission/min-time`; retrying after the wait succeeds because the page stays put.

Missing, empty, malformed, forged, wrong-secret, tampered-signature or tampered-timestamp, future (too recent), younger than `seconds`, oversized, and older than 24 hours tokens all return the same `400` `submission/min-time` at `/meta/startToken` (hint tells the respondent to reload). `issueStartToken(secret, 0)` is accepted (timestamp `v1.0.<hmac>`). The secret must be a non-empty string; configuration errors never include its value, and the package performs no logging. Tokens are not single-use: a token remains valid for the whole 24-hour window, so replay protection relies on rate limiting and a CAPTCHA guard if needed. `minTime` uses its `now` option when supplied, otherwise the handler's `now` clock (default `Date.now`); pass the same timestamp to `issueStartToken(secret, fixedNow)` for deterministic tests.

### `turnstile(options)`

```ts
import { turnstile } from '@nejcm/surveysmith-server';

export function challenge(secret: string) {
  return turnstile({ secret, field: 'cf-turnstile-response', timeoutMs: 5000 });
}
```

Optional `remoteip(request)` returns an IP string or undefined. To replace the default global fetch, pass `fetch`. Its type `TurnstileFetch` is exported from `@nejcm/surveysmith-server`. Reads token from `meta.client[field]`; it must be a non-empty string of at most 2048 characters (otherwise rejects without calling siteverify). Sends `POST https://challenges.cloudflare.com/turnstile/v0/siteverify` with `content-type: application/json` and JSON body `{ secret, response }`, adding `remoteip` when the option returns a non-empty string. Accepts only a 2xx response whose JSON is an object with `success === true`; non-2xx response bodies are cancelled and ignored. Non-2xx, invalid/non-object JSON, `success` not `true`, network errors, thrown fetch errors, and timeouts all fail closed with `400` `submission/turnstile-failed` at `""`. The request is bounded by `AbortController` and a timeout race, so a hung fetch rejects even if it ignores the abort signal. No secret, token, Cloudflare error code, or exception text is returned in the response body or headers.

This guard checks only `success`; it does not verify `hostname` or `action`. If one sitekey is shared across hostnames or widgets, validate those fields in a [custom guard](#custom-guards) or use a dedicated sitekey per deployment. The page must load the widget and copy its token into the submission; see [Turnstile](#turnstile).

### `rateLimit(options)`

```ts
import { createMemoryRateLimiter, rateLimit } from '@nejcm/surveysmith-server';

rateLimit({ limiter: createMemoryRateLimiter({ limit: 30 }), retryAfterSeconds: 60 });
```

Calls `await limiter.limit({ key })` and accepts only when the returned object has `success === true`. Rejection returns `429` `submission/rate-limited` at `""` with `Retry-After: <retryAfterSeconds>`. If `limiter.limit()` rejects or throws, the handler fails closed with `500` `submission/internal-error` and no leaked error text; it never falls back to allowing the request.

Key derivation:

- If `key` is a string, that constant key is used (for example a per-route key).
- If `key` is a function, it is called synchronously with the `Request`; a throwing key function fails closed with `500` `submission/internal-error`. An empty or non-string result, including a `Promise` from an `async` function, falls back to `"anonymous"`.
- Otherwise the default key is the trimmed `CF-Connecting-IP` header when non-empty, else `"anonymous"`. `X-Forwarded-For` is deliberately ignored: its leftmost entry is client-controlled and append-style reverse proxies do not make the rightmost entry reliable without knowing the trusted proxy chain.

Outside Cloudflare, always pass a `key` function. Without one, requests that lack `CF-Connecting-IP` all share the single `"anonymous"` bucket, so one client can exhaust the limit for everyone, and clients can set `CF-Connecting-IP` themselves to pick a fresh bucket per request. Derive the key from metadata your platform or a trusted proxy sets, for example `server.requestIP(request)?.address` in a Bun server that receives connections directly.

`createMemoryRateLimiter({ limit, windowMs?, maxKeys?, now? })` is exported for tests and local development. It is a fixed-window in-memory limiter: the first `limit` calls per key in each window succeed, rejected calls do not increment the count, `maxKeys` (default `10000`) evicts the oldest inserted key, `windowMs` defaults to `60000`, and `reset()` clears all windows. It is process-local and lost on restart; in production use a limiter shared by every instance (see [Custom rate limiters](#custom-rate-limiters) and [Workers rate-limit binding](#workers-rate-limit-binding)).

Because guards run after validation, invalid or hash-mismatched requests do not consume guard rate limits or call siteverify. Put a platform-level rate limit in front of the endpoint if malformed traffic needs limiting too.

## Cloudflare Workers

The library has no Cloudflare dependency; this section covers the Cloudflare pieces the built-in defaults and the [sample survey](../examples/sample-survey/README.md) use.

### Default rate-limit key

`rateLimit` without `key` reads `CF-Connecting-IP`. That header is only trustworthy when Cloudflare (or a trusted proxy that overwrites or strips it) sets it; anywhere else clients can spoof it, so pass a `key` function as described under [`rateLimit`](#ratelimitoptions). Local `wrangler dev` (checked with Wrangler 4.176.0) sets it to the connecting socket address but passes through a value the client sends, so local limits are spoofable.

### Workers rate-limit binding

Cloudflare documentation checked 2026-12-19 (`https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/`): verified the Workers Rate Limiting binding exposes `env.BINDING.limit({ key })` taking `{ key: string, delta?: number }` and resolving to `{ success: boolean }`, configured in Wrangler under `ratelimits` with `name`, `namespace_id`, and `simple: { limit, period }` where `period` is `10` or `60` seconds. The binding is approximate, per Cloudflare location, and eventually consistent; use Durable Objects for strict global limits. That shape matches `RateLimiter`; `delta` is not used by this guard.

### Turnstile

Cloudflare documentation checked 2026-12-19 (`https://developers.cloudflare.com/turnstile/get-started/server-side-validation/`): verified the siteverify URL, `POST` method, JSON/form-encoded request bodies, required `secret` and `response` fields, optional `remoteip` and `idempotency_key`, JSON response `{ success, "error-codes", challenge_ts, hostname, action, cdata, metadata }`, token maximum of 2048 characters, 300-second token validity, single-use intent, timeout guidance, and fail-closed error handling. `idempotency_key` is supported by the API but not sent by this guard.

The DOM adapter does not load the widget. The page loads Cloudflare's Turnstile script, renders the widget (which produces the `cf-turnstile-response` field), and copies the token into `meta.client["cf-turnstile-response"]` in the submit request wrapper.

### Example Worker (not deployed)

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
import {
  createSubmitHandler,
  honeypot,
  issueStartToken,
  minTime,
  rateLimit,
  turnstile,
} from '@nejcm/surveysmith-server';
import type { Submission, SurveyDefinition } from '@nejcm/surveysmith-core';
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
          JSON.stringify({ outcome: submission.meta.outcome, prefilled: submission.meta.prefilled }),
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

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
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
<div class="cf-turnstile" data-sitekey="${escapeHtml(env.TURNSTILE_SITE_KEY)}"></div>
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

`mount` treats a resolved `onSubmit` as success and renders the ending screen, so the example must `await fetch` and throw on every non-2xx; returning the `Response` directly would silently accept 400/409/429/500. `mount` catches the rejection and shows its generic error summary with a `Try again` button; the thrown message is not displayed. Status handling: `400` is a validation or guard rejection (read `issues[0].code` from the JSON body; for `submission/min-time` keep the page and retry, refreshing the start token only if it is older than 24 hours; for `submission/turnstile-failed` call `window.turnstile?.reset()` so retry sends a fresh single-use token); `409` `submission/hash-mismatch` means the definition changed and the respondent must reload the page; `429` `submission/rate-limited` includes `Retry-After` seconds to wait before retrying (this example's burst `rateLimit` runs before `turnstile`, so the token is still unspent; a [per-respondent limit](#per-respondent-limits) runs after `turnstile` and spends it, so reset the widget on its `429`); `5xx` and failed `fetch('/submit')` calls are retryable after `window.turnstile?.reset()`. For custom messages or automatic reload on 409, inspect the status in your own submit wrapper or add a page-level UI around `mount`. The example caches the handler per `env` object in a `WeakMap` so `definitionHash` is reused across requests, `inlineJson` escapes `<` to `\u003c` so survey text containing `</script>` cannot break out of the inline module script, and `escapeHtml` keeps the site key from breaking out of its attribute. `onSubmit` stores only `outcome` and `prefilled` from `meta`, dropping the start token (replayable for 24 hours) and `meta.client` (the honeypot value and the Turnstile token).

The snippet assumes the survey definition JSON and `@nejcm/surveysmith-dom` bundle are served as static assets and that a D1 `responses` table exists; the full example app is [examples/sample-survey](../examples/sample-survey/README.md). Secrets come from Worker secrets, never client code; only the Turnstile site key is public. Keep siteverify and start-token secrets server-side, and never log them. The worker uses Fetch/WebCrypto globals only and needs no Node compatibility flags beyond a recent compatibility date.

## Custom guards

Any object matching `Guard` can go in `guards`. A guard that throws or rejects fails closed with `500` `submission/internal-error`; return a rejection for an expected failure so the client gets a `4xx`. Issue codes are plain strings, so a custom guard can use its own code.

Many CAPTCHA providers, including hCaptcha and reCAPTCHA, verify tokens with a server-side siteverify call. If yours takes form-encoded `secret` and `response` fields and returns JSON `success`, the guard below fits; take the URL, any extra fields (for example a sitekey or expected hostname), and the widget's token field name from the provider's docs:

```ts
import type { Guard } from '@nejcm/surveysmith-server';

export function siteverify(name: string, url: string, secret: string, field: string): Guard {
  const rejected = {
    ok: false,
    issue: { code: 'submission/captcha-failed', severity: 'error', path: '', message: 'captcha-failed' },
  } as const;
  return {
    name,
    async check({ submission }) {
      const token = submission.meta.client?.[field];
      if (typeof token !== 'string' || token === '') return rejected;
      const response = await fetch(url, {
        method: 'POST',
        body: new URLSearchParams({ secret, response: token }),
        signal: AbortSignal.timeout(5000),
      });
      const result: unknown = response.ok ? await response.json() : undefined;
      return (result as { success?: unknown } | undefined)?.success === true ? { ok: true } : rejected;
    },
  };
}
```

A network error or timeout here throws and becomes a `500`. For a self-hosted proof-of-work widget, verify the submitted payload in `check` with the provider's server library (keeping that dependency in your app) and reject payloads seen before unless the library already does.

## Custom rate limiters

`RateLimiter` is `{ limit({ key }): Promise<{ success: boolean }> }`. Share its state across every instance that serves the endpoint, and make the check-and-increment atomic so concurrent requests cannot both take the last slot. A fixed-window limiter for SQLite (the `Database` shape matches `bun:sqlite`):

```ts
import type { RateLimiter } from '@nejcm/surveysmith-server';

type Database = { run(sql: string): unknown; query(sql: string): { get(...params: unknown[]): unknown } };

export function sqliteRateLimiter(db: Database, limit: number, windowSeconds: number): RateLimiter {
  db.run(
    'CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, count INTEGER NOT NULL)',
  );
  const consume = db.query(
    `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
     ON CONFLICT(key) DO UPDATE SET
       count = CASE WHEN window_start <= ?2 - ?3 THEN 1 ELSE count + 1 END,
       window_start = CASE WHEN window_start <= ?2 - ?3 THEN ?2 ELSE window_start END
     WHERE window_start <= ?2 - ?3 OR count < ?4
     RETURNING count`,
  );
  return {
    async limit({ key }) {
      const now = Math.floor(Date.now() / 1000);
      return { success: consume.get(key, now, windowSeconds, limit) !== null };
    },
  };
}
```

A rejected call matches no row, so it changes nothing. With Redis, send `SET <key> 0 EX <windowSeconds> NX` and then `INCR <key>`, and succeed while the result is at most `limit`; `INCR` keeps the expiry the first command set. The two commands are not atomic; for strict atomicity run them in one Lua script with `EVAL`.

## Per-respondent limits

`submissionLimit(options)` accepts at most `max` submissions per respondent network for each survey, either forever or per window:

```ts
import { createMemorySubmissionLimitStore, submissionLimit } from '@nejcm/surveysmith-server';

export const oncePerHalfHour = (secret: string) =>
  submissionLimit({ limit: '1/1800', secret, store: createMemorySubmissionLimitStore() });
```

| `limit`                                         | Effect                                                 | `Retry-After` on `429` |
| ----------------------------------------------- | ------------------------------------------------------ | ---------------------- |
| `'unlimited'`                                   | Always accepts; the store is never called.             | none                   |
| `'1'` or `{ max: 1 }`                           | One submission per network, forever. `'N'` allows `N`. | `86400`                |
| `'1/1800'` or `{ max: 1, windowSeconds: 1800 }` | One submission per network per 30 minutes.             | `1800`                 |

Options:

- `limit`: a setting string (`unlimited`, `N` or `N/SECONDS`, with `N` from `1` to `999999` and `SECONDS` from `1` to `999999999`) or the object form. `parseSubmissionLimit(raw)` parses the string form, so an environment variable can be passed straight in.
- `secret`: a non-empty server secret for the key HMAC. It may be the `minTime` secret, because the two HMAC inputs cannot collide. Rotating it resets every limit.
- `store`: a `SubmissionLimitStore` (below).
- `ip(request)`: returns the client address. The default is the trimmed `CF-Connecting-IP` header; off Cloudflare, read a trusted source as for [`rateLimit`](#ratelimitoptions).
- `retryAfterSeconds`: overrides the `Retry-After` value.

An invalid `limit`, an empty `secret`, or a store without `consume` throws a `TypeError` when the guard is created. A missing, empty, or unparsable address throws during `check`, so the handler fails closed with `500` `submission/internal-error` instead of sharing one bucket. A store that throws or rejects also fails closed with `500`. A rejection is `429` `submission/rate-limited` at `""`.

The key is the lowercase hex HMAC-SHA256 under `secret` of `submission-limit:` followed by the JSON array `[surveyId, network]` (for example `submission-limit:["feedback","203.0.113.1"]`), so each survey has its own limit and the store never sees the address. Keys are pseudonymous, not anonymous: anyone holding `secret` can test candidate addresses, such as every IPv4 address, against stored keys. The network is the IPv4 address, or the `/64` prefix of an IPv6 address (one connection usually controls a whole `/64`, and many ISPs hand out a `/56` or `/48`, so one client can control 256 to 65,536 keys). Notation does not matter: case, `::` compression, and leading zeros in IPv6 groups are normalized (an IPv4 octet with a leading zero, such as `203.0.113.01`, is rejected), and IPv4-mapped IPv6 (`::ffff:203.0.113.1` or `::ffff:cb00:7101`) counts as the IPv4 address. Addresses with zone IDs, out-of-range octets, or other malformed input are rejected.

Guards run in array order; put `submissionLimit` last, after `turnstile`. Then a request that fails validation or an earlier guard does not use up a slot. The consequences of that order: a slot is used even if `onSubmit` then fails, so the respondent's retry gets `429`; and a blocked repeat has already spent its single-use Turnstile token, so reset the widget on `429`.

Respondents behind one address (offices, schools, carrier NAT) share a limit, and a respondent who changes networks gets a new one. It reduces repeat submissions; it does not prove identity.

### Stores

`SubmissionLimitStore` is `{ consume({ key, max, windowSeconds, nowSeconds }): Promise<boolean> }`, with `nowSeconds` in epoch seconds and `windowSeconds` `undefined` in forever mode. Resolve `true` to take a slot and `false` when the key already has `max` in its current window. Make the check-and-take atomic across every instance that serves the endpoint, do not change anything on a rejected call (so repeats cannot extend a window), start a new window once `nowSeconds` reaches the window start plus `windowSeconds`, and store no timestamp in forever mode so rows cannot be ordered against stored responses.

`createMemorySubmissionLimitStore({ maxKeys? })` is process-local and lost on restart, and past `maxKeys` (default `10000`) it evicts the oldest key, so a forever limit resets after that many other respondents, and `reset()` clears all windows. Use it for tests and development. For production, use a shared store such as the D1 store in the [sample survey](../examples/sample-survey/README.md#per-respondent-limit), or adapt the SQLite limiter in [Custom rate limiters](#custom-rate-limiters).

## Testing and Node smoke

`bun test packages/server` covers the gate, body cap (including chunked bodies with no/false `Content-Length`), hash mismatch, malformed JSON, prototype-pollution keys, huge arrays, guards with mocked Turnstile fetch and injectable clocks, and 500 responses without leaked error text. A Node smoke script at `packages/server/test/node-smoke.mjs` imports the built `packages/server/dist/index.js` and exercises one valid and one tampered request with `new Request(...)` under Node (`node packages/server/test/node-smoke.mjs` after `bun run build`). Local Node is v26; Node 22 is exercised in CI.

Bundle budget: `scripts/size.ts` measures the server main entry with `@nejcm/surveysmith-core` external against a 6 KB gzipped budget. `core`, `dom`, and `server` keep an empty `dependencies` field.

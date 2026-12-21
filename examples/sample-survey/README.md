# Sample survey on Cloudflare Workers + D1

A small, copyable reference deployment for `examples/sample-survey`:

- Worker (`src/worker.ts`): serves the page with a signed start token (and `GET /start-token` to refresh an expired token without reloading), handles `POST /submit` with `@nejcm/surveysmith-server` (`honeypot`, `minTime`, `rateLimit` on the Workers rate-limit binding, fail-closed `turnstile`, then the optional per-respondent limit), and writes to D1. The page is served with a nonce-based Content Security Policy, `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer`, and `POST /submit` bodies are capped at the largest answer set the survey allows.
- Settings in `wrangler.jsonc` `vars`: `TURNSTILE_ENABLED` (`"true"` by default; `"false"` omits the Turnstile guard and widget) and `SUBMISSION_LIMIT` (see [Data and anonymity](#data-and-anonymity)). An invalid value, or `TURNSTILE_ENABLED: "true"` without both Turnstile keys, makes every request return `500`.
- Browser entry (`src/app.ts`) built to `public/assets/app.js` by `scripts/build-assets.ts`; `mount` from `@nejcm/surveysmith-dom` renders the survey.
- D1 schema in `migrations/0001_init.sql`: `responses`, an unlinked `contacts` table, and `submission_limits` (indexed on `window_start`) for the per-respondent limit.
- `scripts/dump.ts`: dumps local D1 `responses` rows to JSON Lines for `surveysmith export`.
- `scripts/analyze.ts`: sample analysis reading the normalized `survey.json` (never `survey.yaml`, per risk R2) plus the exported CSV.
- `survey.json`: normalized output of `surveysmith validate survey.yaml --out survey.json`. Commit it with `survey.yaml`; the Workers bundles it and `analyze.ts` reads it.

The weekend farmers market survey asks how often visitors came before today. “Never” skips Shopping at the market via `visibleIf`, “Rarely” jumps to Before you go via `next`, and “Weekly” or “Monthly” takes the full path. With `?src=referral`, any answer ends the survey after Getting here with `meta.outcome: "screen-out"`.

The page and survey follow your system theme until you use the button above the form. The browser saves your choice in `localStorage` under `surveysmith-theme`. If storage is blocked, the choice lasts only for the current page.

## Local run

Requires Bun 1.5.0 and Node 22.19+ (for Wrangler). From the repo root:

```sh
bun install --frozen-lockfile
bun run build
cd examples/sample-survey
cp .dev.vars.example .dev.vars
```

`.dev.vars` is gitignored. The example's Turnstile keys in `.dev.vars.example` are Cloudflare's public local-only test keys (`1x00000000000000000000AA` / `1x0000000000000000000000000000000AA`); replace `START_TOKEN_SECRET` with a random value (for example `openssl rand -hex 32`). The Turnstile test secret still calls Cloudflare's real `siteverify` endpoint, which accepts the dummy token.

Start the Worker with a local D1 (migrations are applied to `.wrangler/state` first):

```sh
bun run dev
```

Open the local URL Wrangler prints (normally `http://localhost:8787/`). To try a setting without editing `wrangler.jsonc`, add it to `.dev.vars` (for example `SUBMISSION_LIMIT=1`). `wrangler dev` sets `CF-Connecting-IP` to the connecting socket address (`127.0.0.1` locally) but passes through a `CF-Connecting-IP` header sent by the client, so locally every browser tab is one respondent and a script can pick its own; on Cloudflare the header is set by the edge. To apply migrations separately:

```sh
bunx wrangler d1 migrations apply DB --local --force
```

`migrations/0001_init.sql` gained the `submission_limits` table and its index after it was first published, and D1 does not re-run an applied migration. If your local database applied the older `0001`, delete `.wrangler/state` (or re-create the database) before starting the Worker.

After editing `survey.yaml`, regenerate the normalized definition (run `bun run build` at the repo root first so the CLI is built):

```sh
bun run build:survey
```

Commit both `survey.yaml` and `survey.json`. Any edit changes the definition hash; open pages with the old definition get `409 submission/hash-mismatch`. The YAML is also a test fixture: follow [Editing the sample survey](../../docs/authoring.md#editing-the-sample-survey) to refresh the demo copies, golden hash and snapshots.

### Dump, export and analyze

The dump script reads local D1 through Wrangler's `DB` binding and writes one submission record per line:

```sh
bun scripts/dump.ts --out responses.jsonl
bun ../../packages/cli/dist/cli.js export survey.json responses.jsonl --out responses.csv
bun scripts/analyze.ts survey.json responses.csv
```

`--persist-to <dir>` points the dump at another local state directory (the e2e test uses `.wrangler/e2e-state`). `analyze.ts` reads only `survey.json`; passing the YAML fails JSON parsing instead of silently using a YAML 1.1 parser.

Contacts are never part of the response JSONL or CSV. Query them separately:

```sh
bunx wrangler d1 execute DB --local --command "SELECT email FROM contacts"
```

## Data and anonymity

`responses` columns: `id`, `survey_id`, `definition_hash`, `outcome`, `duration_seconds`, `answers` (JSON), `hidden` (JSON), `meta` (JSON).

- `id` is a random UUID; there is no autoincrement.
- `duration_seconds` is computed on the server from the HMAC-signed `meta.startToken` issued when the page was served; the client never supplies a duration.
- Before insert, the optional `email` answer is removed from `answers` and from `meta.prefilled`; `meta` keeps only `outcome` and `prefilled`, so `meta.startToken` and all of `meta.client` (including the honeypot and Turnstile fields) are dropped. The response row therefore contains no email.
- `hidden` stores the declared hidden fields (for example `src`).

`contacts` has exactly one column, `email`, as `TEXT PRIMARY KEY` with `WITHOUT ROWID`. The Worker extracts the trimmed email before scrubbing responses, then inserts the response and, when an email is present, `INSERT OR IGNORE INTO contacts (email) VALUES (?)` in one D1 batch (atomic). There is no shared id, no response id, no timestamp, no `created_at`, and no autoincrement column; because the table is `WITHOUT ROWID`, SQLite stores rows in email-key order rather than insertion order, and D1 does not expose statement order. Contact rows cannot be joined to or ordered against response rows. Duplicate emails are stored once.

### Per-respondent limit

`SUBMISSION_LIMIT` in `wrangler.jsonc` `vars` caps accepted submissions per respondent network (an IPv4 address, or the `/64` prefix of an IPv6 address, from `CF-Connecting-IP`) for this survey. The Worker passes it to the [`submissionLimit`](../../docs/server.md#per-respondent-limits) guard from `@nejcm/surveysmith-server`, with `START_TOKEN_SECRET` as the HMAC secret and the D1 store in `src/limit.ts`:

| Value                 | Effect                                                       | `Retry-After` on `429` |
| --------------------- | ------------------------------------------------------------ | ---------------------- |
| `unlimited` (default) | No per-respondent limit; `submission_limits` stays empty.    | none                   |
| `1`                   | One submission per network, forever. `N` allows `N`.         | `86400`                |
| `1/1800`              | One submission per network per 30 minutes. `N/SECONDS` form. | `1800`                 |

The check runs after every other guard, Turnstile included, and answers a blocked submit with `429 submission/rate-limited`; that submit has spent its single-use Turnstile token, so the page resets the widget on `429`. `submission_limits` stores `key` (hex HMAC-SHA256 of the survey id and the network under `START_TOKEN_SECRET`, never the address; sharing the secret with the start token is safe because the HMAC inputs cannot collide), `window_start` and `count`. In forever mode `window_start` is always `0`, so rows carry no timestamp; windowed mode stores the window start in seconds and deletes expired rows on every check. Each check is one D1 batch: the expired-row delete (windowed mode only) and an upsert that adds one to `count` only while it is below the limit, so concurrent submits cannot both take the last slot and a rejected submit changes nothing. Switching from a windowed value to forever mode leaves the old timestamped rows in place, and forever mode never expires them, so clear the table when switching: `bunx wrangler d1 execute DB --remote --command "DELETE FROM submission_limits"` (`--local` for the local database).

Residual risks: a shared network (office, school, carrier NAT) counts as one respondent; changing networks resets the limit; a slot is used even if the D1 insert then fails; while a window is live, its `window_start` can be matched against response arrival times by someone with database access and request logs. Keys are pseudonymous, not anonymous: anyone holding `START_TOKEN_SECRET` can test candidate IPv4 addresses against stored keys. Rotating `START_TOKEN_SECRET` resets all limits.

### Contacts

Emails in `contacts` are unverified: anyone can submit someone else's address. Before mailing a list, send a confirmation message and keep only addresses whose owner confirms (double opt-in).

## Deploy

The automated build does not deploy. These steps need a Cloudflare account and are human gates:

1. `bunx wrangler login`
2. From `examples/sample-survey`: `bunx wrangler d1 create surveysmith-sample-survey`, then replace the placeholder `database_id` in `wrangler.jsonc` with the printed id. Pick a unique positive `namespace_id` for `SUBMIT_RATE_LIMITER` (the committed `1001` is a placeholder).
3. `bunx wrangler d1 migrations apply DB --remote`. Run it again after pulling a new file in `migrations/`; a missing `submission_limits` table makes `SUBMISSION_LIMIT` other than `unlimited` fail every submit with `500`.
4. Create a Turnstile widget in the Cloudflare dashboard for the deployed hostname and set the Worker secrets (never commit them):
   ```sh
   bunx wrangler secret put START_TOKEN_SECRET
   bunx wrangler secret put TURNSTILE_SITE_KEY
   bunx wrangler secret put TURNSTILE_SECRET_KEY
   ```
   For local `wrangler dev`, put the same names in `.dev.vars` instead. Deployed secrets are Worker secrets only.
5. Rebuild the workspace packages (`bun run build` at the repo root), then from `examples/sample-survey`: `bun run build:assets && bunx wrangler deploy`.

Open gates before this can be considered live (none performed by the build): Cloudflare account, D1 database id, Turnstile site key/secret, Worker secrets, `wrangler deploy` to a public URL, and the 5-person trial run on respondents' own devices.

The sample's rate limit is the Workers rate-limit binding (`30` requests per `60` seconds per `CF-Connecting-IP`; approximate and per Cloudflare location). The rate-limit guard fails closed on a throwing binding, and Turnstile fails closed on missing/invalid tokens, non-2xx responses, timeouts and network errors (see [docs/server.md](../../docs/server.md)).

## Tests

From the repo root:

```sh
bun run e2e
```

This runs the existing Playwright suite and then the example project (`e2e/playwright.example.config.ts`), which starts `wrangler dev` on `127.0.0.1:8788` with a fresh local D1 in `.wrangler/e2e-state`. It submits the full (complete), jump (complete), section-skipped via `visibleIf` (complete), and `?src=referral` (screen-out) paths in Chromium, dumps D1 rows, runs `surveysmith export`, checks CSV columns against `survey.json`, runs `analyze.ts`, sends direct tamper requests (`stale definitionHash` -> 409, answer to a hidden question -> 400), checks the guards (`honeypot`, `minTime`, fail-closed Turnstile, rate-limit 429) and verifies the client keeps answers, shows retry UI without reloading, refreshes an expired start token, and resets the Turnstile widget on `submission/turnstile-failed`, `429`, `5xx` and network failures (but not on `min-time`). The e2e server passes Cloudflare's documented Turnstile test keys via `--var`, so it needs network access to `challenges.cloudflare.com` and does not need a Cloudflare account or `.dev.vars`.

Run only the example project (after `bun run build`):

```sh
bun run e2e:example
```

Unit tests for the dump/analyze helpers, the Worker (headers, settings, stored meta, body cap) and the D1 per-respondent limit store (SQL run on `bun:sqlite` through a D1-shaped shim) run with `bun test`:

```sh
bun test examples/sample-survey
```

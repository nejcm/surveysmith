# Worker example

`examples/sample-survey` is a reference Cloudflare Worker with local D1. A respondent loads the page with a signed start token, submits through `@nejcm/surveysmith-server` guards, and the response lands in D1 without the contact email; the operator dumps, exports and analyzes the rows.

## Sub-features

- `worker-submit` submits every sample path and stores the rows.
- `worker-export` dumps D1 rows to JSON Lines, exports CSV and analyzes it.
- `worker-reject` rejects a stale `definitionHash` with 409 and a hidden answer with 400.
- `worker-token` keeps answers while refreshing an expired start token and resetting Turnstile.
- `worker-guards` enforces honeypot, minimum time, fail-closed Turnstile and the rate limit.

## How to get to it (user POV)

- Run `bun run e2e:example`, which starts `wrangler dev` on `127.0.0.1:8788` with fresh local D1 state and test-only secrets.
- By hand: `bun run --cwd examples/sample-survey dev` after the setup in [examples/sample-survey/README.md](../../../../examples/sample-survey/README.md#local-run), then open the URL Wrangler prints.

## Driving it with Playwright

Preconditions:

- `doctor.sh` shows port 8788 free.
- Network access to `challenges.cloudflare.com`: the Turnstile test secret still calls the real `siteverify` endpoint.

- **All Worker specs.** Run `.claude/skills/verify-surveysmith/record.sh worker -- bun run e2e:example`. Exit `0` and `4 passed` on `example-chromium`, about 40 seconds.
- **Proof.** The log ends in `4 passed`. The submit test asserts the D1 rows, the exported CSV and the analysis output.

## Gotchas

- The manual `dev` command reads `examples/sample-survey/.dev.vars`. Never read or print it; `e2e:example` passes its own test values and does not need it.
- The example config never reuses a server, so a stray listener on 8788 fails the run instead of being tested.
- Without network access the Turnstile path fails; report it as unreachable with that reason, not as a product failure.
- Deploying needs a Cloudflare account and is a human gate; never run the `deploy` script in `examples/sample-survey/package.json` (`bun run --cwd examples/sample-survey deploy`).

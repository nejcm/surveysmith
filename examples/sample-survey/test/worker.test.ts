import { expect, test } from 'bun:test';
import { hashDefinition } from '@nejcm/surveysmith-core';
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { issueStartToken } from '@nejcm/surveysmith-server';
import definitionJson from '../survey.json';
import type { Env } from '../src/env';
import worker from '../src/worker';
import { createTestD1 } from './d1-shim';

const SECRET = 'worker-test-secret';
const definition = definitionJson as SurveyDefinition;

function testEnv(overrides: Partial<Env> = {}) {
  const { db, sqlite } = createTestD1();
  const env: Env = {
    DB: db,
    ASSETS: { fetch: async () => new Response('asset') },
    SUBMIT_RATE_LIMITER: { limit: async () => ({ success: true }) },
    START_TOKEN_SECRET: SECRET,
    TURNSTILE_ENABLED: 'false',
    SUBMISSION_LIMIT: 'unlimited',
    ...overrides,
  };
  return { env, sqlite };
}

async function submission(meta: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    surveyId: 'sample-survey',
    definitionHash: await hashDefinition(definition),
    answers: { transport: 'car', visits: 'never', incentive: 'parking' },
    hidden: {},
    meta: {
      outcome: 'complete',
      prefilled: {},
      startToken: await issueStartToken(SECRET, Date.now() - 10_000),
      client: { honeypot: '', 'cf-turnstile-response': 'token', extra: 'x' },
      ...meta,
    },
  };
}

function post(body: unknown, ip = '203.0.113.5'): Request {
  return new Request('https://survey.test/submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

test('serves the page with a per-request CSP nonce and security headers', async () => {
  const { env } = testEnv({ TURNSTILE_ENABLED: 'true', TURNSTILE_SITE_KEY: 'site"key', TURNSTILE_SECRET_KEY: 's' });
  const first = await worker.fetch(new Request('https://survey.test/'), env);
  const second = await worker.fetch(new Request('https://survey.test/'), env);
  expect(first.status).toBe(200);
  const csp = first.headers.get('content-security-policy') ?? '';
  const nonce = /'nonce-([A-Za-z0-9+/=]{24})'/.exec(csp)?.[1];
  expect(nonce).toBeDefined();
  expect(csp).toBe(
    [
      "default-src 'none'",
      `script-src 'self' 'nonce-${nonce}' https://challenges.cloudflare.com`,
      `style-src 'self' 'nonce-${nonce}'`,
      'frame-src https://challenges.cloudflare.com',
      "connect-src 'self'",
      "img-src 'self' data:",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
  );
  expect(second.headers.get('content-security-policy')).not.toBe(csp);
  expect(first.headers.get('x-content-type-options')).toBe('nosniff');
  expect(first.headers.get('referrer-policy')).toBe('no-referrer');
  const html = await first.text();
  expect(html.match(/<(script|style)\b(?![^>]*type="application\/json")[^>]*>/g)?.length).toBe(4);
  for (const tag of html.match(/<(script|style)\b(?![^>]*type="application\/json")(?![^>]*src="\/)[^>]*>/g) ?? []) {
    expect(tag).toContain(`nonce="${nonce}"`);
  }
  expect(html).toContain('data-sitekey="site&quot;key"');
});

test('omits the Turnstile widget and guard when TURNSTILE_ENABLED is false', async () => {
  const { env, sqlite } = testEnv();
  const page = await worker.fetch(new Request('https://survey.test/'), env);
  const csp = page.headers.get('content-security-policy') ?? '';
  expect(csp).not.toContain('challenges.cloudflare.com');
  expect(csp).not.toContain('frame-src');
  expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]{24}';/);
  expect(await page.text()).not.toContain('challenges.cloudflare.com');
  const response = await worker.fetch(post(await submission({ client: {} })), env);
  expect(response.status).toBe(200);
  expect(sqlite.query('SELECT count(*) AS count FROM responses').get()).toEqual({ count: 1 });
});

test.each([
  ['Turnstile enabled without a secret', { TURNSTILE_ENABLED: 'true', TURNSTILE_SITE_KEY: 'site' }],
  ['Turnstile enabled without a site key', { TURNSTILE_ENABLED: 'true', TURNSTILE_SECRET_KEY: 'secret' }],
  ['an invalid TURNSTILE_ENABLED', { TURNSTILE_ENABLED: 'yes' }],
  ['an invalid SUBMISSION_LIMIT', { SUBMISSION_LIMIT: '1/0' }],
])('fails closed on %s', async (_name, overrides) => {
  const { env } = testEnv(overrides);
  expect((await worker.fetch(new Request('https://survey.test/'), env)).status).toBe(500);
  expect((await worker.fetch(post(await submission()), env)).status).toBe(500);
});

test('stores outcome and prefilled meta without client fields or start token', async () => {
  const { env, sqlite } = testEnv();
  const response = await worker.fetch(
    post(await submission({ prefilled: { email: 'a@example.com', visits: 'never' } })),
    env,
  );
  expect(response.status).toBe(200);
  const row = sqlite.query('SELECT meta FROM responses').get() as { meta: string };
  expect(JSON.parse(row.meta)).toEqual({ outcome: 'complete', prefilled: { visits: 'never' } });
});

test('SUBMISSION_LIMIT rejects a second submit from the same address with 429', async () => {
  const { env } = testEnv({ SUBMISSION_LIMIT: '1' });
  expect((await worker.fetch(post(await submission()), env)).status).toBe(200);
  const limited = await worker.fetch(post(await submission()), env);
  expect(limited.status).toBe(429);
  expect(limited.headers.get('retry-after')).toBe('86400');
  expect((await limited.json()) as unknown).toMatchObject({ issues: [{ code: 'submission/rate-limited' }] });
  expect((await worker.fetch(post(await submission(), '203.0.113.6'), env)).status).toBe(200);
});

test('limits the body to the survey maximum and accepts a worst-case answer set', async () => {
  const { env } = testEnv();
  const worst = await submission({ client: {} });
  const control = '\u0001';
  Object.assign(worst.answers, {
    email: control.repeat(254),
    shopping_note: control.repeat(1000),
    followup: control.repeat(5000),
    final_note: control.repeat(5000),
    note: control.repeat(500),
    transport: 'other',
    'transport.other': control.repeat(5000),
    stalls: ['other'],
    'stalls.other': control.repeat(5000),
  });
  const body = JSON.stringify(worst);
  expect((await worker.fetch(post(body), env)).status).not.toBe(413);
  expect((await worker.fetch(post(`${body}${' '.repeat(200_000)}`), env)).status).toBe(413);
});

test('SUBMISSION_LIMIT fails closed without CF-Connecting-IP', async () => {
  const { env } = testEnv({ SUBMISSION_LIMIT: '1' });
  const request = post(await submission());
  request.headers.delete('cf-connecting-ip');
  expect((await worker.fetch(request, env)).status).toBe(500);
});

test('SUBMISSION_LIMIT keeps the slot when an earlier guard rejects', async () => {
  const { env, sqlite } = testEnv({ SUBMISSION_LIMIT: '1' });
  const response = await worker.fetch(post(await submission({ client: { honeypot: 'bot' } })), env);
  expect(response.status).toBe(400);
  expect(sqlite.query('SELECT count(*) AS count FROM submission_limits').get()).toEqual({ count: 0 });
});

test('windowed SUBMISSION_LIMIT answers a repeat with Retry-After set to the window', async () => {
  const { env } = testEnv({ SUBMISSION_LIMIT: '1/1800' });
  expect((await worker.fetch(post(await submission()), env)).status).toBe(200);
  const limited = await worker.fetch(post(await submission()), env);
  expect(limited.status).toBe(429);
  expect(limited.headers.get('retry-after')).toBe('1800');
});

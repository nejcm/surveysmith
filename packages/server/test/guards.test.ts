import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_MIN_TIME_SECONDS,
  START_TOKEN_MAX_AGE_SECONDS,
  TURNSTILE_VERIFY_URL,
  createMemoryRateLimiter,
  defaultRateLimitKey,
  honeypot,
  issueStartToken,
  minTime,
  rateLimit,
  turnstile,
} from '../src/index';
import type { RateLimiter, TurnstileFetch } from '../src/index';
import { baseBody, makeTestHandler, postRequest } from './helpers';

function failingIssues(payload: unknown): { code: string; path: string }[] {
  return (payload as { issues: { code: string; path: string }[] }).issues;
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status, headers: { 'content-type': 'application/json' } });
}

function mockFetch(
  respond: (input: Parameters<TurnstileFetch>[0], init: Parameters<TurnstileFetch>[1]) => Promise<Response>,
) {
  const calls: { input: Parameters<TurnstileFetch>[0]; init: Parameters<TurnstileFetch>[1] }[] = [];
  const fetch: TurnstileFetch = async (input, init) => {
    calls.push({ input, init });
    return respond(input, init);
  };
  return { fetch, calls };
}

async function submitTurnstile(guard: ReturnType<typeof turnstile>, client: Record<string, unknown>) {
  const { handler, hash, calls } = await makeTestHandler({ guards: [guard] });
  const body = baseBody(hash);
  body.meta.client = client;
  const response = await handler(postRequest(body));
  const text = await response.text();
  return { response, body: text === '' ? undefined : JSON.parse(text), text, calls };
}

describe('honeypot guard', () => {
  test('accepts missing or empty honeypot values and rejects filled values', async () => {
    const { handler, hash, calls } = await makeTestHandler({ guards: [honeypot()] });

    const missing = await handler(postRequest(baseBody(hash)));
    expect(missing.status).toBe(200);

    const emptyBody = baseBody(hash);
    emptyBody.meta.client = { honeypot: '' };
    expect((await handler(postRequest(emptyBody))).status).toBe(200);

    const nullBody = baseBody(hash);
    nullBody.meta.client = { honeypot: null };
    expect((await handler(postRequest(nullBody))).status).toBe(200);

    const filledBody = baseBody(hash);
    filledBody.meta.client = { honeypot: 'spam' };
    const filled = await handler(postRequest(filledBody));
    expect(filled.status).toBe(400);
    const payload = await filled.json();
    expect(failingIssues(payload)).toContainEqual(expect.objectContaining({ code: 'submission/honeypot', path: '' }));

    const whitespace = baseBody(hash);
    whitespace.meta.client = { honeypot: '   ' };
    expect((await handler(postRequest(whitespace))).status).toBe(400);

    const nonString = baseBody(hash);
    nonString.meta.client = { honeypot: ['x'] };
    expect((await handler(postRequest(nonString))).status).toBe(400);
    expect(calls.length).toBe(3);
  });

  test('supports a custom field name and validates the option', async () => {
    const { handler, hash } = await makeTestHandler({ guards: [honeypot({ field: 'company_url' })] });
    const body = baseBody(hash);
    body.meta.client = { company_url: 'https://spam.example' };
    const response = await handler(postRequest(body));
    expect(response.status).toBe(400);
    expect(failingIssues(await response.json())).toContainEqual(
      expect.objectContaining({ code: 'submission/honeypot', path: '' }),
    );
    expect(() => honeypot({ field: '' })).toThrow(TypeError);
  });
});

describe('minTime guard and start tokens', () => {
  const secret = 'min-time-test-secret';
  const fixedNow = 1_800_000_000_000;

  async function submitWithToken(
    token: string | undefined,
    options: { seconds?: number; secret?: string; now?: number } = {},
  ) {
    const { handler, hash, calls } = await makeTestHandler({
      guards: [
        minTime({
          secret: options.secret ?? secret,
          seconds: options.seconds ?? 5,
          now: () => options.now ?? fixedNow,
        }),
      ],
    });
    const body = baseBody(hash);
    if (token !== undefined) body.meta.startToken = token;
    const response = await handler(postRequest(body));
    const text = await response.text();
    return { response, payload: text === '' ? undefined : JSON.parse(text), calls, text };
  }

  async function expectRejected(result: Awaited<ReturnType<typeof submitWithToken>>): Promise<void> {
    expect(result.response.status).toBe(400);
    expect(failingIssues(result.payload)).toContainEqual(
      expect.objectContaining({ code: 'submission/min-time', path: '/meta/startToken' }),
    );
    expect(result.text).not.toContain(secret);
    expect(result.calls.length).toBe(0);
  }

  test('accepts a token at or older than the minimum time and rejects too recent tokens', async () => {
    const accepted = await submitWithToken(await issueStartToken(secret, fixedNow - 5000));
    expect(accepted.response.status).toBe(200);
    expect(accepted.calls.length).toBe(1);

    await expectRejected(await submitWithToken(await issueStartToken(secret, fixedNow - 4999)));
    await expectRejected(await submitWithToken(await issueStartToken(secret, fixedNow + 1000)));
  });

  test('uses 3 seconds as the default minimum and accepts default clock tokens', async () => {
    expect(DEFAULT_MIN_TIME_SECONDS).toBe(3);
    const recent = await submitWithToken(await issueStartToken(secret, fixedNow - 2999), {
      seconds: DEFAULT_MIN_TIME_SECONDS,
    });
    await expectRejected(recent);
    const accepted = await submitWithToken(await issueStartToken(secret, fixedNow - 3000), {
      seconds: DEFAULT_MIN_TIME_SECONDS,
    });
    expect(accepted.response.status).toBe(200);

    const realNow = Date.now();
    const { handler, hash } = await makeTestHandler({ guards: [minTime({ secret })] });
    const body = baseBody(hash);
    body.meta.startToken = await issueStartToken(secret, realNow - 3500);
    expect((await handler(postRequest(body))).status).toBe(200);
  });

  test('rejects missing, forged, tampered, malformed, oversized and wrong-secret tokens', async () => {
    await expectRejected(await submitWithToken(undefined));
    await expectRejected(await submitWithToken(''));
    await expectRejected(await submitWithToken(`v1.${fixedNow - 5000}.${'0'.repeat(64)}`));
    await expectRejected(await submitWithToken('not-a-token'));
    await expectRejected(await submitWithToken(`v1.0${fixedNow - 5000}.${'a'.repeat(64)}`));
    await expectRejected(await submitWithToken(`v1.${fixedNow - 5000}.${'a'.repeat(5000)}`));

    const valid = await issueStartToken(secret, fixedNow - 5000);
    const last = valid.at(-1) === 'a' ? 'b' : 'a';
    const tampered = `${valid.slice(0, -1)}${last}`;
    await expectRejected(await submitWithToken(tampered));

    const [version, timestamp, signature] = valid.split('.');
    const tamperedPayload = `${version}.${Number(timestamp) + 1}.${signature}`;
    await expectRejected(await submitWithToken(tamperedPayload));

    const wrongSecret = await issueStartToken('another-secret', fixedNow - 5000);
    await expectRejected(await submitWithToken(wrongSecret));
  });

  test('uses the handler clock when no minTime clock is configured', async () => {
    const handlerNow = 1_000_000_000_000;
    const { handler, hash, calls } = await makeTestHandler({
      now: () => handlerNow,
      guards: [minTime({ secret })],
    });
    const acceptedBody = baseBody(hash);
    acceptedBody.meta.startToken = await issueStartToken(secret, handlerNow - 4000);
    expect((await handler(postRequest(acceptedBody))).status).toBe(200);

    const recentBody = baseBody(hash);
    recentBody.meta.startToken = await issueStartToken(secret, handlerNow - 1000);
    const recent = await handler(postRequest(recentBody));
    expect(recent.status).toBe(400);
    expect(failingIssues(await recent.json())).toContainEqual(
      expect.objectContaining({ code: 'submission/min-time', path: '/meta/startToken' }),
    );
    expect(calls.length).toBe(1);
  });

  test('accepts a token issued at epoch zero and rejects leading-zero timestamps', async () => {
    const epochToken = await issueStartToken(secret, 0);
    expect(epochToken.startsWith('v1.0.')).toBe(true);
    const accepted = await submitWithToken(epochToken, { seconds: 3, now: 3000 });
    expect(accepted.response.status).toBe(200);

    await expectRejected(await submitWithToken(`v1.0${fixedNow - 5000}.${'a'.repeat(64)}`));
  });

  test('rejects tokens older than 24 hours and accepts the 24 hour boundary', async () => {
    expect(START_TOKEN_MAX_AGE_SECONDS).toBe(86_400);
    const maxAgeMs = START_TOKEN_MAX_AGE_SECONDS * 1000;
    await expectRejected(await submitWithToken(await issueStartToken(secret, fixedNow - maxAgeMs - 1)));
    const accepted = await submitWithToken(await issueStartToken(secret, fixedNow - maxAgeMs));
    expect(accepted.response.status).toBe(200);
  });

  test('validates configuration without exposing secrets', async () => {
    expect(() => minTime({ secret: '' })).toThrow(TypeError);
    expect(() => minTime({ secret: 'hidden-secret', seconds: -1 })).toThrow(TypeError);
    try {
      minTime({ secret: 'hidden-secret', seconds: Number.NaN });
      throw new Error('expected minTime to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect(String(error)).not.toContain('hidden-secret');
    }
    await expect(issueStartToken('')).rejects.toThrow(TypeError);
  });
});

describe('turnstile guard', () => {
  const secret = 'turnstile-test-secret';
  const token = 'turnstile-token-value';

  test('accepts a valid token and sends the documented siteverify request', async () => {
    const mock = mockFetch(async () => jsonResponse({ success: true, 'error-codes': [] }));
    const guard = turnstile({ secret, fetch: mock.fetch });
    const result = await submitTurnstile(guard, { 'cf-turnstile-response': token });
    expect(result.response.status).toBe(200);
    expect(result.calls.length).toBe(1);
    expect(mock.calls.length).toBe(1);
    expect(mock.calls[0]?.input).toBe(TURNSTILE_VERIFY_URL);
    expect(mock.calls[0]?.input).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(mock.calls[0]?.init?.method).toBe('POST');
    expect(mock.calls[0]?.init?.headers).toEqual({ 'content-type': 'application/json' });
    expect(JSON.parse(String(mock.calls[0]?.init?.body))).toEqual({ secret, response: token });
  });

  test('forwards remoteip when configured', async () => {
    const mock = mockFetch(async () => jsonResponse({ success: true }));
    const guard = turnstile({
      secret,
      fetch: mock.fetch,
      remoteip: (request) => request.headers.get('cf-connecting-ip') ?? undefined,
    });
    const { handler, hash } = await makeTestHandler({ guards: [guard] });
    const body = baseBody(hash);
    body.meta.client = { 'cf-turnstile-response': token };
    const response = await handler(postRequest(body, { 'cf-connecting-ip': '203.0.113.9' }));
    expect(response.status).toBe(200);
    expect(JSON.parse(String(mock.calls[0]?.init?.body))).toEqual({
      secret,
      response: token,
      remoteip: '203.0.113.9',
    });
  });

  test('rejects missing, empty, non-string and overlong tokens without calling siteverify', async () => {
    const mock = mockFetch(async () => jsonResponse({ success: true }));
    const guard = turnstile({ secret, fetch: mock.fetch });
    for (const client of [
      {},
      { 'cf-turnstile-response': '' },
      { 'cf-turnstile-response': 5 },
      { 'cf-turnstile-response': 'a'.repeat(2049) },
    ]) {
      const result = await submitTurnstile(guard, client);
      expect(result.response.status).toBe(400);
      expect(failingIssues(result.body)).toContainEqual(
        expect.objectContaining({ code: 'submission/turnstile-failed', path: '' }),
      );
      expect(result.text).not.toContain(secret);
      expect(result.calls.length).toBe(0);
    }
    expect(mock.calls.length).toBe(0);
  });

  test('fails closed on unsuccessful, non-2xx, non-JSON and network responses', async () => {
    const scenarios: TurnstileFetch[] = [
      async () => jsonResponse({ success: false, 'error-codes': ['invalid-input-response'] }),
      async () => jsonResponse({ success: true }, 500),
      async () => new Response('<html>bad gateway</html>', { status: 200 }),
      async () => jsonResponse(null),
      async () => jsonResponse({ success: 'true' }),
      async () => {
        throw new Error('network down with secret ' + secret);
      },
    ];
    for (const fetch of scenarios) {
      const guard = turnstile({ secret, fetch });
      const result = await submitTurnstile(guard, { 'cf-turnstile-response': token });
      expect(result.response.status).toBe(400);
      expect(failingIssues(result.body)).toContainEqual(
        expect.objectContaining({ code: 'submission/turnstile-failed', path: '' }),
      );
      expect(result.text).not.toContain(secret);
      expect(result.text).not.toContain(token);
      expect(result.text).not.toContain('network down');
      expect(result.calls.length).toBe(0);
    }
  });

  test('times out a hanging siteverify request and aborts it', async () => {
    let capturedSignal: AbortSignal | undefined;
    const fetch: TurnstileFetch = (_input, init) => {
      capturedSignal = init?.signal ?? undefined;
      return new Promise<Response>(() => undefined);
    };
    const guard = turnstile({ secret, fetch, timeoutMs: 25 });
    const started = performance.now();
    const result = await submitTurnstile(guard, { 'cf-turnstile-response': token });
    const elapsed = performance.now() - started;
    expect(result.response.status).toBe(400);
    expect(failingIssues(result.body)).toContainEqual(
      expect.objectContaining({ code: 'submission/turnstile-failed', path: '' }),
    );
    expect(elapsed).toBeLessThan(1000);
    expect(capturedSignal?.aborted).toBe(true);
    expect(result.calls.length).toBe(0);
  });

  test('supports a custom field name and validates configuration without leaking the secret', async () => {
    const mock = mockFetch(async () => jsonResponse({ success: true }));
    const guard = turnstile({ secret, field: 'captcha', fetch: mock.fetch });
    expect(guard.name).toBe('turnstile');

    const accepted = await submitTurnstile(guard, { captcha: token });
    expect(accepted.response.status).toBe(200);
    expect(mock.calls.length).toBe(1);

    const defaultField = await submitTurnstile(guard, { 'cf-turnstile-response': token });
    expect(defaultField.response.status).toBe(400);
    expect(mock.calls.length).toBe(1);

    expect(() => turnstile({ secret: '' })).toThrow(TypeError);
    expect(() => turnstile({ secret, field: '' })).toThrow(TypeError);
    expect(() => turnstile({ secret, timeoutMs: 0 })).toThrow(TypeError);
    try {
      turnstile({ secret: 'hidden-turnstile-secret', timeoutMs: -1 });
      throw new Error('expected turnstile to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(TypeError);
      expect(String(error)).not.toContain('hidden-turnstile-secret');
    }
  });

  test('cancels a non-2xx siteverify response body', async () => {
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('server error'));
      },
      cancel() {
        cancelled = true;
      },
    });
    const guard = turnstile({
      secret,
      fetch: async () => new Response(stream, { status: 503 }),
    });
    const result = await submitTurnstile(guard, { 'cf-turnstile-response': token });
    expect(result.response.status).toBe(400);
    expect(failingIssues(result.body)).toContainEqual(
      expect.objectContaining({ code: 'submission/turnstile-failed', path: '' }),
    );
    expect(cancelled).toBe(true);
  });
});

describe('rateLimit guard and in-memory limiter', () => {
  test('derives the default key from CF-Connecting-IP only and ignores X-Forwarded-For', () => {
    expect(
      defaultRateLimitKey(new Request('http://localhost/submit', { headers: { 'cf-connecting-ip': ' 203.0.113.7 ' } })),
    ).toBe('203.0.113.7');
    expect(
      defaultRateLimitKey(
        new Request('http://localhost/submit', {
          headers: { 'cf-connecting-ip': '203.0.113.7', 'x-forwarded-for': '198.51.100.1, 10.0.0.1' },
        }),
      ),
    ).toBe('203.0.113.7');
    expect(
      defaultRateLimitKey(
        new Request('http://localhost/submit', { headers: { 'x-forwarded-for': '198.51.100.1, 10.0.0.1' } }),
      ),
    ).toBe('anonymous');
    expect(defaultRateLimitKey(new Request('http://localhost/submit'))).toBe('anonymous');
  });

  test('default key does not let a spoofed X-Forwarded-For bypass the limiter', async () => {
    const keys: string[] = [];
    const limiter: RateLimiter = {
      async limit(input) {
        keys.push(input.key);
        return { success: false };
      },
    };
    const { handler, hash } = await makeTestHandler({
      guards: [rateLimit({ limiter })],
    });
    const first = await handler(postRequest(baseBody(hash), { 'x-forwarded-for': '198.51.100.1' }));
    const second = await handler(postRequest(baseBody(hash), { 'x-forwarded-for': '198.51.100.2' }));
    expect(first.status).toBe(429);
    expect(second.status).toBe(429);
    expect(keys).toEqual(['anonymous', 'anonymous']);
  });

  test('allows until the limiter rejects, then returns 429 with Retry-After', async () => {
    const keys: string[] = [];
    let allowed = true;
    const limiter: RateLimiter = {
      async limit(input) {
        keys.push(input.key);
        return { success: allowed };
      },
    };
    const { handler, hash, calls } = await makeTestHandler({
      guards: [rateLimit({ limiter, retryAfterSeconds: 7 })],
    });
    const body = baseBody(hash);
    const first = await handler(postRequest(body, { 'cf-connecting-ip': '203.0.113.7' }));
    expect(first.status).toBe(200);
    expect(keys).toEqual(['203.0.113.7']);

    allowed = false;
    const limited = await handler(postRequest(body, { 'cf-connecting-ip': '203.0.113.7' }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('7');
    const payload = await limited.json();
    expect(failingIssues(payload)).toContainEqual(
      expect.objectContaining({ code: 'submission/rate-limited', path: '' }),
    );
    expect(calls.length).toBe(1);
    expect(keys).toEqual(['203.0.113.7', '203.0.113.7']);
  });

  test('supports default Retry-After, constant keys and key functions', async () => {
    const keys: string[] = [];
    let allowed = true;
    const limiter: RateLimiter = {
      async limit(input) {
        keys.push(input.key);
        return { success: allowed };
      },
    };
    const constant = await makeTestHandler({ guards: [rateLimit({ limiter, key: 'global' })] });
    expect(
      (await constant.handler(postRequest(baseBody(constant.hash), { 'cf-connecting-ip': '203.0.113.1' }))).status,
    ).toBe(200);
    expect(keys.at(-1)).toBe('global');

    allowed = false;
    const limited = await constant.handler(postRequest(baseBody(constant.hash)));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('60');

    const keyed = await makeTestHandler({
      guards: [rateLimit({ limiter, key: (request) => `path:${new URL(request.url).pathname}` })],
    });
    allowed = true;
    expect((await keyed.handler(postRequest(baseBody(keyed.hash)))).status).toBe(200);
    expect(keys.at(-1)).toBe('path:/submit');

    const emptyKey = await makeTestHandler({
      guards: [rateLimit({ limiter, key: () => '' })],
    });
    expect((await emptyKey.handler(postRequest(baseBody(emptyKey.hash)))).status).toBe(200);
    expect(keys.at(-1)).toBe('anonymous');
  });

  test('works end to end with the in-memory limiter and resets after the window', async () => {
    let now = 1_000_000;
    const limiter = createMemoryRateLimiter({ limit: 1, windowMs: 1000, now: () => now });
    const { handler, hash, calls } = await makeTestHandler({
      guards: [rateLimit({ limiter, retryAfterSeconds: 10 })],
    });
    const request = () => postRequest(baseBody(hash), { 'cf-connecting-ip': '203.0.113.5' });
    expect((await handler(request())).status).toBe(200);
    const limited = await handler(request());
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('10');
    expect(calls.length).toBe(1);
    now += 1000;
    expect((await handler(request())).status).toBe(200);
    expect(calls.length).toBe(2);
  });

  test('in-memory limiter tracks keys independently, does not count rejected calls and bounds keys', async () => {
    let now = 0;
    const limiter = createMemoryRateLimiter({ limit: 2, windowMs: 100, now: () => now });
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: true });
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: true });
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: false });
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: false });
    expect(await limiter.limit({ key: 'b' })).toEqual({ success: true });
    now = 100;
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: true });
    limiter.reset();
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: true });
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: true });
    expect(await limiter.limit({ key: 'a' })).toEqual({ success: false });

    const bounded = createMemoryRateLimiter({ limit: 1, maxKeys: 2, now: () => 0 });
    expect(await bounded.limit({ key: 'a' })).toEqual({ success: true });
    expect(await bounded.limit({ key: 'b' })).toEqual({ success: true });
    expect(await bounded.limit({ key: 'a' })).toEqual({ success: false });
    expect(await bounded.limit({ key: 'c' })).toEqual({ success: true });
    expect(await bounded.limit({ key: 'b' })).toEqual({ success: false });
    expect(await bounded.limit({ key: 'a' })).toEqual({ success: true });
  });

  test('fails closed with 500 without leaks when the limiter rejects or the key function throws', async () => {
    const leakedText = 'LIMITER_FAILURE_SECRET_77';
    const rejecting: RateLimiter = {
      async limit() {
        throw new Error(leakedText);
      },
    };
    const rejectingHandler = await makeTestHandler({ guards: [rateLimit({ limiter: rejecting })] });
    const rejectedResponse = await rejectingHandler.handler(
      postRequest(baseBody(rejectingHandler.hash), { 'cf-connecting-ip': '203.0.113.8' }),
    );
    expect(rejectedResponse.status).toBe(500);
    const rejectedText = await rejectedResponse.text();
    expect(rejectedText).not.toContain(leakedText);
    const rejectedPayload = JSON.parse(rejectedText) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(rejectedPayload.ok).toBe(false);
    expect(rejectedPayload.issues).toContainEqual(
      expect.objectContaining({ code: 'submission/internal-error', path: '' }),
    );
    expect(rejectingHandler.calls.length).toBe(0);

    const allowing: RateLimiter = { limit: async () => ({ success: true }) };
    const throwingKey = await makeTestHandler({
      guards: [
        rateLimit({
          limiter: allowing,
          key: () => {
            throw new Error(leakedText);
          },
        }),
      ],
    });
    const keyResponse = await throwingKey.handler(postRequest(baseBody(throwingKey.hash)));
    expect(keyResponse.status).toBe(500);
    const keyText = await keyResponse.text();
    expect(keyText).not.toContain(leakedText);
    const keyPayload = JSON.parse(keyText) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(keyPayload.issues).toContainEqual(expect.objectContaining({ code: 'submission/internal-error', path: '' }));
    expect(throwingKey.calls.length).toBe(0);
  });

  test('validates limiter configuration', () => {
    expect(() => createMemoryRateLimiter({ limit: 0 })).toThrow(TypeError);
    expect(() => createMemoryRateLimiter({ limit: 1, windowMs: 0 })).toThrow(TypeError);
    expect(() => createMemoryRateLimiter({ limit: 1, maxKeys: 0 })).toThrow(TypeError);
    expect(() => rateLimit({ limiter: undefined as unknown as RateLimiter })).toThrow(TypeError);
    expect(() => rateLimit({ limiter: { limit: async () => ({ success: true }) }, key: '' })).toThrow(TypeError);
    expect(() => rateLimit({ limiter: { limit: async () => ({ success: true }) }, retryAfterSeconds: -1 })).toThrow(
      TypeError,
    );
  });
});

describe('guard ordering', () => {
  test('stops at the first rejecting guard and skips later guards', async () => {
    let fetchCalled = 0;
    const fetch: TurnstileFetch = async () => {
      fetchCalled += 1;
      return new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    };
    const { handler, hash, calls } = await makeTestHandler({
      guards: [honeypot(), turnstile({ secret: 'ordering-secret', fetch })],
    });
    const body = baseBody(hash);
    body.meta.client = { honeypot: 'bot', 'cf-turnstile-response': 'token' };
    const response = await handler(postRequest(body));
    expect(response.status).toBe(400);
    expect(failingIssues(await response.json())).toContainEqual(
      expect.objectContaining({ code: 'submission/honeypot', path: '' }),
    );
    expect(fetchCalled).toBe(0);
    expect(calls.length).toBe(0);
  });
});

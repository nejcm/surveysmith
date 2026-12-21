import { describe, expect, test } from 'bun:test';
import type { Submission } from '@nejcm/surveysmith-core';
import { createMemorySubmissionLimitStore, parseSubmissionLimit, submissionLimit } from '../src/index';
import type { SubmissionLimitOptions, SubmissionLimitStore } from '../src/index';
import { baseBody, makeTestHandler, postRequest } from './helpers';

const SECRET = 'limit-secret';
const SURVEY = { surveyId: 'survey-a' } as Submission;

async function hmacHex(message: string, secret = SECRET): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function expectedKey(network: string, surveyId = SURVEY.surveyId): Promise<string> {
  return hmacHex(`submission-limit:${JSON.stringify([surveyId, network])}`);
}

function recordingStore(result: unknown = true) {
  const inputs: Parameters<SubmissionLimitStore['consume']>[0][] = [];
  const store: SubmissionLimitStore = {
    async consume(input) {
      inputs.push(input);
      return result as boolean;
    },
  };
  return { store, inputs };
}

function request(ip?: string): Request {
  return new Request('https://example.test/submit', ip === undefined ? {} : { headers: { 'cf-connecting-ip': ip } });
}

async function keyFor(ip: string, secret = SECRET): Promise<string> {
  const { store, inputs } = recordingStore();
  const guard = submissionLimit({ limit: '1', secret, store });
  await guard.check({ request: request(ip), submission: SURVEY, now: 0 });
  return inputs[0]!.key;
}

async function limitedHandler(options: Partial<SubmissionLimitOptions>, clock = { now: 1_000_000_000_000 }) {
  const guard = submissionLimit({ limit: '1', secret: SECRET, store: createMemorySubmissionLimitStore(), ...options });
  const built = await makeTestHandler({ guards: [guard], now: () => clock.now });
  const submit = (ip = '203.0.113.1') => built.handler(postRequest(baseBody(built.hash), { 'cf-connecting-ip': ip }));
  return { ...built, submit, clock };
}

describe('parseSubmissionLimit', () => {
  test('accepts unlimited, N and N/SECONDS', () => {
    expect(parseSubmissionLimit('unlimited')).toBe('unlimited');
    expect(parseSubmissionLimit('1')).toEqual({ max: 1 });
    expect(parseSubmissionLimit('3')).toEqual({ max: 3 });
    expect(parseSubmissionLimit('1/1800')).toEqual({ max: 1, windowSeconds: 1800 });
  });

  test.each(['0', '1/0', 'abc', '1/1800/2', ' 1', '1 ', '1 / 1800', '', '01', '1/01', '1000000', 'Unlimited'])(
    'rejects %p',
    (raw) => {
      expect(() => parseSubmissionLimit(raw)).toThrow(TypeError);
    },
  );
});

describe('submissionLimit key', () => {
  test('is the hex HMAC of the domain label, the survey id and the IPv4 address', async () => {
    const key = await keyFor('203.0.113.1');
    expect(key).toBe(await expectedKey('203.0.113.1'));
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(await keyFor(' 203.0.113.1 ')).toBe(key);
    expect(await keyFor('203.0.113.2')).not.toBe(key);
    expect(await keyFor('203.0.113.1', 'other-secret')).not.toBe(key);
  });

  test('derives fixed keys for a fixed secret, survey id and address', async () => {
    expect(await keyFor('203.0.113.1')).toBe('b6b5f16ecb6f3dc63171f78ff303108002c9c99d60cb04e0e7f4ae9812f85cc9');
    expect(await keyFor('2001:db8:0:1::1')).toBe('876ba42a1beb56067e7712652d3fc07c4d761c9ac98bf73eeec0761f6768ce72');
  });

  test('groups an IPv6 /64 regardless of notation', async () => {
    const network = await expectedKey('2001:db8:0:1::/64');
    expect(await keyFor('2001:db8:0:1::1')).toBe(network);
    expect(await keyFor('2001:0DB8:0000:0001:ffff:0000:0000:0002')).toBe(network);
    expect(await keyFor('2001:db8:0:1:abcd::')).toBe(network);
    expect(await keyFor('2001:db8:0:2::1')).not.toBe(network);
    expect(await keyFor('::1')).toBe(await expectedKey('0:0:0:0::/64'));
  });

  test('maps IPv4-mapped IPv6 to the IPv4 address', async () => {
    const ipv4 = await keyFor('203.0.113.1');
    for (const mapped of [
      '::ffff:203.0.113.1',
      '::FFFF:cb00:7101',
      '0:0:0:0:0:ffff:cb00:7101',
      '0:0:0:0:0:ffff:203.0.113.1',
    ]) {
      expect(await keyFor(mapped)).toBe(ipv4);
    }
    expect(await keyFor('::ffff:0102:0304')).toBe(await expectedKey('1.2.3.4'));
    expect(await keyFor('::fffe:cb00:7101')).toBe(await expectedKey('0:0:0:0::/64'));
    expect(await keyFor('::1:ffff:cb00:7101')).toBe(await expectedKey('0:0:0:0::/64'));
    expect(await keyFor('0:0:0:1:0:ffff:cb00:7101')).toBe(await expectedKey('0:0:0:1::/64'));
  });

  test.each([
    '256.0.0.1',
    '203.0.113',
    '203.0.113.01',
    '1.2.3.4.5',
    '::ffff:203.0.113.256',
    '::ffff:1.2.3',
    'fe80::1%eth0',
    '::ffff:1.2.3.4%eth0',
    '2001:db8::1::2',
    '1:2:3:4::5:6:7:8::9',
    '2001:db8:1',
    '1:2:3:4:5:6:7:8:9',
    '1:2:3:4:5:6:7::8',
    '1.2.3.4::',
    '12345::1',
    'not-an-ip',
  ])('rejects %p', async (ip) => {
    await expect(keyFor(ip)).rejects.toThrow();
  });
});

describe('submissionLimit guard', () => {
  test('forever mode accepts max submissions per network and answers 429 with Retry-After 86400', async () => {
    const { submit, calls, clock } = await limitedHandler({ limit: { max: 2 } });
    expect((await submit()).status).toBe(200);
    expect((await submit()).status).toBe(200);
    const limited = await submit();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('86400');
    expect(await limited.json()).toMatchObject({ ok: false, issues: [{ code: 'submission/rate-limited', path: '' }] });
    clock.now += 10 ** 12;
    expect((await submit()).status).toBe(429);
    expect((await submit('203.0.113.2')).status).toBe(200);
    expect(calls.length).toBe(3);
  });

  test('windowed mode resets at the window end and rejected attempts do not extend it', async () => {
    const { submit, clock } = await limitedHandler({ limit: '1/1800' });
    const start = clock.now;
    expect((await submit()).status).toBe(200);
    clock.now = start + 1799_000;
    const limited = await submit();
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('1800');
    clock.now = start + 1800_000;
    expect((await submit()).status).toBe(200);
    expect((await submit()).status).toBe(429);
  });

  test('uses retryAfterSeconds when given', async () => {
    const { submit } = await limitedHandler({ limit: '1', retryAfterSeconds: 60 });
    await submit();
    expect((await submit()).headers.get('retry-after')).toBe('60');
  });

  test('sends Retry-After 0 when retryAfterSeconds is 0', async () => {
    const { submit } = await limitedHandler({ limit: '1/1800', retryAfterSeconds: 0 });
    await submit();
    expect((await submit()).headers.get('retry-after')).toBe('0');
  });

  test('retryAfterSeconds overrides the window length in windowed mode', async () => {
    const { submit } = await limitedHandler({ limit: '1/1800', retryAfterSeconds: 60 });
    await submit();
    expect((await submit()).headers.get('retry-after')).toBe('60');
  });

  test('limits each survey and each network independently with one store and one secret', async () => {
    const store = createMemorySubmissionLimitStore();
    const guard = submissionLimit({ limit: '1', secret: SECRET, store });
    const check = (surveyId: string, ip = '203.0.113.1') =>
      guard.check({ request: request(ip), submission: { surveyId } as Submission, now: 0 });
    expect(await check('survey-a')).toEqual({ ok: true });
    expect(await check('survey-b')).toEqual({ ok: true });
    expect((await check('survey-a')).ok).toBe(false);
    expect((await check('survey-b')).ok).toBe(false);
    expect(await check('survey-a', '203.0.113.2')).toEqual({ ok: true });
  });

  test('accepts only a store result of exactly true', async () => {
    const { store } = recordingStore(1);
    const { submit, calls } = await limitedHandler({ store });
    expect((await submit()).status).toBe(429);
    expect(calls.length).toBe(0);
  });

  test('passes the setting and epoch seconds to the store and never calls it when unlimited', async () => {
    const { store, inputs } = recordingStore(false);
    const guard = submissionLimit({ limit: '3/60', secret: SECRET, store });
    const result = await guard.check({ request: request('203.0.113.1'), submission: SURVEY, now: 5_999 });
    expect(result.ok).toBe(false);
    expect(inputs).toEqual([{ key: await expectedKey('203.0.113.1'), max: 3, windowSeconds: 60, nowSeconds: 5 }]);

    const unlimited = recordingStore(false);
    const { submit } = await limitedHandler({ limit: 'unlimited', store: unlimited.store });
    expect((await submit()).status).toBe(200);
    expect((await submit()).status).toBe(200);
    expect(unlimited.inputs).toEqual([]);
  });

  test('uses a custom ip function', async () => {
    const { store, inputs } = recordingStore();
    const guard = submissionLimit({ limit: '1', secret: SECRET, store, ip: () => '198.51.100.7' });
    await guard.check({ request: request('203.0.113.1'), submission: SURVEY, now: 0 });
    expect(inputs[0]!.key).toBe(await expectedKey('198.51.100.7'));
  });

  test('fails closed with 500 on a missing address or a throwing store, without leaks', async () => {
    const leakedText = 'STORE_FAILURE_SECRET_42';
    const missing = await limitedHandler({});
    for (const headers of [{}, { 'cf-connecting-ip': ' ' }, { 'cf-connecting-ip': 'bogus' }] as Record<
      string,
      string
    >[]) {
      const response = await missing.handler(postRequest(baseBody(missing.hash), headers));
      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ issues: [{ code: 'submission/internal-error' }] });
    }
    const emptyIp = await limitedHandler({ ip: () => '' });
    expect((await emptyIp.submit()).status).toBe(500);

    const throwing = await limitedHandler({
      store: {
        async consume() {
          throw new Error(leakedText);
        },
      },
    });
    const response = await throwing.submit();
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain(leakedText);
    expect(missing.calls.length + emptyIp.calls.length + throwing.calls.length).toBe(0);
  });

  test.each([undefined, null, '', 42])('fails closed on survey id %p without calling the store', async (surveyId) => {
    const { store, inputs } = recordingStore();
    const guard = submissionLimit({ limit: '1', secret: SECRET, store });
    const check = guard.check({
      request: request('203.0.113.1'),
      submission: { surveyId } as unknown as Submission,
      now: 0,
    });
    await expect(check).rejects.toThrow('submissionLimit has no survey id');
    expect(inputs).toEqual([]);
  });

  test('validates configuration without exposing the secret', () => {
    const store = createMemorySubmissionLimitStore();
    const secret = 'CONFIG_SECRET_91';
    for (const limit of ['1/0', '', { max: 0 }, { max: 1.5 }, { max: 1, windowSeconds: 0 }, null]) {
      expect(() => submissionLimit({ limit: limit as string, secret, store })).toThrow(TypeError);
    }
    expect(() => submissionLimit({ limit: 'unlimited', secret: '', store })).toThrow(TypeError);
    expect(() => submissionLimit({ limit: '1', secret, store: {} as SubmissionLimitStore })).toThrow(TypeError);
    expect(() => submissionLimit({ limit: '1', secret, store, ip: 'cf-connecting-ip' as never })).toThrow(TypeError);
    expect(() => submissionLimit({ limit: '1', secret, store, retryAfterSeconds: -1 })).toThrow(TypeError);
    expect(() => submissionLimit({ limit: 'unlimited', secret, store, retryAfterSeconds: 1.5 })).toThrow(TypeError);
    expect(() => createMemorySubmissionLimitStore({ maxKeys: 0 })).toThrow(TypeError);
    try {
      submissionLimit({ limit: 'bad', secret, store });
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
  });
});

describe('createMemorySubmissionLimitStore', () => {
  test('keeps keys independent and evicts the oldest key past maxKeys', async () => {
    const store = createMemorySubmissionLimitStore({ maxKeys: 2 });
    const consume = (key: string) => store.consume({ key, max: 1, windowSeconds: undefined, nowSeconds: 0 });
    expect(await consume('a')).toBe(true);
    expect(await consume('b')).toBe(true);
    expect(await consume('a')).toBe(false);
    expect(await consume('c')).toBe(true);
    expect(await consume('a')).toBe(true);
  });

  test('reset() clears every window', async () => {
    const store = createMemorySubmissionLimitStore();
    const consume = (key: string) => store.consume({ key, max: 1, windowSeconds: undefined, nowSeconds: 0 });
    expect(await consume('a')).toBe(true);
    expect(await consume('b')).toBe(true);
    expect(await consume('a')).toBe(false);
    store.reset();
    expect(await consume('a')).toBe(true);
    expect(await consume('b')).toBe(true);
  });
});

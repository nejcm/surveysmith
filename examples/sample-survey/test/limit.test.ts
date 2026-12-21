import { describe, expect, test } from 'bun:test';
import { clientNetwork, createD1SubmissionLimiter, parseSubmissionLimit, submissionLimitKey } from '../src/limit';
import { createTestD1 } from './d1-shim';

const SECRET = 'test-secret';

function limiterAt(limit: Exclude<ReturnType<typeof parseSubmissionLimit>, 'unlimited'>) {
  const { db, sqlite } = createTestD1();
  let nowMs = 1_000_000_000;
  const limiter = createD1SubmissionLimiter(db, limit, SECRET, () => nowMs);
  const rows = () => sqlite.query('SELECT key, window_start, count FROM submission_limits ORDER BY key').all();
  const attempt = async (key = '203.0.113.1') => (await limiter.limit({ key })).success;
  return {
    attempt,
    rows,
    setNow(seconds: number) {
      nowMs = seconds * 1000;
    },
    nowSeconds: () => Math.floor(nowMs / 1000),
  };
}

describe('parseSubmissionLimit', () => {
  test('accepts unlimited, N and N/SECONDS', () => {
    expect(parseSubmissionLimit('unlimited')).toBe('unlimited');
    expect(parseSubmissionLimit(undefined)).toBe('unlimited');
    expect(parseSubmissionLimit('1')).toEqual({ max: 1 });
    expect(parseSubmissionLimit('1/1800')).toEqual({ max: 1, windowSeconds: 1800 });
  });

  test.each(['0', '1/0', 'abc', '1/1800/2', ' 1', '1 ', '1 / 1800', '', '01', '1/01', '1000000'])(
    'rejects %p',
    (raw) => {
      expect(() => parseSubmissionLimit(raw)).toThrow(TypeError);
    },
  );
});

describe('createD1SubmissionLimiter', () => {
  test('forever mode allows one and stores no timestamp', async () => {
    const limiter = limiterAt({ max: 1 });
    expect(await limiter.attempt()).toBe(true);
    expect(await limiter.attempt()).toBe(false);
    limiter.setNow(10 ** 10);
    expect(await limiter.attempt()).toBe(false);
    expect(limiter.rows()).toEqual([expect.objectContaining({ window_start: 0, count: 1 })]);
  });

  test('windowed mode resets at window end and rejected calls do not extend it', async () => {
    const limiter = limiterAt({ max: 1, windowSeconds: 1800 });
    const start = limiter.nowSeconds();
    expect(await limiter.attempt()).toBe(true);
    limiter.setNow(start + 1799);
    expect(await limiter.attempt()).toBe(false);
    expect(limiter.rows()).toEqual([expect.objectContaining({ window_start: start, count: 1 })]);
    limiter.setNow(start + 1800);
    expect(await limiter.attempt()).toBe(true);
    expect(limiter.rows()).toEqual([expect.objectContaining({ window_start: start + 1800, count: 1 })]);
  });

  test('allows max attempts per key and keeps keys independent', async () => {
    const limiter = limiterAt({ max: 3 });
    expect([await limiter.attempt(), await limiter.attempt(), await limiter.attempt()]).toEqual([true, true, true]);
    expect(await limiter.attempt()).toBe(false);
    expect(await limiter.attempt('203.0.113.2')).toBe(true);
    expect(
      limiter
        .rows()
        .map((row) => (row as { count: number }).count)
        .toSorted(),
    ).toEqual([1, 3]);
  });

  test('windowed mode deletes expired rows of other keys', async () => {
    const limiter = limiterAt({ max: 1, windowSeconds: 60 });
    const start = limiter.nowSeconds();
    expect(await limiter.attempt('203.0.113.1')).toBe(true);
    limiter.setNow(start + 60);
    expect(await limiter.attempt('203.0.113.2')).toBe(true);
    expect(limiter.rows()).toEqual([expect.objectContaining({ window_start: start + 60 })]);
  });

  test('stores the HMAC key, not the address', async () => {
    const limiter = limiterAt({ max: 1 });
    await limiter.attempt('203.0.113.1');
    const [row] = limiter.rows() as Array<{ key: string }>;
    expect(row!.key).toBe(await submissionLimitKey('203.0.113.1', SECRET));
  });
});

function network(ip?: string): string {
  const init = ip === undefined ? {} : { headers: { 'cf-connecting-ip': ip } };
  return clientNetwork(new Request('https://example.test/submit', init));
}

describe('submission limit key', () => {
  test('keeps IPv4 addresses distinct', async () => {
    expect(network('203.0.113.1')).not.toBe(network('203.0.113.2'));
    expect(network('::ffff:203.0.113.1')).toBe('203.0.113.1');
    expect(await submissionLimitKey(network('203.0.113.1'), SECRET)).not.toBe(
      await submissionLimitKey(network('203.0.113.2'), SECRET),
    );
  });

  test('groups an IPv6 /64 regardless of notation', () => {
    expect(network('2001:db8:0:1::1')).toBe('2001:db8:0:1::/64');
    expect(network('2001:0DB8:0000:0001:ffff:0000:0000:0002')).toBe(network('2001:db8:0:1::1'));
    expect(network('2001:db8:0:2::1')).not.toBe(network('2001:db8:0:1::1'));
    expect(network('::1')).toBe('0:0:0:0::/64');
  });

  test('throws instead of sharing a bucket', () => {
    expect(() => network()).toThrow('missing CF-Connecting-IP');
    expect(() => network(' ')).toThrow('missing CF-Connecting-IP');
    expect(() => network('2001:db8::1::2')).toThrow('invalid IPv6');
    expect(() => network('2001:db8:1')).toThrow('invalid IPv6');
    expect(() => network('not-an-ip')).toThrow('invalid IPv6');
  });

  test('is 64 hex characters without the address', async () => {
    const key = await submissionLimitKey('203.0.113.1', SECRET);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(key).not.toContain('203.0.113.1');
    expect(await submissionLimitKey('203.0.113.1', 'other-secret')).not.toBe(key);
  });
});

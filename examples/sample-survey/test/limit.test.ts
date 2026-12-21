import { describe, expect, test } from 'bun:test';
import type { Submission } from '@nejcm/surveysmith-core';
import { submissionLimit } from '@nejcm/surveysmith-server';
import { createD1SubmissionLimitStore } from '../src/limit';
import { createTestD1 } from './d1-shim';

function storeAt(limit: { max: number; windowSeconds?: number }) {
  const { db, sqlite } = createTestD1();
  const store = createD1SubmissionLimitStore(db);
  let now = 1_000_000;
  const rows = () => sqlite.query('SELECT key, window_start, count FROM submission_limits ORDER BY key').all();
  const attempt = (key = 'key-a') =>
    store.consume({ key, max: limit.max, windowSeconds: limit.windowSeconds, nowSeconds: now });
  return {
    attempt,
    rows,
    db,
    setNow(seconds: number) {
      now = seconds;
    },
    nowSeconds: () => now,
  };
}

describe('createD1SubmissionLimitStore', () => {
  test('forever mode allows one and stores no timestamp', async () => {
    const store = storeAt({ max: 1 });
    expect(await store.attempt()).toBe(true);
    expect(await store.attempt()).toBe(false);
    store.setNow(10 ** 7);
    expect(await store.attempt()).toBe(false);
    expect(store.rows()).toEqual([expect.objectContaining({ window_start: 0, count: 1 })]);
  });

  test('windowed mode resets at window end and rejected calls do not extend it', async () => {
    const store = storeAt({ max: 1, windowSeconds: 1800 });
    const start = store.nowSeconds();
    expect(await store.attempt()).toBe(true);
    store.setNow(start + 1799);
    expect(await store.attempt()).toBe(false);
    expect(store.rows()).toEqual([expect.objectContaining({ window_start: start, count: 1 })]);
    store.setNow(start + 1800);
    expect(await store.attempt()).toBe(true);
    expect(store.rows()).toEqual([expect.objectContaining({ window_start: start + 1800, count: 1 })]);
  });

  test('allows max attempts per key and keeps keys independent', async () => {
    const store = storeAt({ max: 3 });
    expect([await store.attempt(), await store.attempt(), await store.attempt()]).toEqual([true, true, true]);
    expect(await store.attempt()).toBe(false);
    expect(await store.attempt('key-b')).toBe(true);
    expect(
      store
        .rows()
        .map((row) => (row as { count: number }).count)
        .toSorted(),
    ).toEqual([1, 3]);
  });

  test('windowed mode deletes expired rows of other keys', async () => {
    const store = storeAt({ max: 1, windowSeconds: 60 });
    const start = store.nowSeconds();
    expect(await store.attempt('key-a')).toBe(true);
    store.setNow(start + 60);
    expect(await store.attempt('key-b')).toBe(true);
    expect(store.rows()).toEqual([expect.objectContaining({ key: 'key-b', window_start: start + 60 })]);
  });

  test('deletes expired windows through the window_start index', () => {
    const { sqlite } = createTestD1();
    const plan = sqlite.query('EXPLAIN QUERY PLAN DELETE FROM submission_limits WHERE window_start <= ?').all(0);
    expect(JSON.stringify(plan)).toContain('SEARCH submission_limits USING INDEX submission_limits_window_start');
  });

  test('stores the HMAC key from the library guard, not the address', async () => {
    const store = storeAt({ max: 1 });
    const guard = submissionLimit({ limit: '1', secret: 'test-secret', store: createD1SubmissionLimitStore(store.db) });
    const request = new Request('https://example.test/submit', { headers: { 'cf-connecting-ip': '203.0.113.1' } });
    expect(await guard.check({ request, submission: { surveyId: 'sample' } as Submission, now: 0 })).toEqual({
      ok: true,
    });
    const [row] = store.rows() as Array<{ key: string }>;
    expect(row!.key).toMatch(/^[0-9a-f]{64}$/);
    expect(row!.key).not.toContain('203.0.113.1');
  });
});

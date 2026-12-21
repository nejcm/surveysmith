import { describe, expect, test } from 'bun:test';
import type { QuestionType } from '@nejcm/surveysmith-core';
import { baseBody, makeTestHandler, postRequest, streamedPostRequest } from './helpers';

describe('submit handler gate', () => {
  test('accepts a valid submission and passes the clean normalized submission to onSubmit', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const body = baseBody(hash);
    body.answers = { choice: 'a', multi: ['y', 'x'], note: 'hello' };
    const response = await handler(postRequest(body));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(await response.json()).toEqual({ ok: true });
    expect(calls.length).toBe(1);
    expect(calls[0]?.submission).toEqual({
      schemaVersion: 1,
      surveyId: 'server-test',
      definitionHash: hash,
      answers: { choice: 'a', multi: ['x', 'y'], note: 'hello' },
      hidden: { src: 'web' },
      meta: { outcome: 'complete', prefilled: {}, client: {} },
    });
    expect(calls[0]?.context.request.method).toBe('POST');
    expect(Number.isFinite(calls[0]?.context.now)).toBe(true);
  });

  test('accepts the visible follow-up path', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const body = baseBody(hash);
    body.answers = { choice: 'b', multi: ['x'], note: 'hello', follow: 'yes' };
    const response = await handler(postRequest(body));
    expect(response.status).toBe(200);
    expect(calls.length).toBe(1);
  });

  test('rejects an answer to a hidden question with 400 and hidden-answer', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const body = baseBody(hash);
    body.answers.follow = 'yes';
    const response = await handler(postRequest(body));
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(payload.ok).toBe(false);
    expect(
      payload.issues.some((item) => item.code === 'submission/hidden-answer' && item.path === '/answers/follow'),
    ).toBe(true);
    expect(calls.length).toBe(0);
  });

  test('rejects a value outside the options with 400 and option-not-in-list', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const body = baseBody(hash);
    body.answers.choice = 'z';
    const response = await handler(postRequest(body));
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(
      payload.issues.some((item) => item.code === 'submission/option-not-in-list' && item.path === '/answers/choice'),
    ).toBe(true);
    expect(calls.length).toBe(0);
  });

  test('rejects missing required answers with 400 and missing-required', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const body = baseBody(hash);
    delete body.answers.note;
    const response = await handler(postRequest(body));
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(
      payload.issues.some((item) => item.code === 'submission/missing-required' && item.path === '/answers/note'),
    ).toBe(true);
    expect(calls.length).toBe(0);
  });

  test('rejects wrong shapes and unknown hidden values with structured issues', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const wrongShape = baseBody(hash);
    wrongShape.answers.choice = 42;
    const shapeResponse = await handler(postRequest(wrongShape));
    expect(shapeResponse.status).toBe(400);
    const shapePayload = (await shapeResponse.json()) as { issues: { code: string; path: string }[] };
    expect(
      shapePayload.issues.some((item) => item.code === 'submission/wrong-shape' && item.path === '/answers/choice'),
    ).toBe(true);

    const badHidden = baseBody(hash);
    badHidden.hidden.src = 'other';
    const hiddenResponse = await handler(postRequest(badHidden));
    expect(hiddenResponse.status).toBe(400);
    const hiddenPayload = (await hiddenResponse.json()) as { issues: { code: string; path: string }[] };
    expect(
      hiddenPayload.issues.some(
        (item) => item.code === 'submission/unknown-hidden-value' && item.path === '/hidden/src',
      ),
    ).toBe(true);
    expect(calls.length).toBe(0);
  });

  test('rejects wrong, missing and malformed definition hashes with 409 before validation', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const wrong = baseBody(hash);
    wrong.definitionHash = `sha256:${'0'.repeat(64)}`;
    wrong.answers.choice = 'not-an-option';
    const wrongResponse = await handler(postRequest(wrong));
    expect(wrongResponse.status).toBe(409);
    const wrongPayload = (await wrongResponse.json()) as { ok: boolean; issues: unknown[] };
    expect(wrongPayload.issues).toEqual([
      {
        code: 'submission/hash-mismatch',
        severity: 'error',
        path: '/definitionHash',
        message: 'hash-mismatch',
        hint: 'Reload the survey; the definition changed',
      },
    ]);

    const missing = baseBody(hash) as Record<string, unknown>;
    delete missing.definitionHash;
    expect((await handler(postRequest(missing))).status).toBe(409);

    const numeric = baseBody(hash) as Record<string, unknown>;
    numeric.definitionHash = 5;
    expect((await handler(postRequest(numeric))).status).toBe(409);
    expect(calls.length).toBe(0);
  });

  test('rejects non-JSON content types with 415 and non-POST methods with 405', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const wrongType = await handler(
      new Request('http://localhost/submit', {
        method: 'POST',
        headers: { 'content-type': 'text/plain' },
        body: JSON.stringify(baseBody(hash)),
      }),
    );
    expect(wrongType.status).toBe(415);
    const wrongTypePayload = (await wrongType.json()) as { issues: { code: string; path: string }[] };
    expect(
      wrongTypePayload.issues.some((item) => item.code === 'submission/unsupported-media-type' && item.path === ''),
    ).toBe(true);

    const missingType = await handler(
      new Request('http://localhost/submit', { method: 'POST', body: JSON.stringify(baseBody(hash)) }),
    );
    expect(missingType.status).toBe(415);

    const charset = await handler(postRequest(baseBody(hash), { 'content-type': 'application/json; charset=utf-8' }));
    expect(charset.status).toBe(200);

    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
      const response = await handler(new Request('http://localhost/submit', { method }));
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
      const payload = (await response.json()) as { issues: { code: string; path: string }[] };
      expect(payload.issues.some((item) => item.code === 'submission/method-not-allowed' && item.path === '')).toBe(
        true,
      );
    }
    expect(calls.length).toBe(1);
  });

  test('rejects malformed, empty and non-object JSON with structured 400 responses', async () => {
    const { handler, calls } = await makeTestHandler();
    for (const invalid of ['{', '', 'null', '[]', '"text"', '5']) {
      const response = await handler(postRequest(invalid));
      expect(response.status).toBe(400);
      const payload = (await response.json()) as { ok: boolean; issues: { code: string }[] };
      expect(payload.ok).toBe(false);
      expect(payload.issues.length).toBeGreaterThan(0);
    }
    const malformed = await handler(postRequest('{'));
    const malformedPayload = (await malformed.json()) as { issues: { code: string; path: string }[] };
    expect(malformedPayload.issues.some((item) => item.code === 'submission/invalid-json' && item.path === '')).toBe(
      true,
    );

    const array = await handler(postRequest('[]'));
    const arrayPayload = (await array.json()) as { issues: { code: string; path: string }[] };
    expect(arrayPayload.issues.some((item) => item.code === 'submission/invalid-shape' && item.path === '')).toBe(true);
    expect(calls.length).toBe(0);
  });

  test('rejects invalid UTF-8 body bytes with 400 invalid-json', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const valid = JSON.stringify(baseBody(hash));
    const marker = '"note":"hello"';
    const markerIndex = valid.indexOf(marker);
    expect(markerIndex).toBeGreaterThan(-1);
    const before = `${valid.slice(0, markerIndex)}"note":"`;
    const after = `"${valid.slice(markerIndex + marker.length)}`;
    const encoder = new TextEncoder();
    const response = await handler(
      streamedPostRequest([encoder.encode(before), new Uint8Array([0xff, 0xfe]), encoder.encode(after)]),
    );
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(payload.ok).toBe(false);
    expect(payload.issues.some((item) => item.code === 'submission/invalid-json' && item.path === '')).toBe(true);
    expect(calls.length).toBe(0);
  });

  test('rejects oversized bodies with 413 using streamed byte counts, not Content-Length', async () => {
    const { handler: exactHandler, hash } = await makeTestHandler();
    const body = baseBody(hash);
    const exact = JSON.stringify(body);
    const limit = new TextEncoder().encode(exact).byteLength;
    const exactBytes = new TextEncoder().encode(exact);

    const { handler, calls } = await makeTestHandler({ maxBodyBytes: limit });
    expect((await handler(postRequest(body))).status).toBe(200);

    const over = await handler(postRequest(`${exact} `));
    expect(over.status).toBe(413);
    const overPayload = (await over.json()) as { issues: { code: string; path: string }[] };
    expect(overPayload.issues.some((item) => item.code === 'submission/body-too-large' && item.path === '')).toBe(true);

    const chunked = streamedPostRequest([exactBytes.slice(0, 10), exactBytes.slice(10), new Uint8Array([32])]);
    expect(chunked.headers.get('content-length')).toBeNull();
    expect((await handler(chunked)).status).toBe(413);

    const falseSmall = streamedPostRequest([exactBytes, new Uint8Array([32])], { 'content-length': '10' });
    expect((await handler(falseSmall)).status).toBe(413);

    const falseLarge = streamedPostRequest([exactBytes], { 'content-length': '999999' });
    expect((await handler(falseLarge)).status).toBe(200);

    const exactChunked = streamedPostRequest([exactBytes.slice(0, 50), exactBytes.slice(50)]);
    expect((await handler(exactChunked)).status).toBe(200);
    expect((await exactHandler(postRequest(body))).status).toBe(200);
    expect(calls.length).toBe(3);
  });

  test('cancels a streamed body once the byte cap is exceeded', async () => {
    const { handler, hash } = await makeTestHandler({ maxBodyBytes: 32 });
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(baseBody(hash))));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request('http://localhost/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });
    expect((await handler(request)).status).toBe(413);
    expect(cancelled).toBe(true);
  });

  test('rejects a 2 MB body with the default cap quickly', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const huge = JSON.stringify({
      ...baseBody(hash),
      answers: { choice: 'a', multi: Array.from({ length: 400_000 }, () => 'x'), note: 'hello' },
    });
    expect(new TextEncoder().encode(huge).byteLength).toBeGreaterThan(1024 * 1024);
    const started = performance.now();
    const response = await handler(postRequest(huge));
    const elapsed = performance.now() - started;
    expect(response.status).toBe(413);
    expect(elapsed).toBeLessThan(250);
    expect(calls.length).toBe(0);
  });

  test('validates a max-size hostile array body quickly', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const maxBytes = 256 * 1024;
    const base = baseBody(hash);
    const empty = JSON.stringify({ ...base, answers: { choice: 'a', multi: [], note: 'hello' } });
    const overhead = new TextEncoder().encode(empty).byteLength - 2;
    const count = Math.floor((maxBytes - overhead - 1) / 4);
    const hostile = JSON.stringify({
      ...base,
      answers: { choice: 'a', multi: Array.from({ length: count }, () => 'x'), note: 'hello' },
    });
    const bytes = new TextEncoder().encode(hostile).byteLength;
    expect(bytes).toBeLessThanOrEqual(maxBytes);
    expect(bytes).toBeGreaterThan(maxBytes - 16);
    const started = performance.now();
    const response = await handler(postRequest(hostile));
    const elapsed = performance.now() - started;
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { ok: boolean; issues: unknown[]; truncated?: boolean };
    expect(payload.issues.length).toBe(100);
    expect(payload.truncated).toBe(true);
    expect(elapsed).toBeLessThan(250);
    expect(calls.length).toBe(0);
  });

  test('rejects prototype-pollution keys without mutating Object.prototype', async () => {
    const { handler, hash, calls } = await makeTestHandler();
    const body = `{"schemaVersion":1,"surveyId":"server-test","definitionHash":${JSON.stringify(hash)},"answers":{"choice":"a","multi":["x"],"note":"hello","__proto__":"x","constructor":"y"},"hidden":{"src":"web","__proto__":"z"},"meta":{"outcome":"complete","client":{"__proto__":{"polluted":true}}},"__proto__":{"polluted":true}}`;
    const response = await handler(postRequest(body));
    expect(response.status).toBe(400);
    const payload = (await response.json()) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(payload.ok).toBe(false);
    expect(payload.issues.some((item) => item.code === 'submission/invalid-shape')).toBe(true);
    expect(payload.issues.some((item) => item.code === 'submission/unknown-id')).toBe(true);
    expect(payload.issues.some((item) => item.code === 'submission/unknown-hidden')).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((Object.prototype as unknown as Record<string, unknown>).polluted).toBeUndefined();
    expect(calls.length).toBe(0);
  });

  test('returns 500 without leaking thrown error text or headers from onSubmit', async () => {
    const secretText = 'SENSITIVE_ERROR_TEXT_9f42';
    const sync = await makeTestHandler({
      onSubmit() {
        throw new Error(secretText);
      },
    });
    const syncResponse = await sync.handler(postRequest(baseBody(sync.hash)));
    expect(syncResponse.status).toBe(500);
    const syncText = await syncResponse.text();
    expect(syncText).not.toContain(secretText);
    expect(syncText).not.toContain('Error');
    for (const [, value] of syncResponse.headers) expect(value).not.toContain(secretText);
    const syncPayload = JSON.parse(syncText) as { ok: boolean; issues: { code: string; path: string }[] };
    expect(syncPayload.ok).toBe(false);
    expect(syncPayload.issues.some((item) => item.code === 'submission/internal-error' && item.path === '')).toBe(true);

    const asyncFailure = await makeTestHandler({
      async onSubmit() {
        throw new Error(secretText);
      },
    });
    const asyncResponse = await asyncFailure.handler(postRequest(baseBody(asyncFailure.hash)));
    expect(asyncResponse.status).toBe(500);
    expect(await asyncResponse.text()).not.toContain(secretText);
  });

  test('returns 500 without leaking when the type registry rejects duplicate types', async () => {
    const custom: QuestionType = {
      type: 'single',
      validate: () => null,
    };
    const secretText = 'registry_should_not_leak';
    const { handler, hash } = await makeTestHandler({
      types: [custom],
      onSubmit() {
        throw new Error(secretText);
      },
    });
    const response = await handler(postRequest(baseBody(hash)));
    expect(response.status).toBe(500);
    const text = await response.text();
    expect(text).not.toContain(secretText);
    expect(text).not.toContain('duplicate');
  });

  test('returns a Response produced by onSubmit unchanged and defaults to 200 JSON otherwise', async () => {
    const custom = await makeTestHandler({
      onSubmit() {
        return new Response('stored', { status: 201, headers: { 'x-result': 'ok' } });
      },
    });
    const response = await custom.handler(postRequest(baseBody(custom.hash)));
    expect(response.status).toBe(201);
    expect(response.headers.get('x-result')).toBe('ok');
    expect(await response.text()).toBe('stored');

    const result = await makeTestHandler({
      onSubmit(): Promise<void> {
        return Promise.resolve();
      },
    });
    const ok = await result.handler(postRequest(baseBody(result.hash)));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true });
  });
});

import { hashDefinition, validateSubmission } from '@surveysmith/core';
import type { Issue, QuestionType, Submission, SurveyDefinition } from '@surveysmith/core';
import type { Guard, GuardHeaders, GuardRejection } from './guards.js';
import { issue } from './issues.js';

export const DEFAULT_MAX_BODY_BYTES = 256 * 1024;
const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

export type SubmitContext = {
  request: Request;
  now: number;
};

export type SubmitResult = void | Response | Promise<void | Response>;

export type SubmitHandlerOptions = {
  onSubmit: (submission: Submission, context: SubmitContext) => SubmitResult;
  guards?: readonly Guard[];
  maxBodyBytes?: number;
  maxClientBytes?: number;
  types?: readonly QuestionType[];
  now?: () => number;
};

export type SubmitHandler = (request: Request) => Promise<Response>;

type BodyReadResult = { kind: 'ok'; bytes: Uint8Array } | { kind: 'too-large' } | { kind: 'read-error' };

async function readBody(request: Request, maxBytes: number): Promise<BodyReadResult> {
  const stream = request.body;
  if (stream === null) return { kind: 'ok', bytes: new Uint8Array(0) };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value === undefined) continue;
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value);
      total += chunk.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { kind: 'too-large' };
      }
      chunks.push(chunk);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return { kind: 'read-error' };
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { kind: 'ok', bytes };
}

function isJsonContentType(value: string | null): boolean {
  if (value === null) return false;
  const mediaType = value.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

function errorBody(issues: Issue[], truncated?: true): Record<string, unknown> {
  return truncated ? { ok: false, issues, truncated: true } : { ok: false, issues };
}

function jsonResponse(status: number, body: unknown, headers?: GuardHeaders): Response {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('content-type', 'application/json; charset=utf-8');
  responseHeaders.set('cache-control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

function internalError(): Response {
  return jsonResponse(500, errorBody([issue('submission/internal-error', '', 'Try again later')]));
}

export function createSubmitHandler(definition: SurveyDefinition, options: SubmitHandlerOptions): SubmitHandler {
  if (typeof options !== 'object' || options === null) throw new TypeError('submit handler options are required');
  if (typeof options.onSubmit !== 'function') throw new TypeError('onSubmit must be a function');
  const onSubmit = options.onSubmit;
  const maxBodyBytes = options.maxBodyBytes ?? DEFAULT_MAX_BODY_BYTES;
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes <= 0) {
    throw new TypeError('maxBodyBytes must be a positive integer');
  }
  const maxClientBytes = options.maxClientBytes;
  if (maxClientBytes !== undefined && (!Number.isSafeInteger(maxClientBytes) || maxClientBytes < 0)) {
    throw new TypeError('maxClientBytes must be a non-negative integer');
  }
  const guards = options.guards ?? [];
  if (!Array.isArray(guards)) throw new TypeError('guards must be an array');
  for (const guard of guards) {
    if (typeof guard !== 'object' || guard === null || typeof guard.check !== 'function') {
      throw new TypeError('each guard must provide a check() method');
    }
  }
  const nowFn = options.now ?? Date.now;
  let expectedHash: Promise<string> | undefined;

  function definitionHash(): Promise<string> {
    if (expectedHash === undefined) {
      const pending = hashDefinition(definition);
      pending.catch(() => {
        if (expectedHash === pending) expectedHash = undefined;
      });
      expectedHash = pending;
    }
    return expectedHash;
  }

  return async function handle(request: Request): Promise<Response> {
    try {
      if (request.method !== 'POST') {
        return jsonResponse(405, errorBody([issue('submission/method-not-allowed', '', 'Use POST')]), {
          allow: 'POST',
        });
      }
      if (!isJsonContentType(request.headers.get('content-type'))) {
        return jsonResponse(415, errorBody([issue('submission/unsupported-media-type', '', 'Use application/json')]));
      }
      const read = await readBody(request, maxBodyBytes);
      if (read.kind === 'too-large') {
        return jsonResponse(413, errorBody([issue('submission/body-too-large', '', 'Send a smaller body')]));
      }
      if (read.kind === 'read-error') {
        return jsonResponse(400, errorBody([issue('submission/invalid-json', '', 'Send a JSON object body')]));
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(utf8Decoder.decode(read.bytes));
      } catch {
        return jsonResponse(400, errorBody([issue('submission/invalid-json', '', 'Send a JSON object body')]));
      }
      let expected: string;
      try {
        expected = await definitionHash();
      } catch {
        return internalError();
      }
      if (isPlainRecord(parsed)) {
        const descriptor = Object.getOwnPropertyDescriptor(parsed, 'definitionHash');
        const provided = descriptor && 'value' in descriptor ? descriptor.value : undefined;
        if (typeof provided !== 'string' || provided !== expected) {
          return jsonResponse(
            409,
            errorBody([
              issue('submission/hash-mismatch', '/definitionHash', 'Reload the survey; the definition changed'),
            ]),
          );
        }
      }
      let validation: ReturnType<typeof validateSubmission>;
      try {
        validation = validateSubmission(
          definition,
          parsed,
          maxClientBytes === undefined ? { types: options.types } : { maxClientBytes, types: options.types },
        );
      } catch {
        return internalError();
      }
      if (!validation.ok) {
        return jsonResponse(400, errorBody(validation.issues, validation.truncated));
      }
      const now = nowFn();
      const clean = validation.clean;
      for (const guard of guards) {
        let result;
        try {
          result = await guard.check({ request, submission: clean, now });
        } catch {
          return internalError();
        }
        if (result.ok) continue;
        const rejection = result as GuardRejection;
        const status =
          typeof rejection.status === 'number' &&
          Number.isInteger(rejection.status) &&
          rejection.status >= 400 &&
          rejection.status <= 599
            ? rejection.status
            : 400;
        return jsonResponse(status, errorBody([rejection.issue]), rejection.headers);
      }
      let submitted: SubmitResult;
      try {
        submitted = await onSubmit(clean, { request, now });
      } catch {
        return internalError();
      }
      if (submitted instanceof Response) return submitted;
      return jsonResponse(200, { ok: true });
    } catch {
      return internalError();
    }
  };
}

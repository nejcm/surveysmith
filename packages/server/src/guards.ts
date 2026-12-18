import type { Issue, Submission } from '@surveysmith/core';
import { issue } from './issues';
import type { RateLimiter } from './limiter';
import { verifyStartToken } from './token';

export type GuardApproval = { ok: true };
export type GuardHeaders = Headers | Record<string, string> | [string, string][];

export type GuardRejection = {
  ok: false;
  issue: Issue;
  status?: number;
  headers?: GuardHeaders;
};
export type GuardResult = GuardApproval | GuardRejection;
export type GuardContext = {
  request: Request;
  submission: Submission;
  now: number;
};
export type Guard = {
  name: string;
  check(context: GuardContext): GuardResult | Promise<GuardResult>;
};

export const DEFAULT_HONEYPOT_FIELD = 'honeypot';
export const DEFAULT_MIN_TIME_SECONDS = 3;
export const DEFAULT_TURNSTILE_FIELD = 'cf-turnstile-response';
export const DEFAULT_TURNSTILE_TIMEOUT_MS = 5000;
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_TOKEN_MAX_LENGTH = 2048;
export const DEFAULT_RATE_LIMIT_RETRY_AFTER_SECONDS = 60;

function reject(issueValue: Issue, options?: { status?: number; headers?: GuardHeaders }): GuardRejection {
  const result: GuardRejection = { ok: false, issue: issueValue };
  if (options?.status !== undefined) result.status = options.status;
  if (options?.headers !== undefined) result.headers = options.headers;
  return result;
}

function clientField(submission: Submission, field: string): unknown {
  const client = submission.meta.client;
  if (typeof client !== 'object' || client === null || Array.isArray(client)) return undefined;
  if (!Object.hasOwn(client, field)) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(client, field);
  return descriptor && 'value' in descriptor ? descriptor.value : undefined;
}

export type HoneypotOptions = { field?: string };

export function honeypot(options: HoneypotOptions = {}): Guard {
  const field = options.field ?? DEFAULT_HONEYPOT_FIELD;
  if (typeof field !== 'string' || field.length === 0) {
    throw new TypeError('honeypot field must be a non-empty string');
  }
  return {
    name: 'honeypot',
    check({ submission }) {
      const value = clientField(submission, field);
      if (value === undefined || value === null || value === '') return { ok: true };
      return reject(issue('submission/honeypot', '', 'Leave the hidden anti-bot field empty'));
    },
  };
}

export type MinTimeOptions = {
  secret: string;
  seconds?: number;
  now?: () => number;
};

function minTimeIssue(): Issue {
  return issue('submission/min-time', '/meta/startToken', 'Reload the survey and submit again');
}

export function minTime(options: MinTimeOptions): Guard {
  if (typeof options?.secret !== 'string' || options.secret.length === 0) {
    throw new TypeError('minTime secret must be a non-empty string');
  }
  const secret = options.secret;
  const seconds = options.seconds ?? DEFAULT_MIN_TIME_SECONDS;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    throw new TypeError('minTime seconds must be a non-negative finite number');
  }
  const nowFn = options.now ?? Date.now;
  return {
    name: 'minTime',
    async check({ submission }) {
      const token = submission.meta.startToken;
      if (typeof token !== 'string' || token.length === 0) return reject(minTimeIssue());
      let valid = false;
      try {
        valid = await verifyStartToken(token, secret, { minSeconds: seconds, now: nowFn() });
      } catch {
        valid = false;
      }
      return valid ? { ok: true } : reject(minTimeIssue());
    },
  };
}

export type TurnstileFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export type TurnstileOptions = {
  secret: string;
  field?: string;
  fetch?: TurnstileFetch;
  timeoutMs?: number;
  remoteip?: (request: Request) => string | undefined;
};

function turnstileFailed(): Issue {
  return issue('submission/turnstile-failed', '', 'Complete the human check');
}

export function turnstile(options: TurnstileOptions): Guard {
  if (typeof options?.secret !== 'string' || options.secret.length === 0) {
    throw new TypeError('turnstile secret must be a non-empty string');
  }
  const secret = options.secret;
  const field = options.field ?? DEFAULT_TURNSTILE_FIELD;
  if (typeof field !== 'string' || field.length === 0) {
    throw new TypeError('turnstile field must be a non-empty string');
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TURNSTILE_TIMEOUT_MS;
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new TypeError('turnstile timeoutMs must be a positive number');
  }
  const injectedFetch = options.fetch;
  const remoteip = options.remoteip;
  return {
    name: 'turnstile',
    async check({ request, submission }) {
      const token = clientField(submission, field);
      if (typeof token !== 'string' || token.length === 0 || token.length > TURNSTILE_TOKEN_MAX_LENGTH) {
        return reject(turnstileFailed());
      }
      let remote: string | undefined;
      if (remoteip) {
        try {
          const value = remoteip(request);
          if (typeof value === 'string' && value.length > 0) remote = value;
        } catch {
          remote = undefined;
        }
      }
      const payload: Record<string, string> = { secret, response: token };
      if (remote !== undefined) payload.remoteip = remote;
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      let success = false;
      try {
        const fetchImpl =
          injectedFetch ?? ((input: string | URL | Request, init?: RequestInit) => globalThis.fetch(input, init));
        const work = (async () => {
          const response = await fetchImpl(TURNSTILE_VERIFY_URL, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
            signal: controller.signal,
          });
          if (!response.ok) return false;
          const parsed: unknown = await response.json();
          return (
            typeof parsed === 'object' &&
            parsed !== null &&
            !Array.isArray(parsed) &&
            (parsed as { success?: unknown }).success === true
          );
        })();
        work.catch(() => undefined);
        const timeout = new Promise<boolean>((resolve) => {
          timer = setTimeout(() => {
            controller.abort();
            resolve(false);
          }, timeoutMs);
        });
        success = await Promise.race([work, timeout]);
      } catch {
        success = false;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      return success ? { ok: true } : reject(turnstileFailed());
    },
  };
}

export type RateLimitKey = string | ((request: Request) => string);

export type RateLimitOptions = {
  limiter: RateLimiter;
  key?: RateLimitKey;
  retryAfterSeconds?: number;
};

export function defaultRateLimitKey(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf !== null && cf.trim() !== '') return cf.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded !== null) {
    const first = forwarded.split(',', 1)[0]?.trim();
    if (first) return first;
  }
  return 'anonymous';
}

export function rateLimit(options: RateLimitOptions): Guard {
  if (typeof options?.limiter !== 'object' || options.limiter === null || typeof options.limiter.limit !== 'function') {
    throw new TypeError('rateLimit limiter must provide a limit() method');
  }
  const limiter = options.limiter;
  const keyOption = options.key;
  if (keyOption !== undefined && typeof keyOption !== 'string' && typeof keyOption !== 'function') {
    throw new TypeError('rateLimit key must be a string or function');
  }
  if (typeof keyOption === 'string' && keyOption.length === 0) {
    throw new TypeError('rateLimit key must be a non-empty string');
  }
  const retryAfterSeconds = options.retryAfterSeconds ?? DEFAULT_RATE_LIMIT_RETRY_AFTER_SECONDS;
  if (!Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 0) {
    throw new TypeError('rateLimit retryAfterSeconds must be a non-negative integer');
  }
  return {
    name: 'rateLimit',
    async check({ request }) {
      let key: string;
      if (typeof keyOption === 'function') key = keyOption(request);
      else if (typeof keyOption === 'string') key = keyOption;
      else key = defaultRateLimitKey(request);
      const normalized = typeof key === 'string' && key.length > 0 ? key : 'anonymous';
      const outcome = await limiter.limit({ key: normalized });
      if (outcome && outcome.success === true) return { ok: true };
      return reject(issue('submission/rate-limited', '', 'Retry later'), {
        status: 429,
        headers: { 'retry-after': String(retryAfterSeconds) },
      });
    },
  };
}

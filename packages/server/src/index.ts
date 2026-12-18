export const packageName = '@surveysmith/server';

export { DEFAULT_MAX_BODY_BYTES, createSubmitHandler } from './handler';
export type { SubmitContext, SubmitHandler, SubmitHandlerOptions, SubmitResult } from './handler';
export {
  DEFAULT_HONEYPOT_FIELD,
  DEFAULT_MIN_TIME_SECONDS,
  DEFAULT_RATE_LIMIT_RETRY_AFTER_SECONDS,
  DEFAULT_TURNSTILE_FIELD,
  DEFAULT_TURNSTILE_TIMEOUT_MS,
  TURNSTILE_TOKEN_MAX_LENGTH,
  TURNSTILE_VERIFY_URL,
  defaultRateLimitKey,
  honeypot,
  minTime,
  rateLimit,
  turnstile,
} from './guards';
export type {
  Guard,
  GuardApproval,
  GuardContext,
  GuardRejection,
  GuardResult,
  HoneypotOptions,
  MinTimeOptions,
  RateLimitKey,
  RateLimitOptions,
  TurnstileFetch,
  TurnstileOptions,
} from './guards';
export { createMemoryRateLimiter } from './limiter';
export type { MemoryRateLimiter, MemoryRateLimiterOptions, RateLimiter, RateLimitResult } from './limiter';
export { START_TOKEN_MAX_AGE_SECONDS, issueStartToken } from './token';
export type { GuardHeaders } from './guards';

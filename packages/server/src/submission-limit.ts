import type { Guard } from './guards.js';
import { issue } from './issues.js';
import { bytesToHex, importKey } from './token.js';

export type SubmissionLimitSetting = 'unlimited' | { max: number; windowSeconds?: number };

export type SubmissionLimitStore = {
  consume(input: { key: string; max: number; windowSeconds: number | undefined; nowSeconds: number }): Promise<boolean>;
};

export type SubmissionLimitOptions = {
  limit: string | SubmissionLimitSetting;
  secret: string;
  store: SubmissionLimitStore;
  ip?: (request: Request) => string | undefined;
  retryAfterSeconds?: number;
};

export type MemorySubmissionLimitStoreOptions = { maxKeys?: number };

export type MemorySubmissionLimitStore = SubmissionLimitStore & { reset(): void };

const FOREVER_RETRY_AFTER_SECONDS = 86_400;

export function parseSubmissionLimit(raw: string): SubmissionLimitSetting {
  const match = typeof raw === 'string' ? /^(?:unlimited|([1-9]\d{0,5})(?:\/([1-9]\d{0,8}))?)$/.exec(raw) : null;
  if (match === null) {
    throw new TypeError(`submission limit must be unlimited, N or N/SECONDS, got ${JSON.stringify(raw)}`);
  }
  if (match[1] === undefined) return 'unlimited';
  const max = Number(match[1]);
  return match[2] === undefined ? { max } : { max, windowSeconds: Number(match[2]) };
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

function checkedSetting(setting: unknown): SubmissionLimitSetting {
  if (typeof setting === 'string') return parseSubmissionLimit(setting);
  if (typeof setting === 'object' && setting !== null) {
    const { max, windowSeconds } = setting as { max?: unknown; windowSeconds?: unknown };
    if (isPositiveInteger(max) && (windowSeconds === undefined || isPositiveInteger(windowSeconds))) {
      return windowSeconds === undefined ? { max } : { max, windowSeconds };
    }
  }
  throw new TypeError('submissionLimit limit must be "unlimited", "N", "N/SECONDS" or { max, windowSeconds? }');
}

const IPV4_OCTET = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
const IPV6_GROUP = /^[0-9a-f]{1,4}$/;

function ipv4Octets(text: string): number[] | undefined {
  const parts = text.split('.');
  return parts.length === 4 && parts.every((part) => IPV4_OCTET.test(part)) ? parts.map(Number) : undefined;
}

function ipv6Groups(text: string): number[] | undefined {
  const halves = text.split('::');
  if (halves.length > 2) return undefined;
  const [left, right = []] = halves.map((half) => (half === '' ? [] : half.split(':')));
  const tail = halves.length === 2 ? right : left!;
  const embedded = tail.at(-1);
  if (embedded?.includes('.')) {
    const octets = ipv4Octets(embedded);
    if (octets === undefined) return undefined;
    tail.splice(-1, 1, ((octets[0]! << 8) | octets[1]!).toString(16), ((octets[2]! << 8) | octets[3]!).toString(16));
  }
  const missing = 8 - left!.length - right.length;
  if (halves.length === 2 ? missing < 1 : missing !== 0) return undefined;
  const groups = [...left!, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...right];
  return groups.every((group) => IPV6_GROUP.test(group))
    ? groups.map((group) => Number.parseInt(group, 16))
    : undefined;
}

function clientNetwork(ip: string): string {
  const address = ip.trim().toLowerCase();
  const ipv4 = ipv4Octets(address);
  if (ipv4 !== undefined) return ipv4.join('.');
  const groups = ipv6Groups(address);
  if (groups === undefined) throw new Error('submissionLimit could not parse the client address');
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff) {
    return [groups[6]! >> 8, groups[6]! & 0xff, groups[7]! >> 8, groups[7]! & 0xff].join('.');
  }
  return `${groups
    .slice(0, 4)
    .map((group) => group.toString(16))
    .join(':')}::/64`;
}

function connectingIp(request: Request): string | undefined {
  return request.headers.get('cf-connecting-ip')?.trim();
}

const encoder = new TextEncoder();

export function submissionLimit(options: SubmissionLimitOptions): Guard {
  const setting = checkedSetting(options?.limit);
  if (typeof options.secret !== 'string' || options.secret.length === 0) {
    throw new TypeError('submissionLimit secret must be a non-empty string');
  }
  const store = options.store;
  if (typeof store !== 'object' || store === null || typeof store.consume !== 'function') {
    throw new TypeError('submissionLimit store must provide a consume() method');
  }
  const ipOf = options.ip ?? connectingIp;
  if (typeof ipOf !== 'function') throw new TypeError('submissionLimit ip must be a function');
  const retryAfterSeconds =
    options.retryAfterSeconds ?? (setting === 'unlimited' ? 0 : (setting.windowSeconds ?? FOREVER_RETRY_AFTER_SECONDS));
  if (!Number.isSafeInteger(retryAfterSeconds) || retryAfterSeconds < 0) {
    throw new TypeError('submissionLimit retryAfterSeconds must be a non-negative integer');
  }
  if (setting === 'unlimited') return { name: 'submissionLimit', check: () => ({ ok: true }) };
  const { max, windowSeconds } = setting;
  const secret = options.secret;
  let hmacKey: Promise<CryptoKey> | undefined;
  return {
    name: 'submissionLimit',
    async check({ request, submission, now }) {
      const ip = ipOf(request);
      if (typeof ip !== 'string') throw new Error('submissionLimit has no client address');
      const surveyId = submission.surveyId;
      if (typeof surveyId !== 'string' || surveyId === '') throw new Error('submissionLimit has no survey id');
      hmacKey ??= importKey(secret);
      const scope = JSON.stringify([surveyId, clientNetwork(ip)]);
      const mac = await crypto.subtle.sign('HMAC', await hmacKey, encoder.encode(`submission-limit:${scope}`));
      const key = bytesToHex(new Uint8Array(mac));
      if ((await store.consume({ key, max, windowSeconds, nowSeconds: Math.floor(now / 1000) })) === true)
        return { ok: true };
      return {
        ok: false,
        issue: issue('submission/rate-limited', '', 'Retry later'),
        status: 429,
        headers: { 'retry-after': String(retryAfterSeconds) },
      };
    },
  };
}

// shortcut: process-local and evicts the oldest key past maxKeys, so forever limits reset; use a shared store in production.
export function createMemorySubmissionLimitStore(
  options: MemorySubmissionLimitStoreOptions = {},
): MemorySubmissionLimitStore {
  const maxKeys = options.maxKeys ?? 10_000;
  if (!Number.isSafeInteger(maxKeys) || maxKeys <= 0) {
    throw new TypeError('memory submission limit store maxKeys must be a positive integer');
  }
  const entries = new Map<string, { count: number; windowStart?: number }>();
  return {
    async consume({ key, max, windowSeconds, nowSeconds }) {
      let entry = entries.get(key);
      if (
        entry !== undefined &&
        windowSeconds !== undefined &&
        nowSeconds >= (entry.windowStart ?? 0) + windowSeconds
      ) {
        entries.delete(key);
        entry = undefined;
      }
      if (entry === undefined) {
        if (entries.size >= maxKeys) {
          const oldest = entries.keys().next();
          if (!oldest.done) entries.delete(oldest.value);
        }
        entries.set(key, windowSeconds === undefined ? { count: 1 } : { count: 1, windowStart: nowSeconds });
        return true;
      }
      if (entry.count >= max) return false;
      entry.count += 1;
      return true;
    },
    reset() {
      entries.clear();
    },
  };
}

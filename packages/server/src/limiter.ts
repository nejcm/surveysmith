export type RateLimitResult = { success: boolean };

export type RateLimiter = {
  limit(input: { key: string }): Promise<RateLimitResult>;
};

export type MemoryRateLimiterOptions = {
  limit: number;
  windowMs?: number;
  maxKeys?: number;
  now?: () => number;
};

export type MemoryRateLimiter = RateLimiter & { reset(): void };

export function createMemoryRateLimiter(options: MemoryRateLimiterOptions): MemoryRateLimiter {
  if (!Number.isSafeInteger(options.limit) || options.limit <= 0) {
    throw new TypeError('memory rate limiter limit must be a positive integer');
  }
  const limit = options.limit;
  const windowMs = options.windowMs ?? 60_000;
  if (typeof windowMs !== 'number' || !Number.isFinite(windowMs) || windowMs <= 0) {
    throw new TypeError('memory rate limiter windowMs must be a positive number');
  }
  const maxKeys = options.maxKeys ?? 10_000;
  if (!Number.isSafeInteger(maxKeys) || maxKeys <= 0) {
    throw new TypeError('memory rate limiter maxKeys must be a positive integer');
  }
  const nowFn = options.now ?? Date.now;
  const windows = new Map<string, { count: number; resetAt: number }>();
  return {
    async limit(input) {
      const key = typeof input?.key === 'string' ? input.key : '';
      const now = nowFn();
      let entry = windows.get(key);
      if (entry !== undefined && now >= entry.resetAt) {
        windows.delete(key);
        entry = undefined;
      }
      if (entry === undefined) {
        if (windows.size >= maxKeys) {
          const oldest = windows.keys().next();
          if (!oldest.done) windows.delete(oldest.value);
        }
        windows.set(key, { count: 1, resetAt: now + windowMs });
        return { success: true };
      }
      if (entry.count >= limit) return { success: false };
      entry.count += 1;
      return { success: true };
    },
    reset() {
      windows.clear();
    },
  };
}

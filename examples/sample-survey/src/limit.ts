import type { RateLimiter } from '@surveysmith/server';
import type { D1Database } from './env';

export type SubmissionLimit = 'unlimited' | { max: number; windowSeconds?: number };

export function parseSubmissionLimit(raw: string | undefined): SubmissionLimit {
  const value = raw ?? 'unlimited';
  const match = /^(?:unlimited|([1-9]\d{0,5})(?:\/([1-9]\d{0,8}))?)$/.exec(value);
  if (match === null)
    throw new TypeError(`SUBMISSION_LIMIT must be unlimited, N or N/SECONDS, got ${JSON.stringify(value)}`);
  if (match[1] === undefined) return 'unlimited';
  const max = Number(match[1]);
  return match[2] === undefined ? { max } : { max, windowSeconds: Number(match[2]) };
}

function ipv6Network(ip: string): string {
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) throw new Error('invalid IPv6 address');
  const left = halves[0] === '' ? [] : halves[0]!.split(':');
  const right = halves[1] === undefined || halves[1] === '' ? [] : halves[1].split(':');
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) throw new Error('invalid IPv6 address');
  const groups = [...left, ...Array<string>(halves.length === 1 ? 0 : missing).fill('0'), ...right];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) throw new Error('invalid IPv6 address');
  return `${groups
    .slice(0, 4)
    .map((group) => Number.parseInt(group, 16).toString(16))
    .join(':')}::/64`;
}

export function clientNetwork(request: Request): string {
  const ip = request.headers.get('cf-connecting-ip')?.trim() ?? '';
  if (ip === '') throw new Error('missing CF-Connecting-IP');
  const ipv4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (ipv4 !== null) return ipv4[1]!;
  return ipv6Network(ip);
}

const encoder = new TextEncoder();

export async function submissionLimitKey(network: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(`submission-limit:${network}`));
  return Array.from(new Uint8Array(mac), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const CONSUME_SQL = `INSERT INTO submission_limits (key, window_start, count) VALUES (?1, ?2, 1)
ON CONFLICT (key) DO UPDATE SET count = count + 1 WHERE count < ?3
RETURNING count`;

export function createD1SubmissionLimiter(
  db: D1Database,
  limit: Exclude<SubmissionLimit, 'unlimited'>,
  secret: string,
  now: () => number = Date.now,
): RateLimiter {
  return {
    async limit({ key }) {
      const hashed = await submissionLimitKey(key, secret);
      const nowSeconds = Math.floor(now() / 1000);
      const statements = [];
      if (limit.windowSeconds !== undefined) {
        statements.push(
          db.prepare('DELETE FROM submission_limits WHERE window_start <= ?').bind(nowSeconds - limit.windowSeconds),
        );
      }
      const windowStart = limit.windowSeconds === undefined ? 0 : nowSeconds;
      statements.push(db.prepare(CONSUME_SQL).bind(hashed, windowStart, limit.max));
      const results = await db.batch(statements);
      return { success: (results.at(-1)?.results?.length ?? 0) > 0 };
    },
  };
}

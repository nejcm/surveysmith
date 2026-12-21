const encoder = new TextEncoder();
const TOKEN_VERSION = 'v1';
const TOKEN_PATTERN = /^v1\.(0|[1-9]\d{0,15})\.([0-9a-f]{64})$/;

export const START_TOKEN_MAX_AGE_SECONDS = 24 * 60 * 60;
const START_TOKEN_MAX_AGE_MS = START_TOKEN_MAX_AGE_SECONDS * 1000;

function subtle(): SubtleCrypto {
  const crypto = (globalThis as { crypto?: Crypto }).crypto;
  if (!crypto || !crypto.subtle) throw new Error('Web Crypto is unavailable');
  return crypto.subtle;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

function hexToBytes(hex: string): Uint8Array {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function timingSafeEqual(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let diff = 0;
  for (let index = 0; index < left.length; index += 1) {
    diff |= left[index]! ^ right[index]!;
  }
  return diff === 0;
}

function assertSecret(secret: unknown): asserts secret is string {
  if (typeof secret !== 'string' || secret.length === 0) {
    throw new TypeError('start token secret must be a non-empty string');
  }
}

export async function importKey(secret: string): Promise<CryptoKey> {
  return subtle().importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

export async function issueStartToken(secret: string, now = Date.now()): Promise<string> {
  assertSecret(secret);
  if (!Number.isSafeInteger(now) || now < 0) throw new TypeError('start token time must be a non-negative integer');
  const data = `${TOKEN_VERSION}.${now}`;
  const key = await importKey(secret);
  const signature = new Uint8Array(await subtle().sign('HMAC', key, encoder.encode(data)));
  return `${data}.${bytesToHex(signature)}`;
}

export async function verifyStartToken(
  token: string,
  secret: string,
  options: { minSeconds: number; now: number },
): Promise<boolean> {
  assertSecret(secret);
  if (typeof token !== 'string') return false;
  const match = TOKEN_PATTERN.exec(token);
  if (!match) return false;
  const timestampRaw = match[1]!;
  const timestamp = Number(timestampRaw);
  if (!Number.isSafeInteger(timestamp)) return false;
  const provided = hexToBytes(match[2]!);
  const data = `${TOKEN_VERSION}.${timestampRaw}`;
  const key = await importKey(secret);
  const expected = new Uint8Array(await subtle().sign('HMAC', key, encoder.encode(data)));
  if (!timingSafeEqual(expected, provided)) return false;
  const age = options.now - timestamp;
  if (!Number.isFinite(age)) return false;
  if (age < options.minSeconds * 1000) return false;
  if (age > START_TOKEN_MAX_AGE_MS) return false;
  return true;
}

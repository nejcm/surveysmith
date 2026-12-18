import type { SurveyDefinition } from './types.generated';

function compareKeys(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function serializeValue(value: unknown, stripRootSchema: boolean): string {
  if (value === undefined) return 'null';
  if (value === null) return 'null';
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => serializeValue(item, false)).join(',')}]`;
  }
  if (kind === 'object') {
    const object = value as Record<string, unknown>;
    const keys = Object.keys(object)
      .filter((key) => object[key] !== undefined && !(stripRootSchema && key === '$schema'))
      .toSorted(compareKeys);
    const entries = keys.map((key) => `${JSON.stringify(key)}:${serializeValue(object[key], false)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function canonicalJson(value: unknown, stripRootSchema = false): string {
  return serializeValue(value, stripRootSchema);
}

type SubtleLike = {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
};

type TextEncoderLike = {
  new (): { encode(input: string): Uint8Array };
};

export async function hashDefinition(def: SurveyDefinition): Promise<string> {
  const runtime = globalThis as unknown as {
    crypto?: { subtle?: SubtleLike };
    TextEncoder?: TextEncoderLike;
  };
  const subtle = runtime.crypto?.subtle;
  const Encoder = runtime.TextEncoder;
  if (!subtle) throw new Error('hashDefinition: Web Crypto is unavailable');
  if (!Encoder) throw new Error('hashDefinition: TextEncoder is unavailable');
  const bytes = new Encoder().encode(canonicalJson(def, true));
  const digest = await subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `sha256:${hex}`;
}

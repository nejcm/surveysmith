import type { SurveyDefinition } from './types.generated.js';

function compareKeys(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function serializeValue(value: unknown, stripRootSchema: boolean, ancestors: Set<object>): string {
  if (value === undefined || value === null) return 'null';
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean') return JSON.stringify(value);
  if (kind === 'function' || kind === 'symbol') return 'null';
  if (Array.isArray(value)) {
    if (ancestors.has(value)) throw new TypeError('circular');
    ancestors.add(value);
    const parts: string[] = [];
    for (let index = 0; index < value.length; index += 1) {
      parts.push(serializeValue(value[index], false, ancestors));
    }
    ancestors.delete(value);
    return `[${parts.join(',')}]`;
  }
  if (kind === 'object') {
    if (ancestors.has(value)) throw new TypeError('circular');
    ancestors.add(value);
    const object = value as Record<string, unknown>;
    const keys = Object.keys(object)
      .filter((key) => {
        const entry = object[key];
        return (
          entry !== undefined &&
          typeof entry !== 'function' &&
          typeof entry !== 'symbol' &&
          !(stripRootSchema && key === '$schema')
        );
      })
      .toSorted(compareKeys);
    const entries = keys.map((key) => `${JSON.stringify(key)}:${serializeValue(object[key], false, ancestors)}`);
    ancestors.delete(value);
    return `{${entries.join(',')}}`;
  }
  return 'null';
}

export function canonicalJson(value: unknown, stripRootSchema = false): string {
  return serializeValue(value, stripRootSchema, new Set<object>());
}

type SubtleLike = {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
};

declare const TextEncoder: { new (): { encode(input: string): Uint8Array } };

export async function hashDefinition(def: SurveyDefinition): Promise<string> {
  const subtle = (globalThis as unknown as { crypto?: { subtle?: SubtleLike } }).crypto?.subtle;
  if (!subtle) throw new Error('No Web Crypto');
  if (typeof TextEncoder === 'undefined') throw new Error('No TextEncoder');
  const bytes = new TextEncoder().encode(canonicalJson(def, true));
  const digest = await subtle.digest('SHA-256', bytes);
  let hex = '';
  for (const byte of new Uint8Array(digest)) hex += byte.toString(16).padStart(2, '0');
  return `sha256:${hex}`;
}

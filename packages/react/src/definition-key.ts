import type { SurveyDefinition } from '@nejcm/surveysmith-core';

// Kept local to avoid expanding the @nejcm/surveysmith-core or @nejcm/surveysmith-core/adapter public API and bundle budgets with canonicalJson.
function serialize(value: unknown, ancestors: Set<object>): string {
  if (value === undefined || value === null) return 'null';
  const kind = typeof value;
  if (kind === 'string' || kind === 'number' || kind === 'boolean') return JSON.stringify(value);
  if (kind === 'function' || kind === 'symbol' || kind !== 'object') return 'null';
  if (ancestors.has(value)) throw new TypeError('circular');
  ancestors.add(value);
  let out: string;
  if (Array.isArray(value)) {
    const parts: string[] = [];
    for (let index = 0; index < value.length; index += 1) parts.push(serialize(value[index], ancestors));
    out = `[${parts.join(',')}]`;
  } else {
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => {
        const entry = record[key];
        return entry !== undefined && typeof entry !== 'function' && typeof entry !== 'symbol';
      })
      .toSorted();
    out = `{${keys.map((key) => `${JSON.stringify(key)}:${serialize(record[key], ancestors)}`).join(',')}}`;
  }
  ancestors.delete(value);
  return out;
}

export function canonicalValue(value: unknown): string {
  return serialize(value, new Set());
}

export function definitionKey(definition: SurveyDefinition): string {
  const root = { ...(definition as unknown as Record<string, unknown>) };
  delete root.$schema;
  return canonicalValue(root);
}

export function normalizePrefillFragment(fragment: string): string {
  const stripped = fragment.startsWith('#') ? fragment.slice(1) : fragment;
  return stripped.startsWith('prefill=') ? `#${stripped}` : '';
}

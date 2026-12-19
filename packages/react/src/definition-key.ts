import type { SurveyDefinition } from '@surveysmith/core';

export function canonicalValue(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined ? 'null' : canonicalValue(item))).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .toSorted();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalValue(record[key])}`).join(',')}}`;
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

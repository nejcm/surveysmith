import type { HiddenValues, SurveyDefinition } from '@surveysmith/core';

function setHidden(out: HiddenValues, key: string, value: string): void {
  if (key === '__proto__') {
    Object.defineProperty(out, key, { value, enumerable: true, writable: true, configurable: true });
    return;
  }
  out[key] = value;
}

function allowed(field: { values?: string[] }, value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  return field.values === undefined || field.values.includes(value);
}

function own(source: HiddenValues, key: string): unknown {
  if (!Object.hasOwn(source, key)) return undefined;
  return source[key];
}

export function sanitizeHidden(def: SurveyDefinition, source: HiddenValues): HiddenValues {
  const out: HiddenValues = {};
  for (const field of def.hidden ?? []) {
    const value = own(source, field.id);
    if (allowed(field, value)) setHidden(out, field.id, value);
  }
  return out;
}

export function readHiddenFields(def: SurveyDefinition, search: string, extra?: HiddenValues): HiddenValues {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const values: HiddenValues = {};
  for (const field of def.hidden ?? []) {
    for (const value of params.getAll(field.id)) {
      if (allowed(field, value)) {
        setHidden(values, field.id, value);
        break;
      }
    }
  }
  if (extra) {
    for (const field of def.hidden ?? []) {
      const value = own(extra, field.id);
      if (allowed(field, value)) setHidden(values, field.id, value);
    }
  }
  return sanitizeHidden(def, values);
}

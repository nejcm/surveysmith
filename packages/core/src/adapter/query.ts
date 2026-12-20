import { declaredHidden, isAllowedHiddenValue, ownProp, setOwn } from '../record.js';
import type { SurveyDefinition } from '../types.generated.js';
import type { HiddenValues } from '../types.js';

declare const URLSearchParams: { new (init?: string): { getAll(name: string): string[] } };

export function sanitizeHidden(def: SurveyDefinition, source: HiddenValues): HiddenValues {
  return declaredHidden(def, source);
}

export function readHiddenFields(def: SurveyDefinition, search: string, extra?: HiddenValues): HiddenValues {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const values: HiddenValues = {};
  for (const field of def.hidden ?? []) {
    for (const value of params.getAll(field.id)) {
      if (isAllowedHiddenValue(field, value)) {
        setOwn(values, field.id, value);
        break;
      }
    }
  }
  if (extra) {
    for (const field of def.hidden ?? []) {
      const value = ownProp(extra, field.id);
      if (isAllowedHiddenValue(field, value)) setOwn(values, field.id, value);
    }
  }
  return sanitizeHidden(def, values);
}

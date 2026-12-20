import type { SurveyDefinition } from './types.generated.js';
import type { HiddenValues, Issue } from './types.js';

export const TEXT_LIMIT = 5000;

export function escapePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

export function setOwn(object: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(object, key, { value, enumerable: true, writable: true, configurable: true });
    return;
  }
  object[key] = value;
}

export function deleteKey(object: Record<string, unknown>, key: string): void {
  Reflect.deleteProperty(object, key);
}

export function answerIssue(code: string, path: string, message: string, hint?: string): Issue {
  return hint === undefined
    ? { code, severity: 'error', path, message }
    : { code, severity: 'error', path, message, hint };
}

export function ownProp(object: unknown, key: string): unknown {
  if (typeof object !== 'object' || object === null) return undefined;
  try {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    return descriptor && 'value' in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

export function isAccessor(object: unknown, key: string): boolean {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(object, key);
    return descriptor !== undefined && !('value' in descriptor);
  } catch {
    return true;
  }
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  try {
    const prototype = Object.getPrototypeOf(value);
    return prototype === Object.prototype || prototype === null;
  } catch {
    return false;
  }
}

export function isAllowedHiddenValue(field: { values?: string[] }, value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    (field.values === undefined || (Array.isArray(field.values) && field.values.includes(value)))
  );
}

export function declaredHidden(def: SurveyDefinition, source: HiddenValues | undefined): HiddenValues {
  const out: HiddenValues = {};
  if (typeof source !== 'object' || source === null) return out;
  for (const field of def.hidden ?? []) {
    const value = ownProp(source, field.id);
    if (isAllowedHiddenValue(field, value)) setOwn(out, field.id, value);
  }
  return out;
}

export function codePointLength(value: string): number {
  let length = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) index += 1;
    }
    length += 1;
  }
  return length;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isNearInteger(value: number): boolean {
  return Math.abs(value - Math.round(value)) <= 1e-9;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (daysInMonth[month - 1] ?? 0);
}

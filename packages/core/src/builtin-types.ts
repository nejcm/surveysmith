import type {
  Question,
  QuestionAgree,
  QuestionBoolean,
  QuestionDate,
  QuestionDropdown,
  QuestionGrid,
  QuestionLongtext,
  QuestionMulti,
  QuestionNumber,
  QuestionNps,
  QuestionRanking,
  QuestionRating,
  QuestionSingle,
  QuestionSlider,
  QuestionText,
} from './types.generated.js';
import type { Answers, Issue } from './types.js';
import {
  answerIssue,
  codePointLength,
  deleteKey,
  escapePointerSegment,
  isAccessor,
  isFiniteNumber,
  isNearInteger,
  isPlainObject,
  isValidDateString,
  ownProp,
  setOwn,
  TEXT_LIMIT,
} from './record.js';

export type AnswerState = {
  answered: boolean;
  value: unknown;
  missing: boolean;
};

type BuiltinTypeName = Question['type'];

type BuiltinType<Q extends Question = Question> = {
  isEmpty(value: unknown): boolean;
  accepts(value: unknown, question: Q): boolean;
  validate(question: Q, answers: Answers, root: string): Issue[];
  clean(value: unknown, question: Q): unknown;
  operators: 'none' | 'answered' | 'equality' | 'ordering';
  contains?: true;
  display?: true;
  other?(value: unknown): boolean;
  state?(question: Q, answers: Answers): AnswerState;
  isClear?(value: unknown): boolean;
  set?(question: Q, id: string, value: unknown, current: Answers, target: Answers): void;
  canonical?(value: unknown, question: Q): unknown;
};

export const VALIDATION_ISSUE_LIMIT = 101;

export function defaultIsEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  return Array.isArray(value) && value.length === 0;
}

export function isOtherEnabled(question: Question): boolean {
  return Object.hasOwn(question, 'other') && (question as unknown as { other?: unknown }).other === true;
}

export function otherTextValue(answers: Answers, id: string): string | undefined {
  const raw = ownProp(answers, `${id}.other`);
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

export function missingState(value: unknown): AnswerState {
  return { answered: false, value, missing: true };
}

export function invalidState(value: unknown): AnswerState {
  return { answered: false, value, missing: false };
}

export function answeredState(value: unknown): AnswerState {
  return { answered: true, value, missing: false };
}

export function gridRowAnswerState(grid: QuestionGrid, rowValue: string, answers: Answers): AnswerState {
  const raw = ownProp(answers, grid.id);
  if (raw === undefined) return missingState(undefined);
  if (!isPlainObject(raw)) return invalidState(undefined);
  const value = ownProp(raw, rowValue);
  if (grid.mode === 'single') {
    if (value === undefined || value === '') return missingState(value);
    if (typeof value !== 'string') return invalidState(value);
    return answeredState(value);
  }
  if (value === undefined || (Array.isArray(value) && value.length === 0)) return missingState(value);
  if (!Array.isArray(value)) return invalidState(value);
  return answeredState(value);
}

function gridQuestionAnswerState(question: QuestionGrid, answers: Answers): AnswerState {
  const raw = ownProp(answers, question.id);
  if (raw === undefined) return missingState(raw);
  if (!isPlainObject(raw)) return invalidState(raw);
  const rowStates = question.rows.map((row) => gridRowAnswerState(question, row.value, answers));
  return {
    answered: rowStates.some((state) => state.answered),
    value: raw,
    missing: rowStates.some((state) => state.missing),
  };
}

function isValidEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || value.indexOf('@', at + 1) !== -1) return false;
  const domain = value.slice(at + 1);
  if (domain.length < 3) return false;
  return domain.slice(1, -1).includes('.');
}

export function basePath(root: string, id: string): string {
  return `${root}/${escapePointerSegment(id)}`;
}

export function issue(code: string, path: string): Issue {
  return answerIssue(code, path, code.slice(code.indexOf('/') + 1));
}

function wrongShape(path: string): Issue {
  return issue('submission/wrong-shape', path);
}

function optionNotInList(path: string): Issue {
  return issue('submission/option-not-in-list', path);
}

function validateOtherKey(id: string, selected: boolean, answers: Answers, otherPath: string, issues: Issue[]): void {
  const raw = ownProp(answers, `${id}.other`);
  if (!selected) {
    if (raw !== undefined && !(typeof raw === 'string' && raw.trim() === '')) {
      issues.push(issue('submission/other-not-selected', otherPath));
    }
    return;
  }
  if (raw === undefined) {
    issues.push(issue('submission/missing-other', otherPath));
    return;
  }
  if (typeof raw !== 'string') {
    issues.push(wrongShape(otherPath));
    return;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    issues.push(issue('submission/missing-other', otherPath));
    return;
  }
  if (codePointLength(trimmed) > TEXT_LIMIT) {
    issues.push(issue('submission/too-long', otherPath));
  }
}

function validateChoice(question: QuestionSingle | QuestionDropdown, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  const validOptions = new Set(question.options.map((option) => option.value));
  const otherEnabled = isOtherEnabled(question);
  let selectedOther = false;

  if (raw !== undefined && raw !== '') {
    if (typeof raw !== 'string') {
      issues.push(wrongShape(path));
    } else if (raw === 'other' && otherEnabled) {
      selectedOther = true;
    } else if (!validOptions.has(raw)) {
      issues.push(optionNotInList(path));
    }
  }

  if (otherEnabled) validateOtherKey(id, selectedOther, answers, `${path}.other`, issues);
  return issues;
}

function validateMulti(question: QuestionMulti, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  const validOptions = new Set(question.options.map((option) => option.value));
  const otherEnabled = isOtherEnabled(question);
  const selected = new Set<string>();
  let selectedOther = false;

  if (raw !== undefined) {
    if (!Array.isArray(raw)) {
      issues.push(wrongShape(path));
    } else {
      for (let index = 0; index < raw.length; index += 1) {
        if (issues.length >= VALIDATION_ISSUE_LIMIT) return issues;
        const value = ownProp(raw, String(index));
        const elementPath = `${path}/${index}`;
        if (typeof value !== 'string') {
          issues.push(wrongShape(elementPath));
          continue;
        }
        if (selected.has(value)) {
          issues.push(optionNotInList(elementPath));
          continue;
        }
        selected.add(value);
        if (value === 'other' && otherEnabled) {
          selectedOther = true;
          continue;
        }
        if (!validOptions.has(value)) issues.push(optionNotInList(elementPath));
      }
      if (
        issues.length < VALIDATION_ISSUE_LIMIT &&
        selected.size > 1 &&
        question.options.some((option) => option.exclusive === true && selected.has(option.value))
      ) {
        issues.push(issue('submission/exclusive-conflict', path));
      }
    }
  }

  if (otherEnabled) validateOtherKey(id, selectedOther, answers, `${path}.other`, issues);
  return issues;
}

function validateGrid(question: QuestionGrid, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined) return issues;
  if (!isPlainObject(raw)) {
    issues.push(wrongShape(path));
    return issues;
  }
  const rowValues = new Set(question.rows.map((row) => row.value));
  const columnValues = new Set(question.columns.map((column) => column.value));

  let rowKeys: string[];
  try {
    rowKeys = Object.keys(raw);
  } catch {
    issues.push(wrongShape(path));
    return issues;
  }
  for (const rowKey of rowKeys) {
    if (issues.length >= VALIDATION_ISSUE_LIMIT) return issues;
    const rowPath = `${path}/${escapePointerSegment(rowKey)}`;
    if (!rowValues.has(rowKey)) {
      issues.push(issue('submission/unknown-row-key', rowPath));
      continue;
    }
    const rowValue = ownProp(raw, rowKey);
    if (rowValue === undefined) {
      if (isAccessor(raw, rowKey)) issues.push(wrongShape(rowPath));
      continue;
    }
    if (question.mode === 'single') {
      if (rowValue === '') continue;
      if (typeof rowValue !== 'string') {
        issues.push(wrongShape(rowPath));
        continue;
      }
      if (!columnValues.has(rowValue)) issues.push(optionNotInList(rowPath));
      continue;
    }
    if (!Array.isArray(rowValue)) {
      issues.push(wrongShape(rowPath));
      continue;
    }
    if (rowValue.length === 0) continue;
    const seen = new Set<string>();
    for (let index = 0; index < rowValue.length; index += 1) {
      if (issues.length >= VALIDATION_ISSUE_LIMIT) return issues;
      const columnValue = ownProp(rowValue, String(index));
      const elementPath = `${rowPath}/${index}`;
      if (typeof columnValue !== 'string') {
        issues.push(wrongShape(elementPath));
        continue;
      }
      if (seen.has(columnValue)) {
        issues.push(optionNotInList(elementPath));
        continue;
      }
      seen.add(columnValue);
      if (!columnValues.has(columnValue)) issues.push(optionNotInList(elementPath));
    }
  }
  return issues;
}

function validateScale(
  question: QuestionAgree | QuestionNps | QuestionRating,
  answers: Answers,
  root: string,
): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  const path = basePath(root, id);
  if (question.type === 'agree' && raw === 'na') {
    return Object.hasOwn(question, 'naOption') && question.naOption !== undefined ? [] : [optionNotInList(path)];
  }
  if (typeof raw !== 'number') return [wrongShape(path)];
  const max = question.type === 'agree' ? 5 : question.type === 'nps' ? 10 : (question.max ?? 5);
  const min = question.type === 'nps' ? 0 : 1;
  if (!Number.isInteger(raw) || raw < min || raw > max) {
    return [issue('submission/out-of-range', path)];
  }
  return [];
}

function validateRanking(question: QuestionRanking, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  const path = basePath(root, id);
  if (!Array.isArray(raw)) return [wrongShape(path)];
  if (raw.length === 0) return [];
  const needed = new Set(question.options.map((option) => option.value));
  let ok = raw.length === needed.size;
  for (let index = 0; ok && index < raw.length; index += 1) {
    const value = ownProp(raw, String(index));
    if (typeof value !== 'string' || !needed.delete(value)) ok = false;
  }
  return ok ? [] : [issue('submission/invalid-ranking', path)];
}

function validateNumeric(question: QuestionNumber | QuestionSlider, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  const path = basePath(root, id);
  if (typeof raw !== 'number') return [wrongShape(path)];
  if (!Number.isFinite(raw)) return [issue('submission/out-of-range', path)];
  if ((question.min !== undefined && raw < question.min) || (question.max !== undefined && raw > question.max)) {
    return [issue('submission/out-of-range', path)];
  }
  const step = question.type === 'slider' ? (question.step ?? 1) : question.step;
  if (step !== undefined) {
    const base = question.min ?? 0;
    if (!Number.isFinite(step) || step <= 0 || !isNearInteger((raw - base) / step)) {
      return [issue('submission/step-mismatch', path)];
    }
  }
  return [];
}

function validateBoolean(question: QuestionBoolean, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  if (typeof raw === 'boolean') return [];
  return [wrongShape(basePath(root, id))];
}

function validateDate(question: QuestionDate, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined || raw === '') return [];
  const path = basePath(root, id);
  if (typeof raw !== 'string') return [wrongShape(path)];
  return isValidDateString(raw) ? [] : [issue('submission/invalid-date', path)];
}

function validateText(question: QuestionText | QuestionLongtext, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined || raw === '') return issues;
  if (typeof raw !== 'string') {
    issues.push(wrongShape(path));
    return issues;
  }
  if (raw.trim() === '') return issues;

  const length = codePointLength(raw);
  const maxLength = Math.min(question.maxLength ?? TEXT_LIMIT, TEXT_LIMIT);
  if (question.minLength !== undefined && length < question.minLength) {
    issues.push(issue('submission/too-short', path));
  }
  if (length > maxLength) {
    issues.push(issue('submission/too-long', path));
  }
  if (
    length <= maxLength &&
    question.type === 'text' &&
    Object.hasOwn(question, 'format') &&
    question.format === 'email' &&
    !isValidEmail(raw)
  ) {
    issues.push(issue('submission/invalid-format', path));
  }
  return issues;
}

function validateInfo(question: Question, answers: Answers, root: string): Issue[] {
  if (ownProp(answers, question.id) === undefined) return [];
  return [issue('submission/unknown-id', basePath(root, question.id))];
}

function orderMulti(question: QuestionMulti, values: readonly unknown[]): string[] {
  const selected = new Set(values);
  const result = question.options.map((option) => option.value).filter((value) => selected.has(value));
  if (isOtherEnabled(question) && selected.has('other')) result.push('other');
  return result;
}

function normalizeGrid(question: QuestionGrid, raw: Record<string, unknown>): Record<string, unknown> | undefined {
  const clean: Record<string, unknown> = {};
  for (const row of question.rows) {
    const value = ownProp(raw, row.value);
    if (value === undefined) continue;
    if (question.mode === 'single') {
      if (typeof value !== 'string' || value === '') continue;
      setOwn(clean, row.value, value);
      continue;
    }
    if (!Array.isArray(value) || value.length === 0) continue;
    const remaining = new Set<unknown>(value);
    const ordered: string[] = [];
    for (const column of question.columns) {
      if (remaining.has(column.value)) {
        ordered.push(column.value);
        remaining.delete(column.value);
      }
    }
    if (ordered.length > 0) setOwn(clean, row.value, ordered);
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function setMulti(question: QuestionMulti, id: string, value: unknown, currentAnswers: Answers, target: Answers): void {
  const otherKey = `${id}.other`;
  if (!Array.isArray(value)) {
    setOwn(target, id, value);
    deleteKey(target, otherKey);
    return;
  }
  const exclusiveValues = new Set(
    question.options.filter((option) => option.exclusive === true).map((option) => option.value),
  );
  const currentRaw = ownProp(currentAnswers, id);
  const currentValues = Array.isArray(currentRaw) ? currentRaw : [];
  const chosen = value.find((item) => typeof item === 'string' && exclusiveValues.has(item));
  const fresh = value.find(
    (item) => typeof item === 'string' && exclusiveValues.has(item) && !currentValues.includes(item),
  );
  if (
    fresh !== undefined ||
    (chosen !== undefined && value.every((item) => typeof item === 'string' && exclusiveValues.has(item)))
  ) {
    setOwn(target, id, [fresh ?? chosen]);
    deleteKey(target, otherKey);
    return;
  }
  const result: unknown[] = [];
  for (const item of value) {
    if (typeof item === 'string' && exclusiveValues.has(item)) continue;
    if (!result.includes(item)) result.push(item);
  }
  if (result.length === 0) {
    deleteKey(target, id);
    deleteKey(target, otherKey);
    return;
  }
  setOwn(target, id, result);
  if (!(isOtherEnabled(question) && result.includes('other'))) deleteKey(target, otherKey);
}

function isString(value: unknown): boolean {
  return typeof value === 'string';
}

function isUnset(value: unknown): boolean {
  return value === undefined;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === '';
}

function isEmptyString(value: unknown): boolean {
  return value === '';
}

function isEmptyList(value: unknown): boolean {
  return value === undefined || (Array.isArray(value) && value.length === 0);
}

function isEmptyGridRow(value: unknown): boolean {
  return value === '' || isEmptyList(value);
}

function cleanString(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function cleanNumber(value: unknown): number | undefined {
  if (!isFiniteNumber(value)) return undefined;
  return value === 0 ? 0 : value;
}

const text: BuiltinType<QuestionText | QuestionLongtext> = {
  isEmpty: (value) => value === undefined || (typeof value === 'string' && value.trim() === ''),
  accepts: isString,
  validate: validateText,
  clean: (value) => (typeof value === 'string' && value.trim() !== '' ? value : undefined),
  operators: 'answered',
  contains: true,
  isClear: isEmptyString,
};

const numeric: BuiltinType<QuestionNumber | QuestionSlider> = {
  isEmpty: isUnset,
  accepts: isFiniteNumber,
  validate: validateNumeric,
  clean: cleanNumber,
  operators: 'ordering',
};

const scale: BuiltinType<QuestionNps | QuestionRating> = {
  isEmpty: isUnset,
  accepts: isFiniteNumber,
  validate: validateScale,
  clean: cleanNumber,
  operators: 'ordering',
};

export const BUILTIN: { readonly [T in BuiltinTypeName]: BuiltinType<Extract<Question, { type: T }>> } = {
  single: {
    isEmpty: isBlank,
    accepts: isString,
    validate: validateChoice,
    clean: cleanString,
    operators: 'equality',
    other: (value) => value === 'other',
    isClear: isEmptyString,
  },
  multi: {
    isEmpty: isEmptyList,
    accepts: Array.isArray,
    validate: validateMulti,
    clean(value, question) {
      if (!Array.isArray(value) || value.length === 0) return undefined;
      const ordered = orderMulti(question, value);
      if (ordered.length === 0 || (ordered.includes('other') && !isOtherEnabled(question))) return undefined;
      return ordered;
    },
    operators: 'equality',
    contains: true,
    other: (value) => Array.isArray(value) && value.includes('other'),
    isClear: (value) => Array.isArray(value) && value.length === 0,
    set: setMulti,
    canonical: (value, question) => (Array.isArray(value) ? orderMulti(question, value) : value),
  },
  grid: {
    isEmpty(value) {
      if (value === undefined) return true;
      if (!isPlainObject(value)) return false;
      return Object.keys(value).every((key) => isEmptyGridRow(ownProp(value, key)));
    },
    accepts: isPlainObject,
    validate: validateGrid,
    clean: (value, question) => (isPlainObject(value) ? normalizeGrid(question, value) : undefined),
    operators: 'answered',
    state: gridQuestionAnswerState,
    isClear: (value) => isPlainObject(value) && Object.keys(value).length === 0,
    canonical: (value, question) => (isPlainObject(value) ? (normalizeGrid(question, value) ?? {}) : value),
  },
  agree: {
    isEmpty: isUnset,
    accepts(value, question) {
      if (typeof value === 'number') return Number.isInteger(value) && value >= 1 && value <= 5;
      return value === 'na' && Object.hasOwn(question, 'naOption') && question.naOption !== undefined;
    },
    validate: validateScale,
    clean: (value) => value,
    operators: 'ordering',
  },
  text,
  longtext: text,
  info: {
    isEmpty: () => true,
    accepts: () => false,
    validate: validateInfo,
    clean: () => undefined,
    operators: 'none',
    display: true,
  },
  dropdown: {
    isEmpty: isBlank,
    accepts: isString,
    validate: validateChoice,
    clean: cleanString,
    operators: 'equality',
  },
  number: numeric,
  boolean: {
    isEmpty: isUnset,
    accepts: (value) => typeof value === 'boolean',
    validate: validateBoolean,
    clean: (value) => (typeof value === 'boolean' ? value : undefined),
    operators: 'equality',
  },
  date: {
    isEmpty: isBlank,
    accepts: isString,
    validate: validateDate,
    clean: cleanString,
    operators: 'equality',
  },
  slider: numeric,
  nps: scale,
  rating: scale,
  ranking: {
    isEmpty: isEmptyList,
    accepts: Array.isArray,
    validate: validateRanking,
    clean: (value) => (Array.isArray(value) && value.length > 0 ? value.slice() : undefined),
    operators: 'equality',
    canonical: (value) => (Array.isArray(value) ? value.slice() : value),
  },
};

// Own-property lookup: custom types named `constructor` or `__proto__` must not resolve to Object.prototype.
export function builtinType(type: string): BuiltinType | undefined {
  return typeof type === 'string' && Object.hasOwn(BUILTIN, type)
    ? (BUILTIN[type as BuiltinTypeName] as BuiltinType)
    : undefined;
}

export function isDisplay(question: Question): boolean {
  return builtinType(question.type)?.display === true;
}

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
  SurveyDefinition,
} from './types.generated.js';
import type { Answers, HiddenValues, Issue, QuestionType } from './types.js';
import { BUILTIN_TYPE_NAMES } from './types.js';
import { isNearInteger, isValidDateString } from './operators.js';

export type AnswerLookupContext = {
  def: SurveyDefinition;
  hidden?: HiddenValues;
  types?: readonly QuestionType[];
};

export type AnswerValidationOptions = {
  root?: string;
  context?: AnswerLookupContext;
};

export type AnswerState = {
  answered: boolean;
  value: unknown;
  missing: boolean;
};

const TEXT_LIMIT = 5000;
const VALIDATION_ISSUE_LIMIT = 101;

function isValidEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || value.indexOf('@', at + 1) !== -1) return false;
  const domain = value.slice(at + 1);
  if (domain.length < 3) return false;
  return domain.slice(1, -1).includes('.');
}

export function escapePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function basePath(root: string, id: string): string {
  return `${root}/${escapePointerSegment(id)}`;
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

function issue(code: string, path: string, hint?: string): Issue {
  return answerIssue(code, path, code.slice(code.indexOf('/') + 1), hint);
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

export function defaultIsEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  return Array.isArray(value) && value.length === 0;
}

export function isOtherEnabled(question: Question): boolean {
  return Object.hasOwn(question, 'other') && (question as unknown as { other?: unknown }).other === true;
}

export function isEmptyValue(type: string, value: unknown): boolean {
  switch (type) {
    case 'info':
      return true;
    case 'single':
    case 'dropdown':
    case 'date':
      return value === undefined || value === '';
    case 'multi':
    case 'ranking':
      return value === undefined || (Array.isArray(value) && value.length === 0);
    case 'grid':
      if (value === undefined) return true;
      if (!isPlainObject(value)) return false;
      return Object.keys(value).every((key) => isEmptyGridRowValue(ownProp(value, key)));
    case 'agree':
    case 'number':
    case 'boolean':
    case 'nps':
    case 'rating':
    case 'slider':
      return value === undefined;
    case 'text':
    case 'longtext':
      return value === undefined || value === '' || (typeof value === 'string' && value.trim() === '');
    default:
      return defaultIsEmpty(value);
  }
}

function isEmptyGridRowValue(value: unknown): boolean {
  return value === undefined || value === '' || (Array.isArray(value) && value.length === 0);
}

export function otherTextValue(answers: Answers, id: string): string | undefined {
  const raw = ownProp(answers, `${id}.other`);
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

function isCustomType(question: Question): boolean {
  return !BUILTIN_TYPE_NAMES.has(question.type);
}

export function findCustomType(
  question: Question,
  types: readonly QuestionType[] | undefined,
): QuestionType | undefined {
  if (!types || !isCustomType(question)) return undefined;
  return types.find((type) => type.type === question.type);
}

export function declaredHidden(def: SurveyDefinition, source: HiddenValues | undefined): HiddenValues {
  const out: HiddenValues = {};
  if (typeof source !== 'object' || source === null) return out;
  for (const field of def.hidden ?? []) {
    const value = ownProp(source, field.id);
    if (typeof value === 'string' && value.length > 0) setOwn(out, field.id, value);
  }
  return out;
}

function missingState(value: unknown): AnswerState {
  return { answered: false, value, missing: true };
}

function invalidState(value: unknown): AnswerState {
  return { answered: false, value, missing: false };
}

function answeredState(value: unknown): AnswerState {
  return { answered: true, value, missing: false };
}

function isValidAgreeAnswer(question: QuestionAgree, raw: unknown): boolean {
  if (typeof raw === 'number') return Number.isInteger(raw) && raw >= 1 && raw <= 5;
  return raw === 'na' && Object.hasOwn(question, 'naOption') && question.naOption !== undefined;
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

function customAnswerState(
  question: Question,
  answers: Answers,
  raw: unknown,
  context: AnswerLookupContext | undefined,
): AnswerState {
  const custom = findCustomType(question, context?.types);
  if (!custom) return missingState(raw);
  let empty: boolean;
  try {
    empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
  } catch {
    return missingState(raw);
  }
  if (empty) return missingState(raw);
  const def = context?.def;
  if (!def) throw new TypeError('Needs context');
  try {
    const messages = custom.validate(raw, question, { def, answers, hidden: context?.hidden ?? {} });
    if (messages === null) return answeredState(raw);
    if (!Array.isArray(messages)) return missingState(raw);
    return messages.length === 0 ? answeredState(raw) : missingState(raw);
  } catch {
    return missingState(raw);
  }
}

export function questionAnswerState(question: Question, answers: Answers, context?: AnswerLookupContext): AnswerState {
  const raw = ownProp(answers, question.id);
  if (isCustomType(question)) return customAnswerState(question, answers, raw, context);
  const otherEnabled = isOtherEnabled(question);

  switch (question.type) {
    case 'info':
      return missingState(raw);
    case 'single': {
      if (isEmptyValue('single', raw)) return missingState(raw);
      if (typeof raw !== 'string') return invalidState(raw);
      if (raw === 'other' && otherEnabled) {
        return otherTextValue(answers, question.id) === undefined ? missingState(raw) : answeredState(raw);
      }
      return answeredState(raw);
    }
    case 'multi': {
      if (isEmptyValue('multi', raw)) return missingState(raw);
      if (!Array.isArray(raw)) return invalidState(raw);
      if (otherEnabled && raw.includes('other') && otherTextValue(answers, question.id) === undefined) {
        return missingState(raw);
      }
      return answeredState(raw);
    }
    case 'grid':
      return gridQuestionAnswerState(question, answers);
    case 'agree':
      if (isEmptyValue('agree', raw)) return missingState(raw);
      return isValidAgreeAnswer(question, raw) ? answeredState(raw) : invalidState(raw);
    case 'number':
    case 'slider':
    case 'nps':
    case 'rating':
      if (isEmptyValue(question.type, raw)) return missingState(raw);
      return typeof raw === 'number' && Number.isFinite(raw) ? answeredState(raw) : invalidState(raw);
    case 'boolean':
      if (isEmptyValue('boolean', raw)) return missingState(raw);
      return typeof raw === 'boolean' ? answeredState(raw) : invalidState(raw);
    case 'date':
      if (isEmptyValue('date', raw)) return missingState(raw);
      return typeof raw === 'string' ? answeredState(raw) : invalidState(raw);
    case 'text':
    case 'longtext':
      if (isEmptyValue(question.type, raw)) return missingState(raw);
      return typeof raw === 'string' ? answeredState(raw) : invalidState(raw);
    case 'ranking':
      if (isEmptyValue('ranking', raw)) return missingState(raw);
      return Array.isArray(raw) ? answeredState(raw) : invalidState(raw);
    case 'dropdown':
      if (isEmptyValue('dropdown', raw)) return missingState(raw);
      return typeof raw === 'string' ? answeredState(raw) : invalidState(raw);
    default:
      return invalidState(raw);
  }
}

export function isQuestionAnswered(question: Question, answers: Answers, context?: AnswerLookupContext): boolean {
  return questionAnswerState(question, answers, context).answered;
}

function wrongShape(path: string, expected: string, id: string): Issue {
  return issue('submission/wrong-shape', path, `${expected} for ${id}`);
}

function optionNotInList(path: string): Issue {
  return issue('submission/option-not-in-list', path, 'Options');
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

function validateOtherKey(id: string, selected: boolean, answers: Answers, otherPath: string, issues: Issue[]): void {
  const raw = ownProp(answers, `${id}.other`);
  if (!selected) {
    if (raw !== undefined && !(typeof raw === 'string' && raw.trim() === '')) {
      issues.push(issue('submission/other-not-selected', otherPath, `Clear ${id}`));
    }
    return;
  }
  if (raw === undefined) {
    issues.push(issue('submission/missing-other', otherPath, `Add ${id}`));
    return;
  }
  if (typeof raw !== 'string') {
    issues.push(wrongShape(otherPath, 'a string', `${id}.other`));
    return;
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    issues.push(issue('submission/missing-other', otherPath, `Add ${id}`));
    return;
  }
  if (codePointLength(trimmed) > TEXT_LIMIT) {
    issues.push(issue('submission/too-long', otherPath, `Max ${TEXT_LIMIT}`));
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
      issues.push(wrongShape(path, 'a string', id));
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
      issues.push(wrongShape(path, 'an array', id));
    } else {
      for (let index = 0; index < raw.length; index += 1) {
        if (issues.length >= VALIDATION_ISSUE_LIMIT) return issues;
        const value = ownProp(raw, String(index));
        const elementPath = `${path}/${index}`;
        if (typeof value !== 'string') {
          issues.push(wrongShape(elementPath, 'a string', id));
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
        issues.push(issue('submission/exclusive-conflict', path, 'Exclusive'));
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
    issues.push(wrongShape(path, 'an object', id));
    return issues;
  }
  const rowValues = new Set(question.rows.map((row) => row.value));
  const columnValues = new Set(question.columns.map((column) => column.value));

  let rowKeys: string[];
  try {
    rowKeys = Object.keys(raw);
  } catch {
    issues.push(wrongShape(path, 'an object', id));
    return issues;
  }
  for (const rowKey of rowKeys) {
    if (issues.length >= VALIDATION_ISSUE_LIMIT) return issues;
    const rowPath = `${path}/${escapePointerSegment(rowKey)}`;
    if (!rowValues.has(rowKey)) {
      issues.push(issue('submission/unknown-row-key', rowPath, 'Rows'));
      continue;
    }
    const rowValue = ownProp(raw, rowKey);
    if (rowValue === undefined) {
      if (isAccessor(raw, rowKey)) issues.push(wrongShape(rowPath, 'a string', `${id}.${rowKey}`));
      continue;
    }
    if (question.mode === 'single') {
      if (rowValue === '') continue;
      if (typeof rowValue !== 'string') {
        issues.push(wrongShape(rowPath, 'a string', `${id}.${rowKey}`));
        continue;
      }
      if (!columnValues.has(rowValue)) issues.push(optionNotInList(rowPath));
      continue;
    }
    if (!Array.isArray(rowValue)) {
      issues.push(wrongShape(rowPath, 'an array', `${id}.${rowKey}`));
      continue;
    }
    if (rowValue.length === 0) continue;
    const seen = new Set<string>();
    for (let index = 0; index < rowValue.length; index += 1) {
      if (issues.length >= VALIDATION_ISSUE_LIMIT) return issues;
      const columnValue = ownProp(rowValue, String(index));
      const elementPath = `${rowPath}/${index}`;
      if (typeof columnValue !== 'string') {
        issues.push(wrongShape(elementPath, 'a string', `${id}.${rowKey}`));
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
  if (typeof raw !== 'number') return [wrongShape(path, 'an integer', id)];
  const max = question.type === 'agree' ? 5 : question.type === 'nps' ? 10 : (question.max ?? 5);
  const min = question.type === 'nps' ? 0 : 1;
  if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < min || raw > max) {
    return [issue('submission/out-of-range', path)];
  }
  return [];
}

function validateRanking(question: QuestionRanking, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  const path = basePath(root, id);
  if (!Array.isArray(raw)) return [wrongShape(path, 'an array', id)];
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
  if (typeof raw !== 'number') return [wrongShape(path, 'a number', id)];
  if (!Number.isFinite(raw)) return [issue('submission/out-of-range', path, 'Number')];
  if ((question.min !== undefined && raw < question.min) || (question.max !== undefined && raw > question.max)) {
    return [issue('submission/out-of-range', path)];
  }
  const step = question.type === 'slider' ? (question.step ?? 1) : question.step;
  if (step !== undefined) {
    const base = question.min ?? 0;
    if (!Number.isFinite(step) || step <= 0 || !isNearInteger((raw - base) / step)) {
      return [issue('submission/step-mismatch', path, 'Step')];
    }
  }
  return [];
}

function validateBoolean(question: QuestionBoolean, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  if (typeof raw === 'boolean') return [];
  return [wrongShape(basePath(root, id), 'a boolean', id)];
}

function validateDate(question: QuestionDate, answers: Answers, root: string): Issue[] {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined || raw === '') return [];
  const path = basePath(root, id);
  if (typeof raw !== 'string') return [wrongShape(path, 'a string', id)];
  return isValidDateString(raw) ? [] : [issue('submission/invalid-date', path, 'Date')];
}

function validateText(question: QuestionText | QuestionLongtext, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined || raw === '') return issues;
  if (typeof raw !== 'string') {
    issues.push(wrongShape(path, 'a string', id));
    return issues;
  }
  if (raw.trim() === '') return issues;

  const length = codePointLength(raw);
  const maxLength = Math.min(question.maxLength ?? TEXT_LIMIT, TEXT_LIMIT);
  if (question.minLength !== undefined && length < question.minLength) {
    issues.push(issue('submission/too-short', path, `Min ${question.minLength}`));
  }
  if (length > maxLength) {
    issues.push(issue('submission/too-long', path, `Max ${maxLength}`));
  }
  if (
    length <= maxLength &&
    question.type === 'text' &&
    Object.hasOwn(question, 'format') &&
    question.format === 'email' &&
    !isValidEmail(raw)
  ) {
    issues.push(issue('submission/invalid-format', path, 'Email'));
  }
  return issues;
}

function validateCustom(
  question: Question,
  answers: Answers,
  root: string,
  context: AnswerLookupContext | undefined,
): Issue[] {
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  const custom = findCustomType(question, context?.types);
  if (!custom) return [issue('submission/invalid-value', path, `Fix ${id}`)];
  if (!context) return [issue('submission/invalid-value', path, `Fix ${id}`)];
  try {
    const empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
    if (empty) return [];
    const messages = custom.validate(raw, question, { def: context.def, answers, hidden: context.hidden ?? {} });
    if (messages === null) return [];
    if (!Array.isArray(messages)) {
      return [issue('submission/invalid-value', path, `Fix ${id}`)];
    }
    return messages
      .slice(0, VALIDATION_ISSUE_LIMIT)
      .map((message) =>
        answerIssue(
          'submission/invalid-value',
          path,
          typeof message === 'string' ? message : String(message),
          `Fix ${id}`,
        ),
      );
  } catch {
    return [issue('submission/invalid-value', path, `Fix ${id}`)];
  }
}

export function validateQuestionValue(
  question: Question,
  answers: Answers,
  options: AnswerValidationOptions = {},
): Issue[] {
  const root = options.root ?? '/answers';
  const path = basePath(root, question.id);

  switch (question.type) {
    case 'single':
      return validateChoice(question, answers, root);
    case 'multi':
      return validateMulti(question, answers, root);
    case 'grid':
      return validateGrid(question, answers, root);
    case 'agree':
    case 'nps':
    case 'rating':
      return validateScale(question, answers, root);
    case 'ranking':
      return validateRanking(question, answers, root);
    case 'text':
    case 'longtext':
      return validateText(question, answers, root);
    case 'dropdown':
      return validateChoice(question, answers, root);
    case 'number':
    case 'slider':
      return validateNumeric(question, answers, root);
    case 'boolean':
      return validateBoolean(question, answers, root);
    case 'date':
      return validateDate(question, answers, root);
    case 'info':
      if (ownProp(answers, question.id) === undefined) return [];
      return [issue('submission/unknown-id', path, 'Question id')];
    default:
      return validateCustom(question, answers, root, options.context);
  }
}

export function validateRequiredAnswer(
  question: Question,
  answers: Answers,
  options: AnswerValidationOptions = {},
): Issue[] {
  if (question.required !== true || question.type === 'info') return [];
  if (!questionAnswerState(question, answers, options.context).missing) return [];
  const root = options.root ?? '/answers';
  const path = basePath(root, question.id);
  return [issue('submission/missing-required', path, `Answer ${question.id}`)];
}

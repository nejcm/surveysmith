import type { Question, QuestionAgree, QuestionGrid, SurveyDefinition } from './types.generated.js';
import type { Answers, HiddenValues, QuestionType } from './types.js';
import { BUILTIN_TYPE_NAMES } from './types.js';
import { isPlainObject, ownProp } from './record.js';

export type AnswerLookupContext = {
  def: SurveyDefinition;
  hidden?: HiddenValues;
  types?: readonly QuestionType[];
};

export type AnswerState = {
  answered: boolean;
  value: unknown;
  missing: boolean;
};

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

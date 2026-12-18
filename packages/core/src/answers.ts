import type {
  Question,
  QuestionAgree,
  QuestionGrid,
  QuestionLongtext,
  QuestionMulti,
  QuestionSingle,
  QuestionText,
  SurveyDefinition,
} from './types.generated';
import type { Answers, HiddenValues, Issue, QuestionType } from './types';
import { BUILTIN_TYPE_NAMES } from './types';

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

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OTHER_LIMIT = 5000;
const DEFAULT_TEXT_LIMIT = 5000;

function escapePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function basePath(root: string, id: string): string {
  return `${root}/${escapePointerSegment(id)}`;
}

function answerIssue(code: string, path: string, message: string, hint?: string): Issue {
  const issue: Issue = { code, severity: 'error', path, message };
  if (hint !== undefined) issue.hint = hint;
  return issue;
}

export function ownProp(object: unknown, key: string): unknown {
  if (typeof object !== 'object' || object === null) return undefined;
  return Object.hasOwn(object, key) ? (object as Record<string, unknown>)[key] : undefined;
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function defaultIsEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  return Array.isArray(value) && value.length === 0;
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
      return Object.values(value).every(isEmptyGridRowValue);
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

function hasOther(question: Question): boolean {
  return Object.hasOwn(question, 'other') && (question as unknown as { other?: unknown }).other === true;
}

function isCustomType(question: Question): boolean {
  return !BUILTIN_TYPE_NAMES.has(question.type);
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
  const custom = context?.types?.find((type) => type.type === question.type);
  if (!custom) return missingState(raw);
  const empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
  if (empty) return missingState(raw);
  const def = context?.def;
  if (!def) throw new TypeError(`Question type "${question.type}" requires a definition context`);
  const messages = custom.validate(raw, question, { def, answers, hidden: context?.hidden ?? {} });
  return messages === null || messages.length === 0 ? answeredState(raw) : missingState(raw);
}

export function questionAnswerState(question: Question, answers: Answers, context?: AnswerLookupContext): AnswerState {
  const raw = ownProp(answers, question.id);
  if (isCustomType(question)) return customAnswerState(question, answers, raw, context);
  const otherEnabled = hasOther(question);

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
  return answerIssue('submission/wrong-shape', path, `Expected ${expected} for "${id}".`, `Send ${expected} for ${id}`);
}

function optionNotInList(path: string, id: string, value?: unknown): Issue {
  const suffix = value === undefined ? '' : ` ${JSON.stringify(value)}`;
  return answerIssue(
    'submission/option-not-in-list',
    path,
    `Value${suffix} is not allowed for "${id}".`,
    "Use one of the question's options",
  );
}

function codePointLength(value: string): number {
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
  if (selected) {
    if (raw === undefined) {
      issues.push(
        answerIssue(
          'submission/missing-other',
          otherPath,
          `Other text is missing for "${id}".`,
          `Provide non-empty ${id}.other text`,
        ),
      );
      return;
    }
    if (typeof raw !== 'string') {
      issues.push(wrongShape(otherPath, 'a string', `${id}.other`));
      return;
    }
    const trimmed = raw.trim();
    if (trimmed === '') {
      issues.push(
        answerIssue(
          'submission/missing-other',
          otherPath,
          `Other text is empty for "${id}".`,
          `Provide non-empty ${id}.other text`,
        ),
      );
      return;
    }
    if (codePointLength(trimmed) > OTHER_LIMIT) {
      issues.push(
        answerIssue(
          'submission/too-long',
          otherPath,
          `Other text for "${id}" exceeds ${OTHER_LIMIT} characters.`,
          `Shorten to at most ${OTHER_LIMIT} characters`,
        ),
      );
    }
    return;
  }
  if (raw === undefined) return;
  if (typeof raw === 'string' && raw.trim() === '') return;
  issues.push(
    answerIssue(
      'submission/other-not-selected',
      otherPath,
      `Other text is present for "${id}" without "other" selected.`,
      `Remove ${id}.other or select Other`,
    ),
  );
}

function validateSingle(question: QuestionSingle, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const otherPath = `${path}.other`;
  const raw = ownProp(answers, id);
  const validOptions = new Set(question.options.map((option) => option.value));
  const otherEnabled = hasOther(question);
  let selectedOther = false;

  if (raw !== undefined && raw !== '') {
    if (typeof raw !== 'string') {
      issues.push(wrongShape(path, 'a string option value', id));
    } else if (raw === 'other' && otherEnabled) {
      selectedOther = true;
    } else if (!validOptions.has(raw)) {
      issues.push(optionNotInList(path, id, raw));
    }
  }

  if (otherEnabled) validateOtherKey(id, selectedOther, answers, otherPath, issues);
  return issues;
}

function validateMulti(question: QuestionMulti, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const otherPath = `${path}.other`;
  const raw = ownProp(answers, id);
  const validOptions = new Set(question.options.map((option) => option.value));
  const otherEnabled = hasOther(question);
  const selected = new Set<string>();
  let selectedOther = false;

  if (raw !== undefined) {
    if (!Array.isArray(raw)) {
      issues.push(wrongShape(path, 'an array of option values', id));
    } else {
      for (let index = 0; index < raw.length; index += 1) {
        const value = raw[index];
        const elementPath = `${path}/${index}`;
        if (typeof value !== 'string') {
          issues.push(wrongShape(elementPath, 'a string option value', id));
          continue;
        }
        if (selected.has(value)) {
          issues.push(optionNotInList(elementPath, id, `duplicate ${value}`));
          continue;
        }
        selected.add(value);
        if (value === 'other' && otherEnabled) {
          selectedOther = true;
          continue;
        }
        if (!validOptions.has(value)) issues.push(optionNotInList(elementPath, id, value));
      }

      if (selected.size > 1) {
        const exclusiveSelected = question.options.some(
          (option) => option.exclusive === true && selected.has(option.value),
        );
        if (exclusiveSelected) {
          issues.push(
            answerIssue(
              'submission/exclusive-conflict',
              path,
              `Exclusive option is combined with other values for "${id}".`,
              'Select the exclusive option alone or clear it',
            ),
          );
        }
      }
    }
  }

  if (otherEnabled) validateOtherKey(id, selectedOther, answers, otherPath, issues);
  return issues;
}

function validateGrid(question: QuestionGrid, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined) return issues;
  if (!isPlainObject(raw)) {
    issues.push(wrongShape(path, 'an object of row answers', id));
    return issues;
  }

  const rowValues = new Set(question.rows.map((row) => row.value));
  const columnValues = new Set(question.columns.map((column) => column.value));

  for (const [rowKey, rowValue] of Object.entries(raw)) {
    if (rowValue === undefined) continue;
    const rowPath = `${path}/${escapePointerSegment(rowKey)}`;
    if (!rowValues.has(rowKey)) {
      issues.push(
        answerIssue(
          'submission/unknown-row-key',
          rowPath,
          `Row "${rowKey}" is not declared for grid "${id}".`,
          'Use only declared grid row ids',
        ),
      );
      continue;
    }
    if (question.mode === 'single') {
      if (rowValue === '') continue;
      if (typeof rowValue !== 'string') {
        issues.push(wrongShape(rowPath, 'a column value string', `${id}.${rowKey}`));
        continue;
      }
      if (!columnValues.has(rowValue)) issues.push(optionNotInList(rowPath, id, rowValue));
      continue;
    }
    if (!Array.isArray(rowValue)) {
      issues.push(wrongShape(rowPath, 'an array of column values', `${id}.${rowKey}`));
      continue;
    }
    if (rowValue.length === 0) continue;
    const seen = new Set<string>();
    for (let index = 0; index < rowValue.length; index += 1) {
      const columnValue = rowValue[index];
      const elementPath = `${rowPath}/${index}`;
      if (typeof columnValue !== 'string') {
        issues.push(wrongShape(elementPath, 'a column value string', `${id}.${rowKey}`));
        continue;
      }
      if (seen.has(columnValue)) {
        issues.push(optionNotInList(elementPath, id, `duplicate ${columnValue}`));
        continue;
      }
      seen.add(columnValue);
      if (!columnValues.has(columnValue)) issues.push(optionNotInList(elementPath, id, columnValue));
    }
  }

  return issues;
}

function validateAgree(question: QuestionAgree, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined) return issues;
  if (isValidAgreeAnswer(question, raw)) return issues;
  if (typeof raw === 'number') {
    issues.push(
      answerIssue(
        'submission/out-of-range',
        path,
        `Value ${raw} is outside the agree scale for "${id}".`,
        'Use a value in 1..5 or "na"',
      ),
    );
    return issues;
  }
  if (raw === 'na') {
    issues.push(optionNotInList(path, id, raw));
    return issues;
  }
  issues.push(wrongShape(path, 'an integer 1-5 or "na"', id));
  return issues;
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
  const maxLength = Math.min(question.maxLength ?? DEFAULT_TEXT_LIMIT, DEFAULT_TEXT_LIMIT);
  if (question.minLength !== undefined && length < question.minLength) {
    issues.push(
      answerIssue(
        'submission/too-short',
        path,
        `Text for "${id}" is shorter than ${question.minLength} characters.`,
        `Use at least ${question.minLength} characters`,
      ),
    );
  }
  if (length > maxLength) {
    issues.push(
      answerIssue(
        'submission/too-long',
        path,
        `Text for "${id}" exceeds ${maxLength} characters.`,
        `Shorten to at most ${maxLength} characters`,
      ),
    );
  }
  if (question.type === 'text' && Object.hasOwn(question, 'format') && question.format === 'email') {
    if (!EMAIL_PATTERN.test(raw)) {
      issues.push(
        answerIssue(
          'submission/invalid-format',
          path,
          `Text for "${id}" is not a valid email address.`,
          'Enter a valid email address',
        ),
      );
    }
  }
  return issues;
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
      return validateSingle(question, answers, root);
    case 'multi':
      return validateMulti(question, answers, root);
    case 'grid':
      return validateGrid(question, answers, root);
    case 'agree':
      return validateAgree(question, answers, root);
    case 'text':
    case 'longtext':
      return validateText(question, answers, root);
    case 'info':
      if (ownProp(answers, question.id) === undefined) return [];
      return [
        answerIssue(
          'submission/unknown-id',
          path,
          `"${question.id}" is an info question and cannot be answered.`,
          'Remove the unknown key; use a question id from the definition',
        ),
      ];
    default:
      return [];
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
  return [
    answerIssue(
      'submission/missing-required',
      path,
      `Required question "${question.id}" is unanswered.`,
      `Answer required question ${question.id}`,
    ),
  ];
}

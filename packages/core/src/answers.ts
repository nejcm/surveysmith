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
import { isNearInteger, isValidDateString } from './operators.js';
import {
  answerIssue,
  codePointLength,
  escapePointerSegment,
  isAccessor,
  isPlainObject,
  ownProp,
  TEXT_LIMIT,
} from './record.js';
import {
  defaultIsEmpty,
  findCustomType,
  isOtherEnabled,
  questionAnswerState,
  type AnswerLookupContext,
} from './answer-state.js';

export { isQuestionAnswered, questionAnswerState, type AnswerLookupContext } from './answer-state.js';

export type AnswerValidationOptions = {
  root?: string;
  context?: AnswerLookupContext;
};

const VALIDATION_ISSUE_LIMIT = 101;

function isValidEmail(value: string): boolean {
  if (/\s/.test(value)) return false;
  const at = value.indexOf('@');
  if (at <= 0 || value.indexOf('@', at + 1) !== -1) return false;
  const domain = value.slice(at + 1);
  if (domain.length < 3) return false;
  return domain.slice(1, -1).includes('.');
}

function basePath(root: string, id: string): string {
  return `${root}/${escapePointerSegment(id)}`;
}

function issue(code: string, path: string): Issue {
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
  if (!custom) return [issue('submission/invalid-value', path)];
  if (!context) return [issue('submission/invalid-value', path)];
  try {
    const empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
    if (empty) return [];
    const messages = custom.validate(raw, question, { def: context.def, answers, hidden: context.hidden ?? {} });
    if (messages === null) return [];
    if (!Array.isArray(messages)) {
      return [issue('submission/invalid-value', path)];
    }
    return messages
      .slice(0, VALIDATION_ISSUE_LIMIT)
      .map((message) =>
        answerIssue('submission/invalid-value', path, typeof message === 'string' ? message : String(message)),
      );
  } catch {
    return [issue('submission/invalid-value', path)];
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
      return [issue('submission/unknown-id', path)];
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
  return [issue('submission/missing-required', path)];
}

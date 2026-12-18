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
  def?: SurveyDefinition;
  hidden?: HiddenValues;
  types?: readonly QuestionType[];
};

export type AnswerValidationOptions = {
  root?: string;
  context?: AnswerLookupContext;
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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defaultIsEmpty(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return true;
  return Array.isArray(value) && value.length === 0;
}

function trimmedOtherText(answers: Answers, id: string): string | undefined {
  const raw = answers[`${id}.other`];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return trimmed === '' ? undefined : trimmed;
}

function hasNonEmptyOther(answers: Answers, id: string): boolean {
  return trimmedOtherText(answers, id) !== undefined;
}

function isCustomType(question: Question): boolean {
  return !BUILTIN_TYPE_NAMES.has(question.type);
}

function isGridRowAnswered(grid: QuestionGrid, rowValue: string, answers: Answers): boolean {
  const raw = answers[grid.id];
  if (!isPlainObject(raw)) return false;
  const value = raw[rowValue];
  if (grid.mode === 'single') return typeof value === 'string' && value !== '';
  return Array.isArray(value) && value.length > 0;
}

export function isGridAnswered(grid: QuestionGrid, answers: Answers): boolean {
  return grid.rows.some((row) => isGridRowAnswered(grid, row.value, answers));
}

export function isQuestionAnswered(question: Question, answers: Answers, context: AnswerLookupContext = {}): boolean {
  const raw = answers[question.id];
  if (isCustomType(question)) {
    const custom = context.types?.find((type) => type.type === question.type);
    if (!custom) return false;
    const empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
    if (empty) return false;
    if (!context.def) return false;
    const messages = custom.validate(raw, question, {
      def: context.def,
      answers,
      hidden: context.hidden ?? {},
    });
    return messages === null || messages.length === 0;
  }

  switch (question.type) {
    case 'info':
      return false;
    case 'single': {
      if (typeof raw !== 'string' || raw === '') return false;
      if (raw === 'other' && question.other === true) return hasNonEmptyOther(answers, question.id);
      return true;
    }
    case 'multi': {
      if (!Array.isArray(raw) || raw.length === 0) return false;
      if (question.other === true && raw.includes('other')) return hasNonEmptyOther(answers, question.id);
      return true;
    }
    case 'grid':
      return isGridAnswered(question, answers);
    case 'agree':
      return raw !== undefined && raw !== null && raw !== '';
    case 'number':
    case 'slider':
    case 'nps':
    case 'rating':
      return typeof raw === 'number' && Number.isFinite(raw);
    case 'boolean':
      return typeof raw === 'boolean';
    case 'date':
      return typeof raw === 'string' && raw !== '';
    case 'text':
    case 'longtext':
      return typeof raw === 'string' && raw.trim() !== '';
    case 'ranking':
      return Array.isArray(raw) && raw.length > 0;
    case 'dropdown':
      return typeof raw === 'string' && raw !== '';
    default:
      return false;
  }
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

function validateOtherKey(id: string, selected: boolean, answers: Answers, otherPath: string, issues: Issue[]): void {
  const raw = answers[`${id}.other`];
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
    if (Array.from(trimmed).length > OTHER_LIMIT) {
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
  if (raw === '') return;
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
  const raw = answers[id];
  const validOptions = new Set(question.options.map((option) => option.value));
  let selectedOther = false;

  if (raw !== undefined && raw !== '') {
    if (typeof raw !== 'string') {
      issues.push(wrongShape(path, 'a string option value', id));
    } else if (raw === 'other' && question.other === true) {
      selectedOther = true;
    } else if (!validOptions.has(raw)) {
      issues.push(optionNotInList(path, id, raw));
    }
  }

  if (question.other === true) validateOtherKey(id, selectedOther, answers, otherPath, issues);
  return issues;
}

function validateMulti(question: QuestionMulti, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const otherPath = `${path}.other`;
  const raw = answers[id];
  const validOptions = new Set(question.options.map((option) => option.value));
  const selected = new Set<string>();
  let selectedOther = false;

  if (raw !== undefined) {
    if (!Array.isArray(raw)) {
      issues.push(wrongShape(path, 'an array of option values', id));
    } else {
      raw.forEach((value, index) => {
        const elementPath = `${path}/${index}`;
        if (typeof value !== 'string') {
          issues.push(wrongShape(elementPath, 'a string option value', id));
          return;
        }
        if (selected.has(value)) {
          issues.push(optionNotInList(elementPath, id, `duplicate ${value}`));
          return;
        }
        selected.add(value);
        if (value === 'other' && question.other === true) {
          selectedOther = true;
          return;
        }
        if (!validOptions.has(value)) issues.push(optionNotInList(elementPath, id, value));
      });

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

  if (question.other === true) validateOtherKey(id, selectedOther, answers, otherPath, issues);
  return issues;
}

function validateGrid(question: QuestionGrid, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = answers[id];
  if (raw === undefined) return issues;
  if (!isPlainObject(raw)) {
    issues.push(wrongShape(path, 'an object of row answers', id));
    return issues;
  }

  const rowValues = new Set(question.rows.map((row) => row.value));
  const columnValues = new Set(question.columns.map((column) => column.value));

  for (const [rowKey, rowValue] of Object.entries(raw)) {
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
    rowValue.forEach((columnValue, index) => {
      const elementPath = `${rowPath}/${index}`;
      if (typeof columnValue !== 'string') {
        issues.push(wrongShape(elementPath, 'a column value string', `${id}.${rowKey}`));
        return;
      }
      if (seen.has(columnValue)) {
        issues.push(optionNotInList(elementPath, id, `duplicate ${columnValue}`));
        return;
      }
      seen.add(columnValue);
      if (!columnValues.has(columnValue)) issues.push(optionNotInList(elementPath, id, columnValue));
    });
  }

  return issues;
}

function validateAgree(question: QuestionAgree, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = answers[id];
  if (raw === undefined) return issues;
  if (typeof raw === 'number') {
    if (!Number.isInteger(raw) || raw < 1 || raw > 5) {
      issues.push(
        answerIssue(
          'submission/out-of-range',
          path,
          `Value ${raw} is outside the agree scale for "${id}".`,
          'Use a value in 1..5 or "na"',
        ),
      );
    }
    return issues;
  }
  if (typeof raw === 'string' && raw === 'na') {
    if (question.naOption === undefined) issues.push(optionNotInList(path, id, raw));
    return issues;
  }
  issues.push(wrongShape(path, 'an integer 1-5 or "na"', id));
  return issues;
}

function validateText(question: QuestionText | QuestionLongtext, answers: Answers, root: string): Issue[] {
  const issues: Issue[] = [];
  const id = question.id;
  const path = basePath(root, id);
  const raw = answers[id];
  if (raw === undefined || raw === '') return issues;
  if (typeof raw !== 'string') {
    issues.push(wrongShape(path, 'a string', id));
    return issues;
  }
  if (raw.trim() === '') return issues;

  const length = Array.from(raw).length;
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
  if (question.type === 'text' && question.format === 'email' && !EMAIL_PATTERN.test(raw)) {
    issues.push(
      answerIssue(
        'submission/invalid-format',
        path,
        `Text for "${id}" is not a valid email address.`,
        'Enter a valid email address',
      ),
    );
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
      if (answers[question.id] === undefined) return [];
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

function isRequiredAnswerMissing(question: Question, answers: Answers, context: AnswerLookupContext): boolean {
  if (question.type === 'info') return false;
  const raw = answers[question.id];

  if (isCustomType(question)) return !isQuestionAnswered(question, answers, context);

  switch (question.type) {
    case 'single':
      if (raw === undefined || raw === '') return true;
      if (raw === 'other' && question.other === true) return !hasNonEmptyOther(answers, question.id);
      return false;
    case 'multi':
      if (raw === undefined) return true;
      if (!Array.isArray(raw)) return false;
      if (raw.length === 0) return true;
      if (question.other === true && raw.includes('other')) return !hasNonEmptyOther(answers, question.id);
      return false;
    case 'grid':
      if (raw === undefined) return true;
      if (!isPlainObject(raw)) return false;
      return question.rows.some((row) => {
        const value = raw[row.value];
        if (question.mode === 'single') return value === undefined || value === '';
        return value === undefined || (Array.isArray(value) && value.length === 0);
      });
    case 'agree':
    case 'number':
    case 'boolean':
    case 'nps':
    case 'rating':
    case 'slider':
      return raw === undefined;
    case 'date':
    case 'dropdown':
      return raw === undefined || raw === '';
    case 'text':
    case 'longtext':
      return raw === undefined || raw === '' || (typeof raw === 'string' && raw.trim() === '');
    case 'ranking':
      return raw === undefined || (Array.isArray(raw) && raw.length === 0);
    default:
      return false;
  }
}

export function validateRequiredAnswer(
  question: Question,
  answers: Answers,
  options: AnswerValidationOptions = {},
): Issue[] {
  if (question.required !== true) return [];
  const root = options.root ?? '/answers';
  if (!isRequiredAnswerMissing(question, answers, options.context ?? {})) return [];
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

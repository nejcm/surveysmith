import { MAX_CONDITION_DEPTH, type Issue } from '../types.js';
import { addAjvIssues } from './ajv-errors.js';
import { conditionValidator, nextValidator, questionValidator, validators } from './schema.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateLocalized(value: unknown, path: string, issues: Issue[]): void {
  const set = validators();
  addAjvIssues(isPlainObject(value) ? set.localizedObject : set.localizedString, value, path, issues);
}

function validateCondition(value: unknown, path: string, depth: number, issues: Issue[]): void {
  if (depth > MAX_CONDITION_DEPTH) return;
  let branchRef = 'conditionLeaf';
  if (isPlainObject(value)) {
    if (Object.hasOwn(value, 'all')) branchRef = 'conditionAll';
    else if (Object.hasOwn(value, 'any')) branchRef = 'conditionAny';
    else if (Object.hasOwn(value, 'not')) branchRef = 'conditionNot';
  }
  const validate = conditionValidator(branchRef);
  addAjvIssues(validate, value, path, issues, { conditionLeaf: branchRef === 'conditionLeaf' });

  if (!isPlainObject(value)) return;
  if (branchRef === 'conditionAll' && Array.isArray(value.all)) {
    value.all.forEach((child, index) => validateCondition(child, `${path}/all/${index}`, depth + 1, issues));
  } else if (branchRef === 'conditionAny' && Array.isArray(value.any)) {
    value.any.forEach((child, index) => validateCondition(child, `${path}/any/${index}`, depth + 1, issues));
  } else if (branchRef === 'conditionNot' && Object.hasOwn(value, 'not')) {
    validateCondition(value.not, `${path}/not`, depth + 1, issues);
  }
}

function validateNextRule(value: unknown, path: string, issues: Issue[]): void {
  let branchRef = 'nextGoto';
  if (isPlainObject(value)) {
    if (Object.hasOwn(value, 'goto')) branchRef = 'nextGoto';
    else if (Object.hasOwn(value, 'end')) branchRef = 'nextEnd';
  }
  const validate = nextValidator(branchRef);
  addAjvIssues(validate, value, path, issues, { nextRule: true });
  if (isPlainObject(value) && Object.hasOwn(value, 'if')) {
    validateCondition(value.if, `${path}/if`, 1, issues);
  }
}

function validateQuestion(value: unknown, path: string, issues: Issue[]): void {
  if (!isPlainObject(value)) return;
  if (typeof value.type !== 'string') return;
  const validate = questionValidator(value.type);
  if (!validate) return;
  addAjvIssues(validate, value, path, issues);

  if (Object.hasOwn(value, 'title')) validateLocalized(value.title, `${path}/title`, issues);
  if (Object.hasOwn(value, 'description')) validateLocalized(value.description, `${path}/description`, issues);
  if (['single', 'multi', 'dropdown', 'ranking'].includes(value.type) && Array.isArray(value.options)) {
    value.options.forEach((option, index) => {
      if (isPlainObject(option) && Object.hasOwn(option, 'label')) {
        validateLocalized(option.label, `${path}/options/${index}/label`, issues);
      }
    });
  }
  if (value.type === 'grid' && Array.isArray(value.rows)) {
    value.rows.forEach((row, index) => {
      if (isPlainObject(row) && Object.hasOwn(row, 'label')) {
        validateLocalized(row.label, `${path}/rows/${index}/label`, issues);
      }
    });
  }
  if (value.type === 'grid' && Array.isArray(value.columns)) {
    value.columns.forEach((column, index) => {
      if (isPlainObject(column) && Object.hasOwn(column, 'label')) {
        validateLocalized(column.label, `${path}/columns/${index}/label`, issues);
      }
    });
  }
  if (value.type === 'agree' && isPlainObject(value.naOption) && Object.hasOwn(value.naOption, 'label')) {
    validateLocalized(value.naOption.label, `${path}/naOption/label`, issues);
  }
  if (Object.hasOwn(value, 'visibleIf')) {
    validateCondition(value.visibleIf, `${path}/visibleIf`, 1, issues);
  }
}

export function validateStructure(value: unknown): Issue[] {
  const issues: Issue[] = [];
  const set = validators();
  addAjvIssues(set.root, value, '', issues);
  if (!isPlainObject(value)) return issues;

  if (Object.hasOwn(value, 'title')) validateLocalized(value.title, '/title', issues);
  if (Object.hasOwn(value, 'description')) validateLocalized(value.description, '/description', issues);

  if (isPlainObject(value.endings)) {
    for (const key of ['complete', 'screen-out']) {
      const screen = value.endings[key];
      if (!isPlainObject(screen)) continue;
      if (Object.hasOwn(screen, 'title')) validateLocalized(screen.title, `/endings/${key}/title`, issues);
      if (Object.hasOwn(screen, 'description')) {
        validateLocalized(screen.description, `/endings/${key}/description`, issues);
      }
    }
  }

  if (Array.isArray(value.sections)) {
    value.sections.forEach((section, sectionIndex) => {
      const sectionPath = `/sections/${sectionIndex}`;
      if (!isPlainObject(section)) return;
      if (Object.hasOwn(section, 'title')) validateLocalized(section.title, `${sectionPath}/title`, issues);
      if (Object.hasOwn(section, 'description')) {
        validateLocalized(section.description, `${sectionPath}/description`, issues);
      }
      if (Object.hasOwn(section, 'visibleIf')) {
        validateCondition(section.visibleIf, `${sectionPath}/visibleIf`, 1, issues);
      }
      if (Array.isArray(section.questions)) {
        section.questions.forEach((question, questionIndex) => {
          validateQuestion(question, `${sectionPath}/questions/${questionIndex}`, issues);
        });
      }
      if (Array.isArray(section.next)) {
        section.next.forEach((rule, ruleIndex) => {
          validateNextRule(rule, `${sectionPath}/next/${ruleIndex}`, issues);
        });
      }
    });
  }

  return issues;
}

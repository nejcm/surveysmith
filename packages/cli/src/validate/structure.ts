import { MAX_CONDITION_DEPTH } from '@nejcm/surveysmith-core/validate';
import type { Issue } from '../types.js';
import { addAjvIssues } from './ajv-errors.js';
import {
  conditionValidator,
  nextValidator,
  questionLocalizedLayout,
  questionValidator,
  validators,
  type LocalizedFieldLayout,
} from './schema.js';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateLocalized(value: unknown, path: string, issues: Issue[]): void {
  const set = validators();
  addAjvIssues(isPlainObject(value) ? set.localizedObject : set.localizedString, value, path, issues);
}

function validateLocalizedLayout(
  value: unknown,
  layout: LocalizedFieldLayout | null,
  path: string,
  issues: Issue[],
): void {
  if (!layout) return;
  if (layout.kind === 'localized') {
    validateLocalized(value, path, issues);
    return;
  }
  if (layout.kind === 'array') {
    if (!Array.isArray(value)) return;
    value.forEach((item, index) => {
      validateLocalizedLayout(item, layout.item, `${path}/${index}`, issues);
    });
    return;
  }
  if (!isPlainObject(value)) return;
  for (const [key, child] of layout.properties) {
    if (Object.hasOwn(value, key)) {
      validateLocalizedLayout(value[key], child, `${path}/${key}`, issues);
    }
  }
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

  validateLocalizedLayout(value, questionLocalizedLayout(value.type), path, issues);
  if (Object.hasOwn(value, 'visibleIf')) {
    validateCondition(value.visibleIf, `${path}/visibleIf`, 1, issues);
  }
}

export function validateStructure(value: unknown): Issue[] {
  const issues: Issue[] = [];
  const set = validators();
  addAjvIssues(set.root, value, '', issues);
  if (!isPlainObject(value)) return issues;

  validateLocalizedLayout(value, set.rootLocalized, '', issues);

  if (Array.isArray(value.sections)) {
    value.sections.forEach((section, sectionIndex) => {
      const sectionPath = `/sections/${sectionIndex}`;
      if (!isPlainObject(section)) return;
      validateLocalizedLayout(section, set.sectionLocalized, sectionPath, issues);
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

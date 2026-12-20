import type { Answers, Issue, Question, SurveyDefinition } from '@surveysmith/core';
import { SV_ATTR } from '../contract.js';
import {
  agreeInputId,
  gridInputId,
  optionInputId,
  otherInputId,
  otherOptionId,
  rankingMoveId,
  surveyPrefix,
  textInputId,
} from '@surveysmith/core/adapter';
import {
  answerAt,
  arrayContains,
  authoredOptionIndex,
  isOtherEnabled,
  orderedOptions,
  questionPrefilled,
  rankingOptionIndex,
  rankingOrder,
} from './prefill.js';
import { errorMessage, markAttr, resolveLocalizedText, type RenderableQuestion, type RenderInput } from './shared.js';

function questionErrors(input: RenderInput, question: Question): Issue[] {
  const issues = Object.hasOwn(input.state.errors, question.id) ? input.state.errors[question.id]! : [];
  if (!issues.some((issue) => issue.code === 'submission/invalid-value')) return issues;
  return issues.filter((issue) => issue.code !== 'submission/missing-required');
}

function questionMessage(issue: Issue): string {
  return issue.code === 'submission/invalid-value' && issue.message && issue.message !== 'invalid-value'
    ? issue.message
    : errorMessage(issue);
}

export function baseErrorKeys(questionId: string, issues: Issue[]): { base: boolean; other: boolean } {
  let base = false;
  let other = false;
  for (const issue of issues) {
    if (issue.path === `/answers/${questionId}.other`) other = true;
    else base = true;
  }
  return { base, other };
}

export function gridRowInvalid(questionId: string, rowValue: string, issues: Issue[]): boolean {
  const base = `/answers/${questionId}`;
  const row = `${base}/${rowValue}`;
  return issues.some((issue) => issue.path === base || issue.path === row || issue.path.startsWith(`${row}/`));
}

function sameDescribedBy(ids: Array<string | null>): string | undefined {
  const unique: string[] = [];
  for (const id of ids) {
    if (id !== null && !unique.includes(id)) unique.push(id);
  }
  return unique.length > 0 ? unique.join(' ') : undefined;
}

export type QuestionChrome = {
  id: string;
  prefix: string;
  errors: Issue[];
  prefilled: boolean;
  titleText: string;
  descriptionText: string;
  required: boolean;
  descriptionId: string;
  prefilledId: string;
  errorId: string;
  messages: string[];
  describedBy: string | undefined;
};

export function questionChrome(input: RenderInput, question: Question): QuestionChrome {
  const prefix = surveyPrefix(input.def);
  const id = question.id;
  const errors = questionErrors(input, question);
  const prefilled = questionPrefilled(input, question);
  const descriptionText =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  const descriptionId = `${prefix}-${id}-description`;
  const prefilledId = `${prefix}-${id}-prefilled`;
  const errorId = `${prefix}-${id}-error`;
  const messages = [...new Set(errors.map(questionMessage))];
  const required = question.required === true && question.type !== 'info';
  const titleText = resolveLocalizedText(question.title, input.locale);
  return {
    id,
    prefix,
    errors,
    prefilled,
    titleText,
    descriptionText,
    required,
    descriptionId,
    prefilledId,
    errorId,
    messages,
    describedBy: sameDescribedBy([
      descriptionText === '' ? null : descriptionId,
      prefilled ? prefilledId : null,
      errors.length === 0 ? null : errorId,
    ]),
  };
}

export function questionAttrs(question: Question, chrome: QuestionChrome): Record<string, string | undefined> {
  return {
    [SV_ATTR.id]: chrome.id,
    [SV_ATTR.type]: question.type,
    [SV_ATTR.state]: chrome.errors.length > 0 ? 'error' : 'normal',
    [SV_ATTR.prefilled]: markAttr(chrome.prefilled),
  };
}

function selectsOther(question: Question, value: unknown): boolean {
  if (question.type === 'single') return value === 'other';
  if (question.type === 'multi') return arrayContains(value, 'other');
  return false;
}

function primaryControlId(
  def: SurveyDefinition,
  question: Question,
  answers: Answers,
  optionOrder?: (questionId: string) => string[],
): string | null {
  switch (question.type) {
    case 'single':
    case 'multi': {
      const first = orderedOptions(question, optionOrder)[0];
      if (first) return optionInputId(def, question.id, authoredOptionIndex(question, first.value));
      return question.other === true ? otherOptionId(def, question.id) : null;
    }
    case 'agree':
      return agreeInputId(def, question.id, 1);
    case 'nps':
    case 'rating':
      return optionInputId(def, question.id, 0);
    case 'ranking': {
      const first = rankingOrder(question, answers)[0];
      if (!first) return null;
      const index = rankingOptionIndex(question, first.value);
      return rankingMoveId(def, question.id, index, question.options.length > 1 ? 'down' : 'up');
    }
    case 'boolean':
      return optionInputId(def, question.id, 0);
    case 'grid': {
      const row = question.rows[0];
      if (!row) return null;
      return gridInputId(def, question.id, row.value, 0);
    }
    case 'info':
      return null;
    default:
      return textInputId(def, question.id);
  }
}

function errorTargetId(input: RenderInput, question: Question, issue: Issue): string | null {
  if (issue.path.endsWith('.other')) {
    const base = answerAt(input.state.answers, question.id);
    if (isOtherEnabled(question) && selectsOther(question, base)) {
      return otherInputId(input.def, question.id);
    }
    return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
  }
  if (question.type === 'grid') {
    const prefix = `/answers/${question.id}/`;
    if (issue.path.startsWith(prefix)) {
      const remainder = issue.path.slice(prefix.length);
      const slash = remainder.indexOf('/');
      const rowKey = slash === -1 ? remainder : remainder.slice(0, slash);
      if (question.rows.some((row) => row.value === rowKey)) {
        return gridInputId(input.def, question.id, rowKey, 0);
      }
    }
  }
  return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
}

type ErrorGroup = { targetId: string; title: string; messages: string[] };

export function errorGroups(input: RenderInput, questionMap: Map<string, RenderableQuestion>): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const questionId of input.state.page.questions) {
    const question = questionMap.get(questionId);
    if (!question) continue;
    const issues = questionErrors(input, question);
    if (issues.length === 0) continue;
    const title = resolveLocalizedText(question.title, input.locale);
    for (const issue of issues) {
      const targetId = errorTargetId(input, question, issue);
      if (targetId === null) continue;
      const message = questionMessage(issue);
      const existing = groups.get(targetId);
      if (existing) {
        if (!existing.messages.includes(message)) existing.messages.push(message);
      } else {
        groups.set(targetId, { targetId, title, messages: [message] });
      }
    }
  }
  return [...groups.values()];
}

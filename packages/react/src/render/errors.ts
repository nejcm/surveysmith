import type { Issue, Question } from '@surveysmith/core';
import {
  baseErrorKeys,
  errorGroups,
  gridRowInvalid,
  markAttr,
  questionErrors,
  questionMessage,
  questionPrefilled,
  resolveLocalizedText,
  surveyPrefix,
} from '@surveysmith/core/adapter';
import { SV_ATTR } from '../contract.js';
import type { RenderInput } from './shared.js';

export { baseErrorKeys, errorGroups, gridRowInvalid };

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
  const descriptionText = resolveLocalizedText(question.description, input.locale);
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

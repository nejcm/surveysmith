import type { Answers, HiddenValues, QuestionType, SurveyDefinition, SurveyOptions } from '@nejcm/surveysmith-core';
import type { Draft } from '@nejcm/surveysmith-core/adapter';
import { parsePrefill } from '@nejcm/surveysmith-core/agent';
import { canonicalValue, normalizePrefillFragment } from './definition-key.js';

export type PreparedSnapshot = {
  fragment: string;
  hidden: HiddenValues;
  coreOptions: SurveyOptions;
  prefilled: Answers;
  rejectedCount: number;
  draft?: Draft | null;
};

export type PreparedState = {
  setupKey: string;
  prepared: PreparedSnapshot;
  revision: number;
};

export function sameHidden(left: HiddenValues, right: HiddenValues): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && left[key] === right[key]);
}

export function sameAnswers(left: Answers, right: Answers): boolean {
  return canonicalValue(left) === canonicalValue(right);
}

export function prepareSetupKey(
  definitionFingerprint: string,
  hidden: HiddenValues | undefined,
  prefill: string | undefined,
): string {
  return `${definitionFingerprint}\n${normalizePrefillFragment(prefill ?? '')}\n${canonicalValue(hidden ?? {})}`;
}

export function prepareSnapshot(
  definition: SurveyDefinition,
  options: SurveyOptions | undefined,
  locale: string | undefined,
  types: readonly QuestionType[] | undefined,
  fragment: string,
  hidden: HiddenValues,
): PreparedSnapshot {
  const parsed = parsePrefill(definition, fragment, types ?? options?.types);
  const prefilled: Answers = {
    ...options?.prefill,
    ...options?.prefilled,
    ...parsed.answers,
  };
  const coreOptions: SurveyOptions = {
    ...options,
    prefilled,
    hidden,
    locale: locale ?? options?.locale,
    types: types ?? options?.types,
  };
  return { fragment, hidden, coreOptions, prefilled, rejectedCount: parsed.rejectedCount };
}

import type {
  Answers,
  Issue,
  LocalizedText,
  Progress,
  Question,
  QuestionGrid,
  QuestionMulti,
  QuestionRanking,
  QuestionSingle,
  State,
  SurveyDefinition,
} from '@surveysmith/core';
import { SV_ATTR } from '../contract.js';

export type HeadingTag = 'h3' | 'h4';

export const RENDERABLE_TYPE_NAMES = [
  'single',
  'multi',
  'grid',
  'agree',
  'text',
  'longtext',
  'info',
  'dropdown',
  'number',
  'boolean',
  'date',
  'slider',
  'nps',
  'rating',
  'ranking',
] as const;

export type RenderableType = (typeof RENDERABLE_TYPE_NAMES)[number];
export type RenderableQuestion = Extract<Question, { type: RenderableType }>;

export const AGREE_LABELS = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

const ERROR_MESSAGES: Record<string, string> = {
  'submission/missing-required': 'Answer this question.',
  'submission/option-not-in-list': 'Choose one of the available options.',
  'submission/wrong-shape': 'Enter a valid answer.',
  'submission/too-short': 'The answer is too short.',
  'submission/too-long': 'The answer is too long.',
  'submission/invalid-format': 'Enter a valid email address.',
  'submission/exclusive-conflict': 'Choose either an exclusive option or other options, not both.',
  'submission/other-not-selected': 'Select Other before entering Other text.',
  'submission/missing-other': 'Enter text for Other.',
  'submission/out-of-range': 'Choose a value in the allowed range.',
  'submission/step-mismatch': 'Choose a value on an allowed step.',
  'submission/invalid-date': 'Enter a real date in YYYY-MM-DD format.',
  'submission/unknown-row-key': 'Choose an option for this row.',
  'submission/invalid-ranking': 'Rank every item once in the order you prefer.',
  'submission/invalid-value': 'Enter a valid answer.',
};

export function resolveLocalizedText(value: LocalizedText | undefined, locale?: string): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  if (locale !== undefined && Object.hasOwn(record, locale) && typeof record[locale] === 'string') {
    return record[locale] as string;
  }
  if (Object.hasOwn(record, 'en') && typeof record.en === 'string') return record.en;
  for (const key of Object.keys(record)) {
    const candidate = record[key];
    if (typeof candidate === 'string') return candidate;
  }
  return '';
}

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

export function errorMessage(issue: Issue): string {
  return ERROR_MESSAGES[issue.code] ?? (issue.message !== '' ? issue.message : 'Check this answer.');
}

export function progressText(progress: Progress): string {
  return `Page ${progress.currentPage} of ${progress.totalPages} · ${progress.answered} of ${progress.total} answered`;
}

export function surveyPrefix(def: SurveyDefinition): string {
  return `sv-${def.id}`;
}

export function optionInputId(def: SurveyDefinition, questionId: string, optionIndex: number): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${optionIndex}`;
}

export function otherOptionId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-other-option`;
}

export function otherInputId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-other`;
}

export function sliderNoneId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-none`;
}

export function textInputId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-input`;
}

export function agreeInputId(def: SurveyDefinition, questionId: string, value: number | 'na'): string {
  return `${surveyPrefix(def)}-${questionId}-${value}`;
}

export function gridInputId(def: SurveyDefinition, questionId: string, rowValue: string, columnIndex: number): string {
  return `${surveyPrefix(def)}-${questionId}-${rowValue}-col-${columnIndex}`;
}

export function rankingMoveId(
  def: SurveyDefinition,
  questionId: string,
  index: number,
  direction: 'up' | 'down',
): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${index}-${direction}`;
}

export function authoredOptionIndex(question: QuestionSingle | QuestionMulti, value: string): number {
  return question.options.findIndex((option) => option.value === value);
}

export function answerAt(answers: Answers, key: string): unknown {
  return Object.hasOwn(answers, key) ? answers[key] : undefined;
}

export function arrayContains(value: unknown, item: string): boolean {
  if (!Array.isArray(value)) return false;
  for (let position = 0; position < value.length; position += 1) {
    if (Object.hasOwn(value, position) && value[position] === item) return true;
  }
  return false;
}

function arrayValues(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null;
  const out: unknown[] = [];
  for (let position = 0; position < value.length; position += 1) {
    out.push(Object.hasOwn(value, position) ? value[position] : undefined);
  }
  return out;
}

function sameOrderedStringArray(left: unknown, right: unknown): boolean {
  const values = arrayValues(left);
  const expected = arrayValues(right);
  if (!values || !expected || values.length !== expected.length) return false;
  return values.every((value, index) => typeof value === 'string' && value === expected[index]);
}

function sameStringArray(left: unknown, right: unknown): boolean {
  const values = arrayValues(left);
  const expected = arrayValues(right);
  if (!values || !expected || values.length !== expected.length) return false;
  if (!values.every((value): value is string => typeof value === 'string')) return false;
  if (!expected.every((value): value is string => typeof value === 'string')) return false;
  const sortedValues = values.toSorted();
  const sortedExpected = expected.toSorted();
  return sortedValues.every((value, index) => value === sortedExpected[index]);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameGridAnswer(question: QuestionGrid, current: unknown, prefilled: unknown): boolean {
  if (!isRecord(current) || !isRecord(prefilled)) return false;
  const currentKeys = Object.keys(current).toSorted();
  const prefilledKeys = Object.keys(prefilled).toSorted();
  if (currentKeys.length !== prefilledKeys.length) return false;
  if (!currentKeys.every((key, index) => key === prefilledKeys[index])) return false;
  for (const row of question.rows) {
    if (!Object.hasOwn(current, row.value)) continue;
    const left = current[row.value];
    const right = prefilled[row.value];
    if (question.mode === 'single') {
      if (left !== right) return false;
    } else if (!sameStringArray(left, right)) {
      return false;
    }
  }
  return true;
}

export function selectsOther(question: Question, value: unknown): boolean {
  if (question.type === 'single') return value === 'other';
  if (question.type === 'multi') return arrayContains(value, 'other');
  return false;
}

export function isOtherEnabled(question: Question): boolean {
  return (question.type === 'single' || question.type === 'multi') && question.other === true;
}

export function gridRowAnswer(answers: Answers, questionId: string, rowValue: string): unknown {
  const grid = answerAt(answers, questionId);
  if (!isRecord(grid) || !Object.hasOwn(grid, rowValue)) return undefined;
  return grid[rowValue];
}

export function orderedOptions(
  question: QuestionSingle | QuestionMulti,
  optionOrder?: (questionId: string) => string[],
): QuestionSingle['options'] {
  const byValue = new Map(question.options.map((option) => [option.value, option]));
  const ordered: QuestionSingle['options'] = [];
  const used = new Set<string>();
  for (const value of optionOrder?.(question.id) ?? []) {
    const option = byValue.get(value);
    if (option && !used.has(value)) {
      ordered.push(option);
      used.add(value);
    }
  }
  for (const option of question.options) {
    if (!used.has(option.value)) {
      ordered.push(option);
      used.add(option.value);
    }
  }
  return ordered;
}

export type RenderInput = {
  def: SurveyDefinition;
  state: State;
  rankingStatus?: Record<string, string>;
  locale?: string;
  unstyled?: boolean;
  prefilled?: Answers;
  rejectedCount?: number;
  optionOrder?: (questionId: string) => string[];
  submitting?: boolean;
  submitError?: string | null;
  exitHook?: boolean;
  skipAnimations?: boolean;
  pageKey?: number;
};

function sameJson(current: unknown, prefilled: unknown): boolean {
  if (current === prefilled) return true;
  if (Array.isArray(prefilled)) {
    return (
      Array.isArray(current) &&
      current.length === prefilled.length &&
      prefilled.every((item, index) => sameJson(current[index], item))
    );
  }
  if (!isRecord(current) || !isRecord(prefilled)) return false;
  const keys = Object.keys(prefilled);
  return (
    keys.length === Object.keys(current).length &&
    keys.every((key) => Object.hasOwn(current, key) && sameJson(current[key], prefilled[key]))
  );
}

export function prefilledKeyMatches(input: RenderInput, question: Question, key: string): boolean {
  if (input.prefilled === undefined || !Object.hasOwn(input.prefilled, key)) return false;
  const prefilled = input.prefilled[key];
  const current = answerAt(input.state.answers, key);
  if (key === `${question.id}.other`) {
    return typeof current === 'string' && typeof prefilled === 'string' && current === prefilled;
  }
  switch (question.type) {
    case 'multi':
      return sameStringArray(current, prefilled);
    case 'ranking':
      return sameOrderedStringArray(current, prefilled);
    case 'grid':
      return sameGridAnswer(question, current, prefilled);
    default:
      return sameJson(current, prefilled);
  }
}

export function questionPrefilled(input: RenderInput, question: Question): boolean {
  if (prefilledKeyMatches(input, question, question.id)) return true;
  return isOtherEnabled(question) && prefilledKeyMatches(input, question, `${question.id}.other`);
}

export function markAttr(mark: boolean): 'true' | undefined {
  return mark ? 'true' : undefined;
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

export function rankingOrder(question: QuestionRanking, answers: Answers): QuestionRanking['options'] {
  const byValue = new Map(question.options.map((option) => [option.value, option]));
  const out: QuestionRanking['options'] = [];
  const used = new Set<string>();
  const raw = answerAt(answers, question.id);
  if (Array.isArray(raw)) {
    for (const value of raw) {
      if (typeof value !== 'string' || used.has(value)) continue;
      const option = byValue.get(value);
      if (!option) continue;
      out.push(option);
      used.add(value);
    }
  }
  for (const option of question.options) {
    if (used.has(option.value)) continue;
    out.push(option);
    used.add(option.value);
  }
  return out;
}

export function rankingOptionIndex(question: QuestionRanking, value: string): number {
  return question.options.findIndex((option) => option.value === value);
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

export function errorTargetId(input: RenderInput, question: Question, issue: Issue): string | null {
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

export type ErrorGroup = { targetId: string; title: string; messages: string[] };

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

export type QuestionMaps = {
  questionMap: Map<string, RenderableQuestion>;
  sectionMap: Map<string, SurveyDefinition['sections'][number]>;
  sectionByQuestion: Map<string, string>;
};

export function buildQuestionMaps(def: SurveyDefinition): QuestionMaps {
  const questionMap = new Map<string, RenderableQuestion>();
  const sectionMap = new Map<string, SurveyDefinition['sections'][number]>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id)) {
        questionMap.set(question.id, question as RenderableQuestion);
      }
      if (!sectionByQuestion.has(question.id)) sectionByQuestion.set(question.id, section.id);
    }
  }
  return { questionMap, sectionMap, sectionByQuestion };
}

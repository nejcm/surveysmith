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
  QuestionType,
  Section,
  SurveyDefinition,
} from '@surveysmith/core';
import { RENDERABLE_TYPE_NAMES, type RenderInput, type RenderableQuestion, type Renderer } from './types.js';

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

export const RENDERABLE_TYPES: ReadonlySet<string> = new Set(RENDERABLE_TYPE_NAMES);

export function assertRenderable(
  def: SurveyDefinition,
  renderers?: Readonly<Record<string, Renderer>>,
  types?: readonly QuestionType[],
): void {
  for (const type of Object.keys(renderers ?? {})) {
    if (RENDERABLE_TYPES.has(type)) throw new TypeError(`surveysmith: cannot override built-in renderer "${type}"`);
  }
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (RENDERABLE_TYPES.has(question.type)) continue;
      if (!renderers || !Object.hasOwn(renderers, question.type) || typeof renderers[question.type] !== 'function') {
        throw new Error(
          `surveysmith: unsupported question type "${question.type}" for question "${question.id}" (missing renderer)`,
        );
      }
      if (!types?.some((type) => type.type === question.type)) {
        throw new TypeError(`surveysmith: missing validator for "${question.type}" on question "${question.id}"`);
      }
    }
  }
}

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

export function questionErrors(input: RenderInput, question: Question): Issue[] {
  const issues = Object.hasOwn(input.state.errors, question.id) ? input.state.errors[question.id]! : [];
  if (!issues.some((issue) => issue.code === 'submission/invalid-value')) return issues;
  return issues.filter((issue) => issue.code !== 'submission/missing-required');
}

export function questionMessage(issue: Issue): string {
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

export function authoredOptionIndex(question: QuestionSingle | QuestionMulti | QuestionRanking, value: string): number {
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

function stringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (let i = 0; i < value.length; i += 1) {
    if (!Object.hasOwn(value, i) || typeof value[i] !== 'string') return null;
    out.push(value[i]);
  }
  return out;
}

function sameStringArray(left: unknown, right: unknown, ordered = false): boolean {
  const values = stringArray(left);
  const expected = stringArray(right);
  if (!values || !expected || values.length !== expected.length) return false;
  if (!ordered) {
    values.sort();
    expected.sort();
  }
  return values.every((value, index) => value === expected[index]);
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
  question: QuestionSingle | QuestionMulti | QuestionRanking,
  order: readonly unknown[] = [],
): QuestionSingle['options'] {
  const byValue = new Map(question.options.map((option) => [option.value, option]));
  const ordered: QuestionSingle['options'] = [];
  for (const value of order) {
    if (typeof value !== 'string') continue;
    const option = byValue.get(value);
    if (option) {
      ordered.push(option);
      byValue.delete(value);
    }
  }
  ordered.push(...byValue.values());
  return ordered;
}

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
      return sameStringArray(current, prefilled, true);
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

export function markAttr(mark: boolean): string | undefined {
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

export function rankingMoveId(
  def: SurveyDefinition,
  questionId: string,
  index: number,
  direction: 'up' | 'down',
): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${index}-${direction}`;
}

export function rankingOrder(question: QuestionRanking, answers: Answers): QuestionRanking['options'] {
  const raw = answerAt(answers, question.id);
  return orderedOptions(question, Array.isArray(raw) ? raw : []);
}

export function buildQuestionMaps(def: SurveyDefinition) {
  const questionMap = new Map<string, RenderableQuestion>();
  const sectionMap = new Map<string, Section>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id)) {
        questionMap.set(question.id, question);
      }
      if (!sectionByQuestion.has(question.id)) sectionByQuestion.set(question.id, section.id);
    }
  }
  return { questionMap, sectionMap, sectionByQuestion };
}

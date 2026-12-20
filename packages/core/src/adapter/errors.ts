import type { Answers, Issue, State } from '../types.js';
import type { Question, SurveyDefinition } from '../types.generated.js';
import {
  agreeInputId,
  gridInputId,
  optionInputId,
  otherInputId,
  otherOptionId,
  rankingMoveId,
  textInputId,
} from './ids.js';
import { authoredOptionIndex, orderedOptions, rankingOrder, selectsOther } from './options.js';
import { answerAt, isOtherEnabled } from './prefill.js';
import { resolveLocalizedText } from './view.js';

const ERROR_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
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
});

export function errorMessage(issue: Issue): string {
  return ERROR_MESSAGES[issue.code] ?? (issue.message !== '' ? issue.message : 'Check this answer.');
}

export function questionErrors(input: { state: Pick<State, 'errors'> }, question: Question): Issue[] {
  const issues = Object.hasOwn(input.state.errors, question.id) ? input.state.errors[question.id]! : [];
  if (!issues.some((issue) => issue.code === 'submission/invalid-value')) return issues;
  return issues.filter((issue) => issue.code !== 'submission/missing-required');
}

export function questionMessage(issue: Issue): string {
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

export function primaryControlId(
  def: SurveyDefinition,
  question: Question,
  answers: Answers,
  optionOrder?: (questionId: string) => string[],
): string | null {
  switch (question.type) {
    case 'single':
    case 'multi': {
      const first = orderedOptions(question, optionOrder?.(question.id))[0];
      if (first) return optionInputId(def, question.id, authoredOptionIndex(question, first.value));
      return question.other === true ? otherOptionId(def, question.id) : null;
    }
    case 'agree':
      return agreeInputId(def, question.id, 1);
    case 'nps':
    case 'rating':
    case 'boolean':
      return optionInputId(def, question.id, 0);
    case 'ranking': {
      const first = rankingOrder(question, answers)[0];
      if (!first) return null;
      const index = authoredOptionIndex(question, first.value);
      return rankingMoveId(def, question.id, index, question.options.length > 1 ? 'down' : 'up');
    }
    case 'grid': {
      const row = question.rows[0];
      return row ? gridInputId(def, question.id, row.value, 0) : null;
    }
    case 'info':
      return null;
    default:
      return textInputId(def, question.id);
  }
}

export type ErrorTargetInput = {
  def: SurveyDefinition;
  state: Pick<State, 'answers'>;
  optionOrder?: (questionId: string) => string[];
};

export function errorTargetId(input: ErrorTargetInput, question: Question, issue: Issue): string | null {
  if (issue.path.endsWith('.other')) {
    if (isOtherEnabled(question) && selectsOther(question, answerAt(input.state.answers, question.id))) {
      return otherInputId(input.def, question.id);
    }
  } else if (question.type === 'grid') {
    const prefix = `/answers/${question.id}/`;
    if (issue.path.startsWith(prefix)) {
      const rowKey = issue.path.slice(prefix.length).split('/')[0];
      if (rowKey !== undefined && question.rows.some((row) => row.value === rowKey)) {
        return gridInputId(input.def, question.id, rowKey, 0);
      }
    }
  }
  return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
}

export type ErrorGroup = {
  targetId: string;
  title: string;
  messages: string[];
};

export type ErrorGroupsInput = {
  def: SurveyDefinition;
  state: Pick<State, 'answers' | 'errors' | 'page'>;
  locale?: string;
  optionOrder?: (questionId: string) => string[];
};

export function errorGroups(input: ErrorGroupsInput, questionMap: ReadonlyMap<string, Question>): ErrorGroup[] {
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

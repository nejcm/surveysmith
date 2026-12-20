import type { Answers } from '../types.js';
import type { Question, QuestionMulti, QuestionRanking, QuestionSingle } from '../types.generated.js';
import { answerAt, arrayContains, isRecord } from './prefill.js';

export function selectsOther(question: Question, value: unknown): boolean {
  if (question.type === 'single') return value === 'other';
  if (question.type === 'multi') return arrayContains(value, 'other');
  return false;
}

export function gridRowAnswer(answers: Answers, questionId: string, rowValue: string): unknown {
  const grid = answerAt(answers, questionId);
  return isRecord(grid) ? answerAt(grid, rowValue) : undefined;
}

export function authoredOptionIndex(question: QuestionSingle | QuestionMulti | QuestionRanking, value: string): number {
  return question.options.findIndex((option) => option.value === value);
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
  return [...ordered, ...byValue.values()];
}

export function rankingOrder(question: QuestionRanking, answers: Answers): QuestionRanking['options'] {
  const raw = answerAt(answers, question.id);
  return orderedOptions(question, Array.isArray(raw) ? raw : []);
}

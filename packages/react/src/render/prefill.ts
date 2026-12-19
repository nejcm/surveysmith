import type {
  Answers,
  Question,
  QuestionGrid,
  QuestionMulti,
  QuestionRanking,
  QuestionSingle,
} from '@surveysmith/core';
import type { RenderInput } from './shared.js';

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

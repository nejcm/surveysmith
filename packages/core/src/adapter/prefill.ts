import type { Answers, State } from '../types.js';
import type { Question, QuestionGrid } from '../types.generated.js';

export function isOtherEnabled(question: Question): boolean {
  return (question.type === 'single' || question.type === 'multi') && question.other === true;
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

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

export function sameStringArray(left: unknown, right: unknown, ordered = false): boolean {
  const values = stringArray(left);
  const expected = stringArray(right);
  if (!values || !expected || values.length !== expected.length) return false;
  if (!ordered) {
    values.sort();
    expected.sort();
  }
  return values.every((value, index) => value === expected[index]);
}

export function sameGridAnswer(question: QuestionGrid, current: unknown, prefilled: unknown): boolean {
  if (!isRecord(current) || !isRecord(prefilled)) return false;
  if (!sameStringArray(Object.keys(current), Object.keys(prefilled))) return false;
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

export function sameJson(current: unknown, prefilled: unknown): boolean {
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

export type PrefillInput = {
  state: Pick<State, 'answers'>;
  prefilled?: Answers;
};

export function prefilledKeyMatches(input: PrefillInput, question: Question, key: string): boolean {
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

export function questionPrefilled(input: PrefillInput, question: Question): boolean {
  if (prefilledKeyMatches(input, question, question.id)) return true;
  return isOtherEnabled(question) && prefilledKeyMatches(input, question, `${question.id}.other`);
}

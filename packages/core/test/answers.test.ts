import { describe, expect, test } from 'bun:test';
import type {
  QuestionAgree,
  QuestionGrid,
  QuestionInfo,
  QuestionLongtext,
  QuestionMulti,
  QuestionSingle,
  QuestionText,
} from '../src/types.generated';
import type { Issue } from '../src/types';
import { isQuestionAnswered, validateQuestionValue, validateRequiredAnswer } from '../src/answers';

function pairs(issues: Issue[]): [string, string][] {
  return issues.map((issue) => [issue.code, issue.path]);
}

const single: QuestionSingle = {
  id: 'q',
  type: 'single',
  title: 'Single',
  other: true,
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ],
};

const multi: QuestionMulti = {
  id: 'q',
  type: 'multi',
  title: 'Multi',
  other: true,
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
    { value: 'excl', label: 'Exclusive', exclusive: true },
  ],
};

const grid: QuestionGrid = {
  id: 'g',
  type: 'grid',
  title: 'Grid',
  mode: 'single',
  rows: [
    { value: 'r1', label: 'R1' },
    { value: 'r2', label: 'R2' },
  ],
  columns: [
    { value: 'c1', label: 'C1' },
    { value: 'c2', label: 'C2' },
  ],
};

const multiGrid: QuestionGrid = { ...grid, mode: 'multi' };

const agree: QuestionAgree = { id: 'q', type: 'agree', title: 'Agree', naOption: { label: 'N/A' } };
const agreeNoNa: QuestionAgree = { id: 'q', type: 'agree', title: 'Agree' };

const text: QuestionText = { id: 'q', type: 'text', title: 'Text', minLength: 2, maxLength: 5 };
const emailText: QuestionText = { id: 'q', type: 'text', title: 'Email', format: 'email' };
const longtext: QuestionLongtext = { id: 'q', type: 'longtext', title: 'Longtext', minLength: 2, maxLength: 5 };
const info: QuestionInfo = { id: 'q', type: 'info', title: 'Info' };

describe('first-type answer validators', () => {
  test('single values and other text', () => {
    expect(validateQuestionValue(single, { q: 'a' })).toEqual([]);
    expect(validateQuestionValue(single, { q: 'other', 'q.other': '  hi  ' })).toEqual([]);
    expect(validateQuestionValue(single, {})).toEqual([]);
    expect(validateQuestionValue(single, { q: '' })).toEqual([]);
    expect(pairs(validateQuestionValue(single, { q: 'c' }))).toEqual([['submission/option-not-in-list', '/answers/q']]);
    expect(pairs(validateQuestionValue(single, { q: 42 }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateQuestionValue({ ...single, other: false }, { q: 'other' }))).toEqual([
      ['submission/option-not-in-list', '/answers/q'],
    ]);
    expect(pairs(validateQuestionValue(single, { q: 'other' }))).toEqual([
      ['submission/missing-other', '/answers/q.other'],
    ]);
    expect(pairs(validateQuestionValue(single, { q: 'other', 'q.other': '   ' }))).toEqual([
      ['submission/missing-other', '/answers/q.other'],
    ]);
    expect(pairs(validateQuestionValue(single, { q: 'other', 'q.other': 5 }))).toEqual([
      ['submission/wrong-shape', '/answers/q.other'],
    ]);
    expect(pairs(validateQuestionValue(single, { q: 'other', 'q.other': 'a'.repeat(5001) }))).toEqual([
      ['submission/too-long', '/answers/q.other'],
    ]);
    expect(validateQuestionValue(single, { q: 'other', 'q.other': '😀'.repeat(5000) })).toEqual([]);
    expect(pairs(validateQuestionValue(single, { q: 'other', 'q.other': '😀'.repeat(5001) }))).toEqual([
      ['submission/too-long', '/answers/q.other'],
    ]);
    expect(pairs(validateQuestionValue(single, { q: 'a', 'q.other': 'hi' }))).toEqual([
      ['submission/other-not-selected', '/answers/q.other'],
    ]);
    expect(validateQuestionValue(single, { q: 'a', 'q.other': '   ' })).toEqual([]);
    expect(pairs(validateQuestionValue(single, { q: 'c' }, { root: '/prefill' }))).toEqual([
      ['submission/option-not-in-list', '/prefill/q'],
    ]);
  });

  test('multi values, duplicates, exclusive conflicts and other text', () => {
    expect(validateQuestionValue(multi, { q: ['a', 'b'] })).toEqual([]);
    expect(validateQuestionValue(multi, { q: [] })).toEqual([]);
    expect(validateQuestionValue(multi, {})).toEqual([]);
    expect(validateQuestionValue(multi, { q: ['excl'] })).toEqual([]);
    expect(validateQuestionValue(multi, { q: ['a', 'other'], 'q.other': 'hi' })).toEqual([]);
    expect(pairs(validateQuestionValue(multi, { q: 'a' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateQuestionValue(multi, { q: ['a', 2] }))).toEqual([['submission/wrong-shape', '/answers/q/1']]);
    expect(pairs(validateQuestionValue(multi, { q: ['a', 'z'] }))).toEqual([
      ['submission/option-not-in-list', '/answers/q/1'],
    ]);
    expect(pairs(validateQuestionValue(multi, { q: ['a', 'a'] }))).toEqual([
      ['submission/option-not-in-list', '/answers/q/1'],
    ]);
    expect(pairs(validateQuestionValue(multi, { q: ['excl', 'a'] }))).toEqual([
      ['submission/exclusive-conflict', '/answers/q'],
    ]);
    expect(pairs(validateQuestionValue(multi, { q: ['excl', 'other'], 'q.other': 'hi' }))).toEqual([
      ['submission/exclusive-conflict', '/answers/q'],
    ]);
    expect(pairs(validateQuestionValue(multi, { q: ['a', 'other'] }))).toEqual([
      ['submission/missing-other', '/answers/q.other'],
    ]);
    expect(pairs(validateQuestionValue(multi, { q: ['a'], 'q.other': 'hi' }))).toEqual([
      ['submission/other-not-selected', '/answers/q.other'],
    ]);
  });

  test('single grid values', () => {
    expect(validateQuestionValue(grid, { g: { r1: 'c1', r2: 'c2' } })).toEqual([]);
    expect(validateQuestionValue(grid, { g: {} })).toEqual([]);
    expect(validateQuestionValue(grid, { g: { r1: '', r2: '' } })).toEqual([]);
    expect(validateQuestionValue(grid, {})).toEqual([]);
    expect(pairs(validateQuestionValue(grid, { g: { r3: 'c1' } }))).toEqual([
      ['submission/unknown-row-key', '/answers/g/r3'],
    ]);
    expect(pairs(validateQuestionValue(grid, { g: [] }))).toEqual([['submission/wrong-shape', '/answers/g']]);
    expect(pairs(validateQuestionValue(grid, { g: { r1: 5 } }))).toEqual([['submission/wrong-shape', '/answers/g/r1']]);
    expect(pairs(validateQuestionValue(grid, { g: { r1: 'c3' } }))).toEqual([
      ['submission/option-not-in-list', '/answers/g/r1'],
    ]);
    expect(validateQuestionValue(grid, { g: { r1: undefined } })).toEqual([]);
    for (const badGrid of [new Date(), new Map(), /abc/]) {
      expect(pairs(validateQuestionValue(grid, { g: badGrid }))).toEqual([['submission/wrong-shape', '/answers/g']]);
    }
  });

  test('multi grid values', () => {
    expect(validateQuestionValue(multiGrid, { g: { r1: ['c2', 'c1'], r2: [] } })).toEqual([]);
    expect(pairs(validateQuestionValue(multiGrid, { g: { r1: 'c1' } }))).toEqual([
      ['submission/wrong-shape', '/answers/g/r1'],
    ]);
    expect(pairs(validateQuestionValue(multiGrid, { g: { r1: [5] } }))).toEqual([
      ['submission/wrong-shape', '/answers/g/r1/0'],
    ]);
    expect(pairs(validateQuestionValue(multiGrid, { g: { r1: ['c1', 'c1'] } }))).toEqual([
      ['submission/option-not-in-list', '/answers/g/r1/1'],
    ]);
    expect(pairs(validateQuestionValue(multiGrid, { g: { r1: ['c1', 'c3'] } }))).toEqual([
      ['submission/option-not-in-list', '/answers/g/r1/1'],
    ]);
  });

  test('agree scale', () => {
    expect(validateQuestionValue(agree, { q: 1 })).toEqual([]);
    expect(validateQuestionValue(agree, { q: 5 })).toEqual([]);
    expect(validateQuestionValue(agree, { q: 'na' })).toEqual([]);
    expect(validateQuestionValue(agree, {})).toEqual([]);
    expect(pairs(validateQuestionValue(agree, { q: 0 }))).toEqual([['submission/out-of-range', '/answers/q']]);
    expect(pairs(validateQuestionValue(agree, { q: 6 }))).toEqual([['submission/out-of-range', '/answers/q']]);
    expect(pairs(validateQuestionValue(agree, { q: 3.5 }))).toEqual([['submission/out-of-range', '/answers/q']]);
    expect(pairs(validateQuestionValue(agree, { q: '4' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateQuestionValue(agreeNoNa, { q: 'na' }))).toEqual([
      ['submission/option-not-in-list', '/answers/q'],
    ]);
    expect(pairs(validateQuestionValue(agree, { q: true }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateQuestionValue(agree, { q: Number.NaN }))).toEqual([['submission/out-of-range', '/answers/q']]);
    expect(pairs(validateQuestionValue(agree, { q: {} }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateQuestionValue(agree, { q: 'banana' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
  });

  test('text and longtext length, whitespace and email rules', () => {
    expect(validateQuestionValue(text, { q: 'abc' })).toEqual([]);
    expect(validateQuestionValue(text, { q: ' a ' })).toEqual([]);
    expect(validateQuestionValue(text, { q: '' })).toEqual([]);
    expect(validateQuestionValue(text, { q: '   ' })).toEqual([]);
    expect(validateQuestionValue(text, { q: '😀😀' })).toEqual([]);
    expect(validateQuestionValue(text, { q: '😀😀😀' })).toEqual([]);
    expect(pairs(validateQuestionValue(text, { q: 5 }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateQuestionValue(text, { q: 'a' }))).toEqual([['submission/too-short', '/answers/q']]);
    expect(pairs(validateQuestionValue(text, { q: 'abcdef' }))).toEqual([['submission/too-long', '/answers/q']]);
    expect(pairs(validateQuestionValue(text, { q: '😀😀😀😀😀😀' }))).toEqual([['submission/too-long', '/answers/q']]);
    const capped: QuestionText = { id: 'q', type: 'text', title: 'Capped', maxLength: 6000 };
    expect(pairs(validateQuestionValue(capped, { q: 'a'.repeat(5001) }))).toEqual([
      ['submission/too-long', '/answers/q'],
    ]);
    expect(validateQuestionValue(capped, { q: 'a'.repeat(5000) })).toEqual([]);

    expect(validateQuestionValue(emailText, { q: 'a@b.co' })).toEqual([]);
    expect(validateQuestionValue(emailText, { q: '' })).toEqual([]);
    expect(validateQuestionValue(emailText, { q: '   ' })).toEqual([]);
    expect(pairs(validateQuestionValue(emailText, { q: 'not-email' }))).toEqual([
      ['submission/invalid-format', '/answers/q'],
    ]);

    expect(validateQuestionValue(longtext, { q: 'abc' })).toEqual([]);
    expect(validateQuestionValue(longtext, { q: '   ' })).toEqual([]);
    expect(pairs(validateQuestionValue(longtext, { q: 'a' }))).toEqual([['submission/too-short', '/answers/q']]);
    expect(pairs(validateQuestionValue(longtext, { q: 'abcdef' }))).toEqual([['submission/too-long', '/answers/q']]);
  });

  test('sparse arrays are validated at missing indices', () => {
    const sparse: unknown[] = [];
    sparse.length = 2;
    expect(pairs(validateQuestionValue(multi, { q: sparse }))).toEqual([
      ['submission/wrong-shape', '/answers/q/0'],
      ['submission/wrong-shape', '/answers/q/1'],
    ]);
    const sparseRow: unknown[] = [];
    sparseRow.length = 2;
    expect(pairs(validateQuestionValue(multiGrid, { g: { r1: sparseRow } }))).toEqual([
      ['submission/wrong-shape', '/answers/g/r1/0'],
      ['submission/wrong-shape', '/answers/g/r1/1'],
    ]);
  });

  test('info rejects any answer key', () => {
    expect(validateQuestionValue(info, {})).toEqual([]);
    expect(pairs(validateQuestionValue(info, { q: 'anything' }))).toEqual([['submission/unknown-id', '/answers/q']]);
    expect(pairs(validateQuestionValue(info, { q: '' }))).toEqual([['submission/unknown-id', '/answers/q']]);
  });

  test('prototype properties and inherited answer keys are ignored', () => {
    const agreeConstructor: QuestionAgree = { ...agree, id: 'constructor' };
    const requiredAgreeConstructor: QuestionAgree = { ...agreeConstructor, required: true };
    expect(isQuestionAnswered(agreeConstructor, {})).toBe(false);
    expect(validateQuestionValue(agreeConstructor, {})).toEqual([]);
    expect(pairs(validateRequiredAnswer(requiredAgreeConstructor, {}))).toEqual([
      ['submission/missing-required', '/answers/constructor'],
    ]);

    const infoToString: QuestionInfo = { ...info, id: 'toString' };
    expect(validateQuestionValue(infoToString, {})).toEqual([]);

    const requiredGridToString: QuestionGrid = { ...grid, id: 'toString', required: true };
    expect(pairs(validateRequiredAnswer(requiredGridToString, {}))).toEqual([
      ['submission/missing-required', '/answers/toString'],
    ]);

    const requiredGridRowConstructor: QuestionGrid = {
      ...grid,
      id: 'g',
      required: true,
      rows: [{ value: 'constructor', label: 'Constructor' }],
    };
    expect(pairs(validateRequiredAnswer(requiredGridRowConstructor, { g: {} }))).toEqual([
      ['submission/missing-required', '/answers/g'],
    ]);

    const inheritedAnswers = Object.create({ q: 'a' }) as Record<string, unknown>;
    expect(isQuestionAnswered(single, inheritedAnswers)).toBe(false);
    expect(pairs(validateRequiredAnswer({ ...single, required: true }, inheritedAnswers))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);

    expect(pairs(validateQuestionValue(grid, { g: Object.create({ r1: 'c1' }) }))).toEqual([
      ['submission/wrong-shape', '/answers/g'],
    ]);
  });
});

describe('required answers', () => {
  test('required checks empty values and reports missing-required', () => {
    const requiredSingle = { ...single, required: true };
    expect(pairs(validateRequiredAnswer(requiredSingle, {}))).toEqual([['submission/missing-required', '/answers/q']]);
    expect(pairs(validateRequiredAnswer(requiredSingle, { q: '' }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(validateRequiredAnswer(requiredSingle, { q: 'a' })).toEqual([]);
    expect(validateRequiredAnswer(requiredSingle, { q: 42 })).toEqual([]);
    expect(pairs(validateRequiredAnswer(requiredSingle, { q: 'other' }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(validateRequiredAnswer(requiredSingle, { q: 'other', 'q.other': 'hi' })).toEqual([]);

    const requiredMulti = { ...multi, required: true };
    expect(pairs(validateRequiredAnswer(requiredMulti, { q: [] }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(validateRequiredAnswer(requiredMulti, { q: ['a'] })).toEqual([]);
    expect(validateRequiredAnswer(requiredMulti, { q: 'a' })).toEqual([]);

    const requiredText = { ...text, required: true };
    expect(pairs(validateRequiredAnswer(requiredText, { q: '   ' }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(validateRequiredAnswer(requiredText, { q: 'ab' })).toEqual([]);
    expect(validateRequiredAnswer(requiredText, { q: 5 })).toEqual([]);

    const requiredAgree = { ...agree, required: true };
    expect(pairs(validateRequiredAnswer(requiredAgree, {}))).toEqual([['submission/missing-required', '/answers/q']]);
    expect(validateRequiredAnswer(requiredAgree, { q: 1 })).toEqual([]);

    const requiredInfo = { ...info, required: true };
    expect(validateRequiredAnswer(requiredInfo, {})).toEqual([]);
    expect(validateRequiredAnswer(requiredInfo, { q: 'x' })).toEqual([]);
  });

  test('required grid needs every row answered', () => {
    const requiredGrid = { ...grid, required: true };
    expect(pairs(validateRequiredAnswer(requiredGrid, {}))).toEqual([['submission/missing-required', '/answers/g']]);
    expect(pairs(validateRequiredAnswer(requiredGrid, { g: {} }))).toEqual([
      ['submission/missing-required', '/answers/g'],
    ]);
    expect(pairs(validateRequiredAnswer(requiredGrid, { g: { r1: 'c1' } }))).toEqual([
      ['submission/missing-required', '/answers/g'],
    ]);
    expect(pairs(validateRequiredAnswer(requiredGrid, { g: { r1: 'c1', r2: '' } }))).toEqual([
      ['submission/missing-required', '/answers/g'],
    ]);
    expect(validateRequiredAnswer(requiredGrid, { g: { r1: 'c1', r2: 'c2' } })).toEqual([]);

    const requiredMultiGrid = { ...multiGrid, required: true };
    expect(pairs(validateRequiredAnswer(requiredMultiGrid, { g: { r1: ['c1'], r2: [] } }))).toEqual([
      ['submission/missing-required', '/answers/g'],
    ]);
    expect(validateRequiredAnswer(requiredMultiGrid, { g: { r1: ['c1'], r2: ['c2'] } })).toEqual([]);
    expect(pairs(validateRequiredAnswer(requiredGrid, { g: { r1: undefined, r2: 'c2' } }))).toEqual([
      ['submission/missing-required', '/answers/g'],
    ]);
  });
});

describe('isQuestionAnswered', () => {
  test('follows answer shape per type', () => {
    expect(isQuestionAnswered(single, { q: 'a' })).toBe(true);
    expect(isQuestionAnswered(single, { q: '' })).toBe(false);
    expect(isQuestionAnswered(single, {})).toBe(false);
    expect(isQuestionAnswered(single, { q: 'other' })).toBe(false);
    expect(isQuestionAnswered(single, { q: 'other', 'q.other': 'hi' })).toBe(true);
    expect(isQuestionAnswered(multi, { q: ['a'] })).toBe(true);
    expect(isQuestionAnswered(multi, { q: [] })).toBe(false);
    expect(isQuestionAnswered(multi, { q: ['other'] })).toBe(false);
    expect(isQuestionAnswered(multi, { q: ['other'], 'q.other': 'hi' })).toBe(true);
    expect(isQuestionAnswered(grid, { g: { r1: 'c1' } })).toBe(true);
    expect(isQuestionAnswered(grid, { g: { r1: '' } })).toBe(false);
    expect(isQuestionAnswered(grid, { g: {} })).toBe(false);
    expect(isQuestionAnswered(agree, { q: 3 })).toBe(true);
    expect(isQuestionAnswered(agree, { q: 'na' })).toBe(true);
    expect(isQuestionAnswered(agree, {})).toBe(false);
    expect(isQuestionAnswered(agreeNoNa, { q: 'na' })).toBe(false);
    expect(isQuestionAnswered(agree, { q: Number.NaN })).toBe(false);
    expect(isQuestionAnswered(agree, { q: true })).toBe(false);
    expect(isQuestionAnswered(agree, { q: {} })).toBe(false);
    expect(isQuestionAnswered(agree, { q: 'banana' })).toBe(false);
    expect(isQuestionAnswered(agree, { q: 0 })).toBe(false);
    expect(isQuestionAnswered(agree, { q: 3.5 })).toBe(false);
    expect(isQuestionAnswered(text, { q: 'a' })).toBe(true);
    expect(isQuestionAnswered(text, { q: '   ' })).toBe(false);
    expect(isQuestionAnswered(longtext, { q: 'a' })).toBe(true);
    expect(isQuestionAnswered(longtext, { q: '' })).toBe(false);
    expect(isQuestionAnswered(info, { q: 'x' })).toBe(false);
  });
});

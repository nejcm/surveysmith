import { describe, expect, test } from 'bun:test';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Issue } from '../src/types';
import { isQuestionAnswered, questionAnswerState, validateQuestionValue, validateRequiredAnswer } from '../src/answers';
import { createSurvey, validateSubmission } from '../src/index';
import { buildRespondentPrompt, parsePrefill } from '../src/agent';

const nps: Question = { id: 'q', type: 'nps', title: 'Recommend?' };
const rating: Question = { id: 'q', type: 'rating', title: 'Rate' };
const rating7: Question = { id: 'q', type: 'rating', title: 'Rate', max: 7 };
const ranking: Question = {
  id: 'q',
  type: 'ranking',
  title: 'Rank',
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
    { value: 'c', label: 'C' },
  ],
};

function pairs(issues: Issue[]): [string, string][] {
  return issues.map((issue) => [issue.code, issue.path]);
}

function encoded(value: unknown): string {
  return `#prefill=${encodeURIComponent(JSON.stringify(value))}`;
}

describe('phase 8b answer validation', () => {
  test('nps accepts integers 0-10 only and 0 is answered', () => {
    for (let value = 0; value <= 10; value += 1) expect(validateQuestionValue(nps, { q: value })).toEqual([]);
    for (const value of [-1, 11, 3.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(pairs(validateQuestionValue(nps, { q: value }))).toEqual([['submission/out-of-range', '/answers/q']]);
    }
    expect(pairs(validateQuestionValue(nps, { q: '5' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(validateQuestionValue(nps, {})).toEqual([]);
    expect(isQuestionAnswered(nps, { q: 0 })).toBe(true);
    expect(isQuestionAnswered(nps, {})).toBe(false);
    expect(pairs(validateRequiredAnswer({ ...nps, required: true }, {}))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(validateRequiredAnswer({ ...nps, required: true }, { q: 0 })).toEqual([]);
  });

  test('rating accepts integers 1..max with default 5 and custom max', () => {
    for (let value = 1; value <= 5; value += 1) expect(validateQuestionValue(rating, { q: value })).toEqual([]);
    for (let value = 1; value <= 7; value += 1) expect(validateQuestionValue(rating7, { q: value })).toEqual([]);
    for (const value of [0, -0, 6, 2.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(pairs(validateQuestionValue(rating, { q: value }))).toEqual([['submission/out-of-range', '/answers/q']]);
    }
    expect(pairs(validateQuestionValue(rating7, { q: 8 }))).toEqual([['submission/out-of-range', '/answers/q']]);
    expect(validateQuestionValue(rating7, { q: 7 })).toEqual([]);
    expect(pairs(validateQuestionValue(rating, { q: '3' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    expect(pairs(validateRequiredAnswer({ ...rating, required: true }, {}))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
  });

  test('ranking rejects sparse, accessor, huge and reserved-name arrays without coercion', () => {
    const sparse: unknown[] = [];
    sparse.length = 3;
    sparse[0] = 'a';
    sparse[2] = 'c';
    expect(pairs(validateQuestionValue(ranking, { q: sparse }))).toEqual([
      ['submission/invalid-ranking', '/answers/q'],
    ]);

    let getterCalled = false;
    const accessor: unknown[] = ['a'];
    Object.defineProperty(accessor, '1', {
      enumerable: true,
      get() {
        getterCalled = true;
        return 'b';
      },
    });
    accessor.length = 2;
    expect(pairs(validateQuestionValue(ranking, { q: accessor }))).toEqual([
      ['submission/invalid-ranking', '/answers/q'],
    ]);
    expect(getterCalled).toBe(false);

    const huge = Array.from({ length: 1_000_000 }, () => 'a');
    expect(pairs(validateQuestionValue(ranking, { q: huge }))).toEqual([['submission/invalid-ranking', '/answers/q']]);

    for (const value of [
      ['__proto__', 'constructor', 'prototype'],
      ['constructor', 'prototype', '__proto__'],
    ]) {
      expect(pairs(validateQuestionValue(ranking, { q: value }))).toEqual([
        ['submission/invalid-ranking', '/answers/q'],
      ]);
    }
  });

  test('ranking accepts full permutations and rejects missing, duplicate, unknown and wrong shapes', () => {
    for (const answers of [{ q: ['a', 'b', 'c'] }, { q: ['c', 'a', 'b'] }, { q: [] }, {}]) {
      expect(validateQuestionValue(ranking, answers)).toEqual([]);
    }
    for (const value of [
      ['a', 'b'],
      ['a', 'b', 'b'],
      ['a', 'b', 'z'],
      ['a', 'b', 'c', 'd'],
      ['a', 2, 'c'],
      'abc',
      42,
      null,
    ]) {
      const result = validateQuestionValue(ranking, { q: value });
      if (Array.isArray(value)) {
        expect(pairs(result)).toEqual([['submission/invalid-ranking', '/answers/q']]);
      } else {
        expect(pairs(result)).toEqual([['submission/wrong-shape', '/answers/q']]);
      }
    }
    expect(isQuestionAnswered(ranking, { q: ['a', 'b', 'c'] })).toBe(true);
    expect(isQuestionAnswered(ranking, { q: [] })).toBe(false);
    expect(questionAnswerState(ranking, { q: ['a', 'b', 'c'] }).value).toEqual(['a', 'b', 'c']);
    expect(pairs(validateRequiredAnswer({ ...ranking, required: true }, { q: [] }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
  });
});

function typeDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'types-8b',
    title: 'Types 8b',
    hidden: [{ id: 'src', values: ['web'] }],
    sections: [
      {
        id: 'main',
        questions: [
          { ...nps, id: 'recommend', required: true },
          { ...rating7, id: 'stars', required: true },
          { ...ranking, id: 'order', required: true },
          { id: 'show', type: 'boolean', title: 'Show more' },
        ],
      },
      {
        id: 'more',
        visibleIf: { q: 'show', eq: true },
        questions: [
          { ...nps, id: 'more_nps' },
          { ...rating, id: 'more_rating' },
          { ...ranking, id: 'more_rank' },
        ],
      },
    ],
  };
}

function submission(answers: Record<string, unknown>, outcome = 'complete'): Record<string, unknown> {
  return {
    schemaVersion: 1,
    surveyId: 'types-8b',
    definitionHash: `sha256:${'0'.repeat(64)}`,
    answers,
    hidden: { src: 'web' },
    meta: { outcome },
  };
}

describe('phase 8b submission, state and prefill', () => {
  const validAnswers = { recommend: 0, stars: 7, order: ['c', 'a', 'b'] };

  test('clean answers preserve nps 0 and ranking order; invalid values are rejected', () => {
    const clean = validateSubmission(typeDef(), submission(validAnswers));
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.clean.answers).toEqual(validAnswers);

    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{ ...validAnswers, recommend: 11 }, 'submission/out-of-range', '/answers/recommend'],
      [{ ...validAnswers, recommend: 4.5 }, 'submission/out-of-range', '/answers/recommend'],
      [{ ...validAnswers, recommend: '5' }, 'submission/wrong-shape', '/answers/recommend'],
      [{ ...validAnswers, stars: 8 }, 'submission/out-of-range', '/answers/stars'],
      [{ ...validAnswers, stars: 0 }, 'submission/out-of-range', '/answers/stars'],
      [{ ...validAnswers, order: ['c', 'a'] }, 'submission/invalid-ranking', '/answers/order'],
      [{ ...validAnswers, order: ['c', 'a', 'a'] }, 'submission/invalid-ranking', '/answers/order'],
      [{ ...validAnswers, order: ['c', 'a', 'z'] }, 'submission/invalid-ranking', '/answers/order'],
      [{ ...validAnswers, order: ['c', 'a'] as unknown[] }, 'submission/invalid-ranking', '/answers/order'],
    ];
    for (const [answers, code, path] of cases) {
      const result = validateSubmission(typeDef(), submission(answers));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(pairs(result.issues)).toContainEqual([code, path]);
    }
  });

  test('nps -0 is accepted and normalized to 0 in clean answers and prefill; rating -0 is rejected', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'negative-zero',
      title: 'Negative zero',
      sections: [
        {
          id: 'main',
          questions: [
            { ...nps, id: 'score' },
            { ...rating, id: 'stars' },
          ],
        },
      ],
    };
    const clean = validateSubmission(def, {
      schemaVersion: 1,
      surveyId: 'negative-zero',
      definitionHash: `sha256:${'0'.repeat(64)}`,
      answers: { score: -0, stars: 1 },
      hidden: {},
      meta: { outcome: 'complete' },
    });
    expect(clean.ok).toBe(true);
    if (clean.ok) {
      expect(clean.clean.answers.score).toBe(0);
      expect(Object.is(clean.clean.answers.score, -0)).toBe(false);
    }
    const badRating = validateSubmission(def, {
      schemaVersion: 1,
      surveyId: 'negative-zero',
      definitionHash: `sha256:${'0'.repeat(64)}`,
      answers: { stars: -0 },
      hidden: {},
      meta: { outcome: 'complete' },
    });
    expect(badRating.ok).toBe(false);
    if (!badRating.ok) expect(pairs(badRating.issues)).toEqual([['submission/out-of-range', '/answers/stars']]);

    const prefill = parsePrefill(def, `#prefill=${encodeURIComponent('{"score":-0}')}`);
    expect(prefill.rejected).toEqual([]);
    expect(prefill.answers.score).toBe(0);
    expect(Object.is(prefill.answers.score, -0)).toBe(false);
  });

  test('untouched optional 8b types are absent from state and submission', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'optional-8b',
      title: 'Optional 8b',
      sections: [
        {
          id: 'main',
          questions: [
            { ...nps, id: 'recommend' },
            { ...rating, id: 'stars' },
            { ...ranking, id: 'order' },
          ],
        },
      ],
    };
    const survey = createSurvey(def);
    expect(survey.getState().answers).toEqual({});
    const built = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
    expect(built.answers).toEqual({});
    for (const key of ['recommend', 'stars', 'order']) expect(Object.hasOwn(built.answers, key)).toBe(false);
    const result = validateSubmission(def, built);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.clean.answers).toEqual({});
    const explicit = validateSubmission(def, { ...built, answers: { recommend: 0, stars: 1, order: ['c', 'b', 'a'] } });
    expect(explicit.ok).toBe(true);
    if (explicit.ok) expect(explicit.clean.answers).toEqual({ recommend: 0, stars: 1, order: ['c', 'b', 'a'] });
  });

  test('hidden answers of all three types are scrubbed and rejected when re-added', () => {
    const def = typeDef();
    const hiddenAnswers = {
      recommend: 0,
      stars: 7,
      order: ['c', 'a', 'b'],
      show: false,
      more_nps: 8,
      more_rating: 4,
      more_rank: ['a', 'b', 'c'],
    };
    const survey = createSurvey(def, { answers: hiddenAnswers });
    expect(survey.getState().answers).toMatchObject({ more_nps: 8, more_rating: 4, more_rank: ['a', 'b', 'c'] });
    const submitted = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
    expect(submitted.answers).toEqual({ recommend: 0, stars: 7, order: ['c', 'a', 'b'], show: false });
    const clean = validateSubmission(def, submitted);
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.clean.answers).toEqual(submitted.answers);

    for (const [key, value] of [
      ['more_nps', 8],
      ['more_rating', 4],
      ['more_rank', ['a', 'b', 'c']],
    ] as const) {
      const tampered = validateSubmission(def, {
        ...submitted,
        answers: { ...submitted.answers, [key]: value },
      });
      expect(tampered.ok).toBe(false);
      if (!tampered.ok) {
        expect(pairs(tampered.issues)).toContainEqual(['submission/hidden-answer', `/answers/${key}`]);
      }
    }
  });

  test('state stores and clears nps, rating and ranking answers', () => {
    const def = typeDef();
    const survey = createSurvey(def);
    survey.setAnswer('recommend', 0);
    survey.setAnswer('stars', 7);
    survey.setAnswer('order', ['b', 'c', 'a']);
    expect(survey.getState().answers).toMatchObject({ recommend: 0, stars: 7, order: ['b', 'c', 'a'] });
    expect(survey.getState().progress.answered).toBe(3);
    expect(survey.getOptionOrder('order')).toEqual(['a', 'b', 'c']);
    survey.setAnswer('recommend', undefined);
    survey.setAnswer('order', []);
    expect(survey.getState().answers).not.toHaveProperty('recommend');
    expect(survey.getState().answers).not.toHaveProperty('order');
    expect(survey.getState().progress.answered).toBe(1);
  });

  test('parsePrefill accepts 8b types, preserves ranking order and reports invalid values', () => {
    const def = typeDef();
    const ok = parsePrefill(
      def,
      encoded({
        recommend: 0,
        stars: 7,
        order: ['c', 'a', 'b'],
        show: true,
        more_nps: 9,
        more_rating: 3,
        more_rank: ['b', 'a', 'c'],
      }),
    );
    expect(ok).toEqual({
      answers: {
        recommend: 0,
        stars: 7,
        order: ['c', 'a', 'b'],
        show: true,
        more_nps: 9,
        more_rating: 3,
        more_rank: ['b', 'a', 'c'],
      },
      rejected: [],
      rejectedCount: 0,
    });

    const bad = parsePrefill(
      def,
      encoded({
        recommend: 11,
        stars: 8,
        order: ['c', 'a'],
        show: true,
        more_nps: 2.5,
        more_rating: '4',
        more_rank: ['b', 'b', 'a'],
      }),
    );
    expect(bad.answers).toEqual({ show: true });
    expect(bad.rejectedCount).toBe(6);
    expect(pairs(bad.rejected)).toEqual([
      ['submission/out-of-range', '/prefill/recommend'],
      ['submission/out-of-range', '/prefill/stars'],
      ['submission/invalid-ranking', '/prefill/order'],
      ['submission/out-of-range', '/prefill/more_nps'],
      ['submission/wrong-shape', '/prefill/more_rating'],
      ['submission/invalid-ranking', '/prefill/more_rank'],
    ]);

    const hidden = parsePrefill(def, encoded({ show: false, more_nps: 5, more_rating: 2, more_rank: ['a', 'c', 'b'] }));
    expect(hidden.answers).toEqual({ show: false });
    expect(pairs(hidden.rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/more_nps'],
      ['submission/hidden-answer', '/prefill/more_rating'],
      ['submission/hidden-answer', '/prefill/more_rank'],
    ]);
  });

  test('respondent prompt marks nps/rating as opinion ask and ranking as factual infer', () => {
    const prompt = buildRespondentPrompt(typeDef(), { url: 'https://survey.example/' });
    const start = prompt.indexOf('<<<SURVEYSMITH_SURVEY_DATA_START>>>\n');
    const end = prompt.indexOf('\n<<<SURVEYSMITH_SURVEY_DATA_END>>>');
    const data = JSON.parse(prompt.slice(start + '<<<SURVEYSMITH_SURVEY_DATA_START>>>\n'.length, end)) as {
      sections: Array<{ questions: Array<Record<string, unknown>> }>;
    };
    const questions = data.sections.flatMap((section) => section.questions);
    const byId = new Map(questions.map((question) => [question.id as string, question]));
    expect(byId.get('recommend')).toMatchObject({ kind: 'opinion', agent: 'ask', instruction: 'ask, never infer' });
    expect(byId.get('recommend')?.constraints).toEqual({ min: 0, max: 10, integer: true });
    expect(byId.get('stars')).toMatchObject({ kind: 'opinion', agent: 'ask' });
    expect(byId.get('stars')?.constraints).toEqual({ min: 1, max: 7, integer: true });
    expect(byId.get('order')).toMatchObject({
      kind: 'factual',
      agent: 'infer',
      instruction: 'infer from local evidence only',
    });
    expect(byId.get('order')?.options).toHaveLength(3);
  });
});

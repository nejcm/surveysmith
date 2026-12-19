import { describe, expect, test } from 'bun:test';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Issue } from '../src/types';
import { isQuestionAnswered, validateQuestionValue, validateRequiredAnswer } from '../src/answers';
import { createSurvey, validateSubmission } from '../src/index';
import { buildRespondentPrompt, parsePrefill } from '../src/agent';

const dropdown: Question = {
  id: 'q',
  type: 'dropdown',
  title: 'Country',
  options: [
    { value: 'si', label: 'Slovenia' },
    { value: 'de', label: 'Germany' },
  ],
};
const number: Question = { id: 'q', type: 'number', title: 'Number', min: 0, max: 10, step: 2 };
const boolean: Question = { id: 'q', type: 'boolean', title: 'Boolean' };
const date: Question = { id: 'q', type: 'date', title: 'Date' };
const slider: Question = { id: 'q', type: 'slider', title: 'Slider', min: 0, max: 10, step: 5 };
const sliderDefault: Question = { id: 'q', type: 'slider', title: 'Slider', min: 1, max: 3 };

function pairs(issues: Issue[]): [string, string][] {
  return issues.map((issue) => [issue.code, issue.path]);
}

function encoded(value: unknown): string {
  return `#prefill=${encodeURIComponent(JSON.stringify(value))}`;
}

function summaryIssues(result: ReturnType<typeof parsePrefill>): [string, string][] {
  return pairs(result.rejected);
}

describe('phase 8a answer validation', () => {
  test('dropdown validates option membership and empty values', () => {
    expect(validateQuestionValue(dropdown, { q: 'si' })).toEqual([]);
    expect(validateQuestionValue(dropdown, {})).toEqual([]);
    expect(validateQuestionValue(dropdown, { q: '' })).toEqual([]);
    expect(pairs(validateQuestionValue(dropdown, { q: 'fr' }))).toEqual([
      ['submission/option-not-in-list', '/answers/q'],
    ]);
    expect(pairs(validateQuestionValue(dropdown, { q: 1 }))).toEqual([['submission/wrong-shape', '/answers/q']]);
  });

  test('number validates finite bounds and step from min ?? 0', () => {
    for (const value of [0, 4, 10]) expect(validateQuestionValue(number, { q: value })).toEqual([]);
    for (const value of [-1, 11]) {
      expect(pairs(validateQuestionValue(number, { q: value }))).toEqual([['submission/out-of-range', '/answers/q']]);
    }
    expect(pairs(validateQuestionValue(number, { q: 3 }))).toEqual([['submission/step-mismatch', '/answers/q']]);
    expect(pairs(validateQuestionValue(number, { q: Number.NaN }))).toEqual([
      ['submission/out-of-range', '/answers/q'],
    ]);
    expect(pairs(validateQuestionValue(number, { q: '3' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    const base: Question = { id: 'q', type: 'number', title: 'Base', min: 1, step: 2 };
    expect(validateQuestionValue(base, { q: 3 })).toEqual([]);
    expect(pairs(validateQuestionValue(base, { q: 2 }))).toEqual([['submission/step-mismatch', '/answers/q']]);
    const unbounded: Question = { id: 'q', type: 'number', title: 'Any' };
    expect(validateQuestionValue(unbounded, { q: 1.25 })).toEqual([]);
  });

  test('boolean accepts true and false and treats false as answered', () => {
    expect(validateQuestionValue(boolean, { q: true })).toEqual([]);
    expect(validateQuestionValue(boolean, { q: false })).toEqual([]);
    expect(validateQuestionValue(boolean, {})).toEqual([]);
    expect(pairs(validateQuestionValue(boolean, { q: 'true' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
    const required = { ...boolean, required: true };
    expect(isQuestionAnswered(required, { q: false })).toBe(true);
    expect(validateRequiredAnswer(required, { q: false })).toEqual([]);
    expect(pairs(validateRequiredAnswer(required, {}))).toEqual([['submission/missing-required', '/answers/q']]);
  });

  test('date validates real Gregorian calendar dates without time or zone', () => {
    for (const value of ['2024-02-29', '2023-01-15', '0001-01-01', '9999-12-31']) {
      expect(validateQuestionValue(date, { q: value })).toEqual([]);
    }
    for (const value of [
      '2023-02-29',
      '2026-02-30',
      '0000-01-01',
      '2024-13-01',
      '2024-00-10',
      '2024-2-3',
      '2024-02-29T00:00:00Z',
      '2024-02-29T00:00:00+02:00',
      '20240229',
    ]) {
      expect(pairs(validateQuestionValue(date, { q: value }))).toEqual([['submission/invalid-date', '/answers/q']]);
    }
    expect(validateQuestionValue(date, { q: '' })).toEqual([]);
    expect(pairs(validateQuestionValue(date, { q: 20240229 }))).toEqual([['submission/wrong-shape', '/answers/q']]);
  });

  test('slider validates inclusive bounds and step defaulting to 1 from min', () => {
    for (const value of [0, 5, 10]) expect(validateQuestionValue(slider, { q: value })).toEqual([]);
    for (const value of [-1, 15]) {
      expect(pairs(validateQuestionValue(slider, { q: value }))).toEqual([['submission/out-of-range', '/answers/q']]);
    }
    expect(pairs(validateQuestionValue(slider, { q: 3 }))).toEqual([['submission/step-mismatch', '/answers/q']]);
    for (const value of [1, 2, 3]) expect(validateQuestionValue(sliderDefault, { q: value })).toEqual([]);
    expect(pairs(validateQuestionValue(sliderDefault, { q: 1.5 }))).toEqual([
      ['submission/step-mismatch', '/answers/q'],
    ]);
    const based: Question = { id: 'q', type: 'slider', title: 'Based', min: 2, max: 4, step: 2 };
    expect(validateQuestionValue(based, { q: 2 })).toEqual([]);
    expect(validateQuestionValue(based, { q: 4 })).toEqual([]);
    expect(pairs(validateQuestionValue(based, { q: 3 }))).toEqual([['submission/step-mismatch', '/answers/q']]);
    expect(pairs(validateQuestionValue(slider, { q: '5' }))).toEqual([['submission/wrong-shape', '/answers/q']]);
  });

  test('required checks use each type empty value', () => {
    expect(pairs(validateRequiredAnswer({ ...dropdown, required: true }, {}))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(pairs(validateRequiredAnswer({ ...dropdown, required: true }, { q: '' }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(pairs(validateRequiredAnswer({ ...number, required: true }, {}))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(pairs(validateRequiredAnswer({ ...date, required: true }, { q: '' }))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
    expect(pairs(validateRequiredAnswer({ ...slider, required: true }, {}))).toEqual([
      ['submission/missing-required', '/answers/q'],
    ]);
  });
});

function typeDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'types-8a',
    title: 'Types',
    hidden: [{ id: 'src', values: ['web'] }],
    sections: [
      {
        id: 'main',
        questions: [
          { ...dropdown, id: 'country', required: true },
          { ...number, id: 'age', required: true },
          { ...boolean, id: 'flag', required: true },
          { ...date, id: 'day', required: true },
          { ...slider, id: 'score', required: true },
          {
            id: 'other',
            type: 'text',
            title: 'Other',
            visibleIf: { q: 'flag', eq: true },
          },
        ],
      },
    ],
  };
}

function submission(answers: Record<string, unknown>, outcome = 'complete'): Record<string, unknown> {
  return {
    schemaVersion: 1,
    surveyId: 'types-8a',
    definitionHash: `sha256:${'0'.repeat(64)}`,
    answers,
    hidden: { src: 'web' },
    meta: { outcome },
  };
}

describe('phase 8a submissions, state and prefill', () => {
  const validAnswers = { country: 'si', age: 4, flag: false, day: '2024-02-29', score: 5 };

  test('clean answers keep false booleans and reject invalid values', () => {
    const clean = validateSubmission(typeDef(), submission(validAnswers));
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.clean.answers).toEqual(validAnswers);

    const cases: Array<[Record<string, unknown>, string, string]> = [
      [{ ...validAnswers, country: 'fr' }, 'submission/option-not-in-list', '/answers/country'],
      [{ ...validAnswers, country: 1 }, 'submission/wrong-shape', '/answers/country'],
      [{ ...validAnswers, age: 3 }, 'submission/step-mismatch', '/answers/age'],
      [{ ...validAnswers, age: 12 }, 'submission/out-of-range', '/answers/age'],
      [{ ...validAnswers, flag: 'false' }, 'submission/wrong-shape', '/answers/flag'],
      [{ ...validAnswers, day: '2026-02-30' }, 'submission/invalid-date', '/answers/day'],
      [{ ...validAnswers, score: 3 }, 'submission/step-mismatch', '/answers/score'],
      [{ ...validAnswers, score: -5 }, 'submission/out-of-range', '/answers/score'],
    ];
    for (const [answers, code, path] of cases) {
      const result = validateSubmission(typeDef(), submission(answers));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(pairs(result.issues)).toContainEqual([code, path]);
    }
  });

  test('hidden answers are dropped at submit and rejected when re-added', () => {
    const def = typeDef();
    const survey = createSurvey(def, { answers: { ...validAnswers, other: 'stale' } });
    const submitted = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
    expect(submitted.answers).toEqual(validAnswers);
    expect(submitted.answers).not.toHaveProperty('other');
    const tampered = validateSubmission(def, { ...submitted, answers: { ...submitted.answers, other: 'stale' } });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(pairs(tampered.issues)).toContainEqual(['submission/hidden-answer', '/answers/other']);
  });

  test('state stores false booleans and clears slider answers', () => {
    const def = typeDef();
    const survey = createSurvey(def);
    survey.setAnswer('flag', false);
    expect(survey.getState().answers.flag).toBe(false);
    expect(survey.getState().progress.answered).toBe(1);
    survey.setAnswer('score', 5);
    expect(survey.getState().answers.score).toBe(5);
    survey.setAnswer('score', undefined);
    expect(survey.getState().answers).not.toHaveProperty('score');
    survey.setAnswer('day', '2024-02-29');
    expect(survey.getState().answers.day).toBe('2024-02-29');
  });

  test('parsePrefill accepts and validates all five types', () => {
    const def = typeDef();
    const ok = parsePrefill(def, encoded(validAnswers));
    expect(ok).toEqual({ answers: validAnswers, rejected: [], rejectedCount: 0 });

    const bad = parsePrefill(def, encoded({ country: 'fr', age: 3, flag: 'no', day: '2026-02-30', score: 3 }));
    expect(bad.answers).toEqual({});
    expect(bad.rejectedCount).toBe(5);
    expect(pairs(bad.rejected)).toEqual([
      ['submission/option-not-in-list', '/prefill/country'],
      ['submission/step-mismatch', '/prefill/age'],
      ['submission/wrong-shape', '/prefill/flag'],
      ['submission/invalid-date', '/prefill/day'],
      ['submission/step-mismatch', '/prefill/score'],
    ]);

    const empty = parsePrefill(def, encoded({ country: '', age: undefined, flag: false, day: '', score: undefined }));
    expect(empty).toEqual({ answers: { flag: false }, rejected: [], rejectedCount: 0 });
  });

  test('untouched optional 8a types are omitted from toSubmission and clean answers', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'optional-8a',
      title: 'Optional 8a',
      sections: [
        {
          id: 'main',
          questions: [
            { ...dropdown, id: 'country' },
            { ...number, id: 'age' },
            { ...boolean, id: 'flag' },
            { ...date, id: 'day' },
            { ...slider, id: 'score' },
          ],
        },
      ],
    };
    const survey = createSurvey(def);
    const built = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
    expect(built.answers).toEqual({});
    for (const key of ['country', 'age', 'flag', 'day', 'score']) {
      expect(Object.hasOwn(built.answers, key)).toBe(false);
    }
    const result = validateSubmission(def, built);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.clean.answers).toEqual({});
    const withZero = validateSubmission(def, { ...built, answers: { score: 0 } });
    expect(withZero.ok).toBe(true);
    if (withZero.ok) expect(withZero.clean.answers).toEqual({ score: 0 });
  });

  test('hidden answers of every 8a type are scrubbed and rejected', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'hidden-8a',
      title: 'Hidden 8a',
      sections: [
        {
          id: 'main',
          questions: [{ ...boolean, id: 'show' }],
        },
        {
          id: 'hidden',
          visibleIf: { q: 'show', eq: true },
          questions: [
            { ...dropdown, id: 'country' },
            { ...number, id: 'age' },
            { ...boolean, id: 'flag' },
            { ...date, id: 'day' },
            { ...slider, id: 'score' },
          ],
        },
      ],
    };
    const hiddenAnswers = {
      show: false,
      country: 'si',
      age: 4,
      flag: true,
      day: '2024-02-29',
      score: 5,
    };
    const survey = createSurvey(def, { answers: hiddenAnswers });
    const submitted = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
    expect(submitted.answers).toEqual({ show: false });
    const clean = validateSubmission(def, submitted);
    expect(clean.ok).toBe(true);
    if (clean.ok) expect(clean.clean.answers).toEqual({ show: false });

    for (const [key, value] of [
      ['country', 'si'],
      ['age', 4],
      ['flag', true],
      ['day', '2024-02-29'],
      ['score', 5],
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

  test('prefill round trip handles numeric bounds and calendar edge values', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'prefill-edges',
      title: 'Edges',
      sections: [
        {
          id: 'main',
          questions: [
            { id: 'n', type: 'number', title: 'Number' },
            { id: 's', type: 'slider', title: 'Slider', min: -5, max: 5 },
            { id: 'd', type: 'date', title: 'Date' },
          ],
        },
      ],
    };
    const edges = { n: -2.5, s: 0, d: '2000-02-29' };
    expect(parsePrefill(def, encoded(edges))).toEqual({ answers: edges, rejected: [], rejectedCount: 0 });
    expect(parsePrefill(def, encoded({ d: '0001-01-01' })).answers).toEqual({ d: '0001-01-01' });
    expect(parsePrefill(def, encoded({ d: '9999-12-31' })).answers).toEqual({ d: '9999-12-31' });
    expect(summaryIssues(parsePrefill(def, encoded({ d: '1900-02-29' })))).toEqual([
      ['submission/invalid-date', '/prefill/d'],
    ]);
    const overflow = parsePrefill(def, `#prefill=${encodeURIComponent('{"n":1e309}')}`);
    expect(overflow.answers).toEqual({});
    expect(summaryIssues(overflow)).toEqual([['submission/out-of-range', '/prefill/n']]);
  });

  test('respondent prompt exposes constraints and factual agent kind for the types', () => {
    const prompt = buildRespondentPrompt(typeDef(), { url: 'https://survey.example/' });
    const start = prompt.indexOf('<<<SURVEYSMITH_SURVEY_DATA_START>>>\n');
    const end = prompt.indexOf('\n<<<SURVEYSMITH_SURVEY_DATA_END>>>');
    const data = JSON.parse(prompt.slice(start + '<<<SURVEYSMITH_SURVEY_DATA_START>>>\n'.length, end)) as {
      sections: Array<{ questions: Array<Record<string, unknown>> }>;
    };
    const questions = data.sections.flatMap((section) => section.questions);
    const byId = new Map(questions.map((question) => [question.id as string, question]));
    for (const id of ['country', 'age', 'flag', 'day', 'score']) {
      expect(byId.get(id)).toMatchObject({ kind: 'factual', agent: 'infer' });
    }
    expect(byId.get('age')?.constraints).toEqual({ min: 0, max: 10, step: 2 });
    expect(byId.get('score')?.constraints).toEqual({ min: 0, max: 10, step: 5 });
    expect(byId.get('day')?.constraints).toEqual({ format: 'YYYY-MM-DD' });
    expect(byId.get('country')?.options).toHaveLength(2);
  });
});

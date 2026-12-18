import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Issue, QuestionType } from '../src/types';
import { defineQuestionType, validateSubmission } from '../src/index';

function catalogueCodes(): string[] {
  const spec = readFileSync(join(import.meta.dir, '../../../docs/spec.md'), 'utf8');
  const codes: string[] = [];
  for (const match of spec.matchAll(/^\|\s*`(submission\/[a-z0-9-]+)`\s*\|\s*(error|warning)\s*\|/gm)) {
    const code = match[1];
    if (code !== undefined) codes.push(code);
  }
  return codes.toSorted();
}

function scenarioDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'codes',
    title: 'Codes',
    hidden: [{ id: 'src', values: ['web', 'email'] }],
    sections: [
      {
        id: 'main',
        questions: [
          {
            id: 'single',
            type: 'single',
            title: 'Single',
            required: true,
            other: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          {
            id: 'multi',
            type: 'multi',
            title: 'Multi',
            other: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
              { value: 'none', label: 'None', exclusive: true },
            ],
          },
          {
            id: 'grid',
            type: 'grid',
            title: 'Grid',
            mode: 'single',
            rows: [{ value: 'r1', label: 'R1' }],
            columns: [{ value: 'c1', label: 'C1' }],
          },
          { id: 'text', type: 'text', title: 'Text', minLength: 2, maxLength: 5 },
          { id: 'email', type: 'text', title: 'Email', format: 'email' },
          { id: 'number', type: 'number', title: 'Number', min: 0, max: 10, step: 2 },
          { id: 'nps', type: 'nps', title: 'NPS' },
          { id: 'date', type: 'date', title: 'Date' },
          {
            id: 'ranking',
            type: 'ranking',
            title: 'Ranking',
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          {
            id: 'hidden_q',
            type: 'single',
            title: 'Hidden',
            options: [{ value: 'a', label: 'A' }],
            visibleIf: { q: 'single', eq: 'b' },
          },
          { id: 'agree', type: 'agree', title: 'Agree' },
          { id: 'req', type: 'text', title: 'Required', required: true },
        ],
      },
    ],
  };
}

function validSubmission(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    surveyId: 'codes',
    definitionHash: 'sha256:abc',
    answers: { single: 'a', req: 'ok' },
    hidden: { src: 'web' },
    meta: { outcome: 'complete' },
  };
}

function withAnswers(answers: Record<string, unknown>): Record<string, unknown> {
  return { ...validSubmission(), answers: { single: 'a', req: 'ok', ...answers } };
}

function withMeta(meta: Record<string, unknown>): Record<string, unknown> {
  return { ...validSubmission(), meta };
}

const custom = defineQuestionType({
  type: 'custom',
  validate: (value) => (value === 'ok' ? null : ['invalid']),
});

function customDef(): SurveyDefinition {
  const question = { id: 'c', type: 'custom', title: 'Custom' } as unknown as Question;
  return {
    schemaVersion: 1,
    id: 'codes',
    title: 'Codes',
    sections: [{ id: 'main', questions: [question] }],
  };
}

type Scenario = {
  code: string;
  path: string;
  submission: unknown;
  def?: SurveyDefinition;
  types?: QuestionType[];
};

const scenarios: Scenario[] = [
  { code: 'submission/invalid-shape', path: '', submission: null },
  { code: 'submission/schema-version', path: '/schemaVersion', submission: { ...validSubmission(), schemaVersion: 2 } },
  { code: 'submission/survey-mismatch', path: '/surveyId', submission: { ...validSubmission(), surveyId: 'other' } },
  { code: 'submission/unknown-id', path: '/answers/ghost', submission: withAnswers({ ghost: 'a' }) },
  { code: 'submission/hidden-answer', path: '/answers/hidden_q', submission: withAnswers({ hidden_q: 'a' }) },
  { code: 'submission/wrong-shape', path: '/answers/single', submission: withAnswers({ single: 42 }) },
  {
    code: 'submission/missing-required',
    path: '/answers/req',
    submission: { ...validSubmission(), answers: { single: 'a' } },
  },
  { code: 'submission/option-not-in-list', path: '/answers/single', submission: withAnswers({ single: 'z' }) },
  {
    code: 'submission/unknown-row-key',
    path: '/answers/grid/r9',
    submission: withAnswers({ grid: { r9: 'c1' } }),
  },
  {
    code: 'submission/invalid-value',
    path: '/answers/c',
    submission: {
      schemaVersion: 1,
      surveyId: 'codes',
      definitionHash: 'sha256:abc',
      answers: { c: 'bad' },
      hidden: {},
      meta: { outcome: 'complete' },
    },
    def: customDef(),
    types: [custom],
  },
  {
    code: 'submission/exclusive-conflict',
    path: '/answers/multi',
    submission: withAnswers({ multi: ['none', 'a'] }),
  },
  {
    code: 'submission/other-not-selected',
    path: '/answers/single.other',
    submission: withAnswers({ single: 'a', 'single.other': 'x' }),
  },
  {
    code: 'submission/missing-other',
    path: '/answers/single.other',
    submission: withAnswers({ single: 'other' }),
  },
  { code: 'submission/too-short', path: '/answers/text', submission: withAnswers({ text: 'x' }) },
  { code: 'submission/too-long', path: '/answers/text', submission: withAnswers({ text: 'abcdef' }) },
  { code: 'submission/invalid-format', path: '/answers/email', submission: withAnswers({ email: 'nope' }) },
  { code: 'submission/out-of-range', path: '/answers/nps', submission: withAnswers({ nps: 11 }) },
  { code: 'submission/step-mismatch', path: '/answers/number', submission: withAnswers({ number: 1 }) },
  { code: 'submission/invalid-date', path: '/answers/date', submission: withAnswers({ date: '2023-02-30' }) },
  { code: 'submission/invalid-ranking', path: '/answers/ranking', submission: withAnswers({ ranking: ['a'] }) },
  {
    code: 'submission/unknown-hidden',
    path: '/hidden/nope',
    submission: { ...validSubmission(), hidden: { nope: 'x' } },
  },
  {
    code: 'submission/unknown-hidden-value',
    path: '/hidden/src',
    submission: { ...validSubmission(), hidden: { src: 'other' } },
  },
  { code: 'submission/invalid-metadata', path: '/meta/outcome', submission: withMeta({ outcome: 'done' }) },
  {
    code: 'submission/client-too-large',
    path: '/meta/client',
    submission: withMeta({ outcome: 'complete', client: { x: 'a'.repeat(5000) } }),
  },
];

const deferredCodes = [
  'submission/body-too-large',
  'submission/hash-mismatch',
  'submission/honeypot',
  'submission/invalid-json',
  'submission/min-time',
  'submission/prefill-invalid',
  'submission/rate-limited',
  'submission/turnstile-failed',
].toSorted();

test('every non-deferred submission code in docs/spec.md is implemented and tested', () => {
  const catalogue = catalogueCodes();
  expect(catalogue.length).toBeGreaterThan(20);
  const covered = new Set<string>();
  for (const scenario of scenarios) {
    const result = validateSubmission(scenario.def ?? scenarioDef(), scenario.submission, {
      types: scenario.types,
    });
    expect(result.ok).toBe(false);
    if (result.ok) continue;
    const matching = result.issues.filter((issue) => issue.code === scenario.code && issue.path === scenario.path);
    expect({ code: scenario.code, path: scenario.path, matches: matching.length }).toEqual({
      code: scenario.code,
      path: scenario.path,
      matches: expect.any(Number),
    });
    expect(matching.length).toBeGreaterThan(0);
    expect(matching.every((issue: Issue) => issue.severity === 'error')).toBe(true);
    covered.add(scenario.code);
  }
  const implemented = catalogue.filter((code) => !deferredCodes.includes(code));
  expect([...covered].toSorted()).toEqual(implemented);
  expect(deferredCodes.filter((code) => !catalogue.includes(code))).toEqual([]);
  expect(catalogue.filter((code) => deferredCodes.includes(code))).toEqual(deferredCodes);
});

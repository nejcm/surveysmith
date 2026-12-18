import { describe, expect, test } from 'bun:test';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Issue } from '../src/types';
import { defineQuestionType, validateSubmission } from '../src/index';

function baseDefinition(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'sub',
    title: 'Submission',
    hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'skin' }],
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
            rows: [
              { value: 'r1', label: 'R1' },
              { value: 'r2', label: 'R2' },
            ],
            columns: [
              { value: 'c1', label: 'C1' },
              { value: 'c2', label: 'C2' },
            ],
          },
          {
            id: 'mgrid',
            type: 'grid',
            title: 'Multi grid',
            mode: 'multi',
            rows: [
              { value: 'r1', label: 'R1' },
              { value: 'r2', label: 'R2' },
            ],
            columns: [
              { value: 'c1', label: 'C1' },
              { value: 'c2', label: 'C2' },
            ],
          },
          {
            id: 'agree',
            type: 'agree',
            title: 'Agree',
            required: true,
            naOption: { label: 'N/A' },
          },
          { id: 'text', type: 'text', title: 'Text', minLength: 2, maxLength: 5 },
          { id: 'longtext', type: 'longtext', title: 'Longtext' },
          { id: 'email', type: 'text', title: 'Email', format: 'email' },
          { id: 'info', type: 'info', title: 'Info' },
          {
            id: 'dropdown',
            type: 'dropdown',
            title: 'Dropdown',
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          { id: 'number', type: 'number', title: 'Number', min: 0, max: 10, step: 2 },
          { id: 'boolean', type: 'boolean', title: 'Boolean' },
          { id: 'nps', type: 'nps', title: 'NPS' },
          { id: 'rating', type: 'rating', title: 'Rating', max: 5 },
          { id: 'date', type: 'date', title: 'Date' },
          { id: 'slider', type: 'slider', title: 'Slider', min: 0, max: 10, step: 1 },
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
            visibleIf: { q: 'single', eq: 'b' },
            options: [{ value: 'a', label: 'A' }],
          },
          { id: 'req', type: 'text', title: 'Required', required: true },
        ],
      },
    ],
  };
}

function validSubmission(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    surveyId: 'sub',
    definitionHash: 'sha256:abc',
    answers: { single: 'a', agree: 3, req: 'ok' },
    hidden: { src: 'web' },
    meta: { outcome: 'complete' },
  };
}

function pairs(issues: Issue[]): [string, string][] {
  return issues.map((issue) => [issue.code, issue.path]);
}

function validation(def: SurveyDefinition, submission: unknown, options?: Parameters<typeof validateSubmission>[2]) {
  return validateSubmission(def, submission, options);
}

describe('validateSubmission clean normalization', () => {
  test('normalizes visible answers, hidden, prefilled and defaults meta', () => {
    const def = baseDefinition();
    const submission = {
      schemaVersion: 1,
      surveyId: 'sub',
      definitionHash: 'sha256:abc',
      answers: {
        single: 'a',
        multi: ['other', 'b', 'a'],
        'multi.other': '  hi  ',
        grid: { r2: 'c2', r1: 'c1' },
        mgrid: { r2: [], r1: ['c2', 'c1'] },
        agree: 'na',
        text: ' hi ',
        longtext: '   ',
        dropdown: 'a',
        number: 4,
        boolean: false,
        nps: 0,
        rating: 5,
        date: '2024-02-29',
        slider: 5,
        ranking: ['b', 'a'],
        req: 'ok',
        email: '',
      },
      hidden: { src: 'web', skin: 'dark' },
      meta: {
        outcome: 'screen-out',
        prefilled: {
          multi: ['b', 'a'],
          'multi.other': '  hi  ',
          text: '',
        },
        startToken: 'tok',
        client: { screen: 12 },
      },
    };
    const result = validateSubmission(def, submission);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.clean).toSorted()).toEqual([
      'answers',
      'definitionHash',
      'hidden',
      'meta',
      'schemaVersion',
      'surveyId',
    ]);
    expect(result.clean).toEqual({
      schemaVersion: 1,
      surveyId: 'sub',
      definitionHash: 'sha256:abc',
      answers: {
        single: 'a',
        multi: ['a', 'b', 'other'],
        'multi.other': 'hi',
        grid: { r1: 'c1', r2: 'c2' },
        mgrid: { r1: ['c1', 'c2'] },
        agree: 'na',
        text: ' hi ',
        dropdown: 'a',
        number: 4,
        boolean: false,
        nps: 0,
        rating: 5,
        date: '2024-02-29',
        slider: 5,
        ranking: ['b', 'a'],
        req: 'ok',
      },
      hidden: { src: 'web', skin: 'dark' },
      meta: {
        outcome: 'screen-out',
        prefilled: {
          multi: ['a', 'b'],
          'multi.other': 'hi',
          text: '',
        },
        startToken: 'tok',
        client: { screen: 12 },
      },
    });
  });

  test('defaults prefilled and client to empty objects and omits startToken when absent', () => {
    const def = baseDefinition();
    const result = validation(def, validSubmission());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clean.meta).toEqual({ outcome: 'complete', prefilled: {}, client: {} });
    expect(Object.hasOwn(result.clean.meta, 'startToken')).toBe(false);
    expect(JSON.parse(JSON.stringify(result.clean))).toEqual(result.clean);
  });

  test('accepts null-prototype submission maps and ignores symbol keys', () => {
    const def = baseDefinition();
    const submission = Object.create(null) as Record<string, unknown>;
    submission.schemaVersion = 1;
    submission.surveyId = 'sub';
    submission.definitionHash = 'sha256:abc';
    const answers = Object.create(null) as Record<string, unknown>;
    answers.single = 'a';
    answers.agree = 3;
    answers.req = 'ok';
    submission.answers = answers;
    const hidden = Object.create(null) as Record<string, unknown>;
    hidden.src = 'email';
    submission.hidden = hidden;
    const meta = Object.create(null) as Record<string, unknown>;
    meta.outcome = 'complete';
    const prefilled = Object.create(null) as Record<string, unknown>;
    prefilled.single = 'a';
    meta.prefilled = prefilled;
    const client = Object.create(null) as Record<string, unknown>;
    client.t = 1;
    meta.client = client;
    submission.meta = meta;
    const result = validation(def, submission);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.clean.hidden).toEqual({ src: 'email' });
    expect(result.clean.meta.client).toEqual({ t: 1 });
    expect(result.clean.meta.prefilled).toEqual({ single: 'a' });
  });
});

describe('validateSubmission shape and meta rules', () => {
  test('top-level shape, schema version, survey id and definition hash', () => {
    const def = baseDefinition();
    for (const root of [null, undefined, 1, 'x', [], new Date(), new Map(), /x/]) {
      const result = validation(def, root);
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(pairs(result.issues)).toContainEqual(['submission/invalid-shape', '']);
    }
    const unknown = validation(def, { ...validSubmission(), extra: 1 });
    expect(unknown.ok).toBe(false);
    if (unknown.ok) return;
    expect(pairs(unknown.issues)).toEqual([['submission/invalid-shape', '']]);

    const missing = validation(def, { schemaVersion: 1 });
    expect(missing.ok).toBe(false);
    if (missing.ok) return;
    expect(pairs(missing.issues)).toContainEqual(['submission/invalid-shape', '/surveyId']);
    expect(pairs(missing.issues)).toContainEqual(['submission/invalid-shape', '/definitionHash']);
    expect(pairs(missing.issues)).toContainEqual(['submission/invalid-shape', '/answers']);
    expect(pairs(missing.issues)).toContainEqual(['submission/invalid-shape', '/hidden']);
    expect(pairs(missing.issues)).toContainEqual(['submission/invalid-shape', '/meta']);

    const version = validation(def, { ...validSubmission(), schemaVersion: 2 });
    expect(version.ok).toBe(false);
    if (!version.ok) expect(pairs(version.issues)).toEqual([['submission/schema-version', '/schemaVersion']]);

    const survey = validation(def, { ...validSubmission(), surveyId: 'other' });
    expect(survey.ok).toBe(false);
    if (!survey.ok) expect(pairs(survey.issues)).toEqual([['submission/survey-mismatch', '/surveyId']]);

    const hash = validation(def, { ...validSubmission(), definitionHash: 42 });
    expect(hash.ok).toBe(false);
    if (!hash.ok) expect(pairs(hash.issues)).toEqual([['submission/invalid-shape', '/definitionHash']]);
  });

  test('answers, hidden and meta must be plain objects', () => {
    const def = baseDefinition();
    for (const [field, path] of [
      ['answers', '/answers'],
      ['hidden', '/hidden'],
      ['meta', '/meta'],
    ] as const) {
      for (const bad of [[], null, 'x', 5, new Date(), new Map(), Object.create({ inherited: true })]) {
        const result = validation(def, { ...validSubmission(), [field]: bad });
        expect(result.ok).toBe(false);
        if (result.ok) continue;
        expect(pairs(result.issues)).toContainEqual(['submission/invalid-shape', path]);
      }
    }
  });

  test('meta outcome, unknown fields, startToken and prefilled shape', () => {
    const def = baseDefinition();
    const badOutcome = validation(def, { ...validSubmission(), meta: { outcome: 'done' } });
    expect(badOutcome.ok).toBe(false);
    if (!badOutcome.ok) expect(pairs(badOutcome.issues)).toEqual([['submission/invalid-metadata', '/meta/outcome']]);

    const missingOutcome = validation(def, { ...validSubmission(), meta: {} });
    expect(missingOutcome.ok).toBe(false);
    if (!missingOutcome.ok) {
      expect(pairs(missingOutcome.issues)).toEqual([['submission/invalid-metadata', '/meta/outcome']]);
    }

    const unknownMeta = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', extra: true },
    });
    expect(unknownMeta.ok).toBe(false);
    if (!unknownMeta.ok) expect(pairs(unknownMeta.issues)).toEqual([['submission/invalid-shape', '/meta/extra']]);

    const badToken = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', startToken: 5 },
    });
    expect(badToken.ok).toBe(false);
    if (!badToken.ok) expect(pairs(badToken.issues)).toEqual([['submission/invalid-metadata', '/meta/startToken']]);

    const badPrefilled = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', prefilled: [] },
    });
    expect(badPrefilled.ok).toBe(false);
    if (!badPrefilled.ok)
      expect(pairs(badPrefilled.issues)).toEqual([['submission/invalid-metadata', '/meta/prefilled']]);

    const unknownPrefilled = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', prefilled: { ghost: 'a' } },
    });
    expect(unknownPrefilled.ok).toBe(false);
    if (!unknownPrefilled.ok) {
      expect(pairs(unknownPrefilled.issues)).toEqual([['submission/invalid-metadata', '/meta/prefilled/ghost']]);
    }

    const infoPrefilled = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', prefilled: { info: 'x' } },
    });
    expect(infoPrefilled.ok).toBe(false);
    if (!infoPrefilled.ok) {
      expect(pairs(infoPrefilled.issues)).toEqual([['submission/invalid-metadata', '/meta/prefilled/info']]);
    }

    const badValuePrefilled = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', prefilled: { single: 'z' } },
    });
    expect(badValuePrefilled.ok).toBe(false);
    if (!badValuePrefilled.ok) {
      expect(pairs(badValuePrefilled.issues)).toEqual([['submission/invalid-metadata', '/meta/prefilled/single']]);
    }

    const badOtherPrefilled = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', prefilled: { 'single.other': '   ' } },
    });
    expect(badOtherPrefilled.ok).toBe(false);
    if (!badOtherPrefilled.ok) {
      expect(pairs(badOtherPrefilled.issues)).toEqual([
        ['submission/invalid-metadata', '/meta/prefilled/single.other'],
      ]);
    }

    const hiddenPrefilled = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', prefilled: { hidden_q: 'a', 'multi.other': 'x' } },
    });
    expect(hiddenPrefilled.ok).toBe(true);
  });

  test('meta.client shape, size cap, byte counting and override', () => {
    const def = baseDefinition();
    for (const bad of [[], null, 'x', 5, new Date(), new Map()]) {
      const result = validation(def, { ...validSubmission(), meta: { outcome: 'complete', client: bad } });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(pairs(result.issues)).toEqual([['submission/wrong-shape', '/meta/client']]);
    }
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const cyclicResult = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', client: cyclic },
    });
    expect(cyclicResult.ok).toBe(false);
    if (!cyclicResult.ok) expect(pairs(cyclicResult.issues)).toEqual([['submission/wrong-shape', '/meta/client']]);

    const big = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', client: { x: 'a'.repeat(4089) } },
    });
    expect(big.ok).toBe(false);
    if (!big.ok) expect(pairs(big.issues)).toEqual([['submission/client-too-large', '/meta/client']]);

    const exact = `{"x":"${'a'.repeat(4088)}"}`;
    expect(new TextEncoder().encode(exact).length).toBe(4096);
    const okExact = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', client: { x: 'a'.repeat(4088) } },
    });
    expect(okExact.ok).toBe(true);

    const multibyte = validation(def, {
      ...validSubmission(),
      meta: { outcome: 'complete', client: { x: '😀'.repeat(1023) } },
    });
    expect(multibyte.ok).toBe(false);
    if (!multibyte.ok) expect(pairs(multibyte.issues)).toEqual([['submission/client-too-large', '/meta/client']]);

    const overridden = validation(
      def,
      { ...validSubmission(), meta: { outcome: 'complete', client: { x: '12345' } } },
      { maxClientBytes: 5 },
    );
    expect(overridden.ok).toBe(false);
    if (!overridden.ok) expect(pairs(overridden.issues)).toEqual([['submission/client-too-large', '/meta/client']]);
  });

  test('hidden fields validation and clean filtering', () => {
    const def = baseDefinition();
    const unknown = validation(def, { ...validSubmission(), hidden: { nope: 'x' } });
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) expect(pairs(unknown.issues)).toEqual([['submission/unknown-hidden', '/hidden/nope']]);

    for (const bad of ['', 5, null, ['web'], new Date()]) {
      const result = validation(def, { ...validSubmission(), hidden: { src: bad } });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(pairs(result.issues)).toContainEqual(['submission/wrong-shape', '/hidden/src']);
      }
    }

    const unknownValue = validation(def, { ...validSubmission(), hidden: { src: 'other' } });
    expect(unknownValue.ok).toBe(false);
    if (!unknownValue.ok) {
      expect(pairs(unknownValue.issues)).toEqual([['submission/unknown-hidden-value', '/hidden/src']]);
    }

    const open = validation(def, { ...validSubmission(), hidden: { skin: 'anything' } });
    expect(open.ok).toBe(true);
    if (open.ok) expect(open.clean.hidden).toEqual({ skin: 'anything' });
  });
});

describe('validateSubmission answer and path rules', () => {
  test('hidden answers are detected on the recomputed path', () => {
    const def = baseDefinition();
    const result = validation(def, {
      ...validSubmission(),
      answers: { single: 'a', agree: 3, req: 'ok', hidden_q: 'a' },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(pairs(result.issues)).toEqual([['submission/hidden-answer', '/answers/hidden_q']]);

    const otherHidden = validation(def, {
      ...validSubmission(),
      answers: { single: 'b', agree: 3, req: 'ok', 'hidden_q.other': 'x' },
    });
    expect(otherHidden.ok).toBe(false);
  });

  test('unknown ids include info ids, bad other keys and escaped pointers', () => {
    const def = baseDefinition();
    const result = validation(def, {
      ...validSubmission(),
      answers: {
        single: 'a',
        agree: 3,
        req: 'ok',
        info: 'x',
        ghost: 'a',
        'a/b~c': 'x',
        'single.bad': 'x',
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(pairs(result.issues)).toContainEqual(['submission/unknown-id', '/answers/info']);
    expect(pairs(result.issues)).toContainEqual(['submission/unknown-id', '/answers/ghost']);
    expect(pairs(result.issues)).toContainEqual(['submission/unknown-id', '/answers/a~1b~0c']);
    expect(pairs(result.issues)).toContainEqual(['submission/unknown-id', '/answers/single.bad']);
  });

  test('answer shape, option, range, step, date, ranking and other rules', () => {
    const def = baseDefinition();
    const cases: [Record<string, unknown>, string, string][] = [
      [{ single: 42 }, 'submission/wrong-shape', '/answers/single'],
      [{ single: 'z' }, 'submission/option-not-in-list', '/answers/single'],
      [{ single: 'other' }, 'submission/missing-other', '/answers/single.other'],
      [{ single: 'a', 'single.other': 'x' }, 'submission/other-not-selected', '/answers/single.other'],
      [{ single: 'other', 'single.other': '   ' }, 'submission/missing-other', '/answers/single.other'],
      [{ single: 'other', 'single.other': '😀'.repeat(5001) }, 'submission/too-long', '/answers/single.other'],
      [{ multi: ['none', 'a'] }, 'submission/exclusive-conflict', '/answers/multi'],
      [{ multi: ['a', 'a'] }, 'submission/option-not-in-list', '/answers/multi/1'],
      [{ multi: ['a', 2] }, 'submission/wrong-shape', '/answers/multi/1'],
      [{ grid: { r9: 'c1' } }, 'submission/unknown-row-key', '/answers/grid/r9'],
      [{ grid: { r1: 'c9' } }, 'submission/option-not-in-list', '/answers/grid/r1'],
      [{ grid: { r1: 5 } }, 'submission/wrong-shape', '/answers/grid/r1'],
      [{ mgrid: { r1: ['c1', 'c1'] } }, 'submission/option-not-in-list', '/answers/mgrid/r1/1'],
      [{ text: 'a' }, 'submission/too-short', '/answers/text'],
      [{ text: 'abcdef' }, 'submission/too-long', '/answers/text'],
      [{ email: 'nope' }, 'submission/invalid-format', '/answers/email'],
      [{ agree: 6 }, 'submission/out-of-range', '/answers/agree'],
      [{ agree: 3.5 }, 'submission/out-of-range', '/answers/agree'],
      [{ number: 3 }, 'submission/step-mismatch', '/answers/number'],
      [{ number: 12 }, 'submission/out-of-range', '/answers/number'],
      [{ slider: 2.5 }, 'submission/step-mismatch', '/answers/slider'],
      [{ nps: 11 }, 'submission/out-of-range', '/answers/nps'],
      [{ rating: 0 }, 'submission/out-of-range', '/answers/rating'],
      [{ date: '2023-02-30' }, 'submission/invalid-date', '/answers/date'],
      [{ ranking: ['a'] }, 'submission/invalid-ranking', '/answers/ranking'],
      [{ ranking: ['a', 'a'] }, 'submission/invalid-ranking', '/answers/ranking'],
      [{ boolean: 'true' }, 'submission/wrong-shape', '/answers/boolean'],
      [{ dropdown: 'z' }, 'submission/option-not-in-list', '/answers/dropdown'],
    ];
    for (const [override, code, path] of cases) {
      const result = validation(def, {
        ...validSubmission(),
        answers: { single: 'a', agree: 3, req: 'ok', ...override },
      });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(pairs(result.issues)).toContainEqual([code, path]);
    }
  });

  test('required questions report empty and missing values', () => {
    const def = baseDefinition();
    for (const answers of [
      { single: 'a', agree: 3 },
      { single: 'a', agree: 3, req: '   ' },
      { single: '', agree: 3, req: 'ok' },
      { single: 'other', agree: 3, req: 'ok' },
      {},
    ]) {
      const result = validation(def, { ...validSubmission(), answers });
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.issues.some((issue) => issue.code === 'submission/missing-required')).toBe(true);
    }
    const requiredGridDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'grid-req',
      title: 'Grid req',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'g',
              type: 'grid',
              title: 'G',
              mode: 'single',
              required: true,
              rows: [
                { value: 'r1', label: 'R1' },
                { value: 'r2', label: 'R2' },
              ],
              columns: [{ value: 'c1', label: 'C1' }],
            },
          ],
        },
      ],
    };
    const gridMissing = validation(requiredGridDef, {
      ...validSubmission(),
      surveyId: 'grid-req',
      answers: { g: { r1: 'c1' } },
    });
    expect(gridMissing.ok).toBe(false);
    if (!gridMissing.ok)
      expect(pairs(gridMissing.issues)).toContainEqual(['submission/missing-required', '/answers/g']);
  });
});

const custom = defineQuestionType({
  type: 'custom',
  validate: (value) => (value === 'ok' ? null : ['bad one', 'bad two']),
});

function customDef(): SurveyDefinition {
  const question = {
    id: 'c',
    type: 'custom',
    title: 'Custom',
    required: true,
  } as unknown as Question;
  return {
    schemaVersion: 1,
    id: 'custom-def',
    title: 'Custom',
    sections: [{ id: 's', questions: [question] }],
  };
}

function customSubmission(value: unknown): Record<string, unknown> {
  return {
    schemaVersion: 1,
    surveyId: 'custom-def',
    definitionHash: 'sha256:abc',
    answers: { c: value },
    hidden: {},
    meta: { outcome: 'complete' },
  };
}

describe('validateSubmission custom types', () => {
  test('custom validate returns one invalid-value issue per message', () => {
    const def = customDef();
    const ok = validation(def, customSubmission('ok'), { types: [custom] });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.clean.answers).toEqual({ c: 'ok' });

    const bad = validation(def, customSubmission('bad'), { types: [custom] });
    expect(bad.ok).toBe(false);
    if (bad.ok) return;
    expect(pairs(bad.issues)).toEqual([
      ['submission/invalid-value', '/answers/c'],
      ['submission/invalid-value', '/answers/c'],
      ['submission/missing-required', '/answers/c'],
    ]);
    expect(bad.issues[0]?.message).toBe('bad one');
    expect(bad.issues[1]?.message).toBe('bad two');
  });

  test('missing registry entry fails closed and duplicates throw TypeError', () => {
    const def = customDef();
    const missing = validation(def, customSubmission('ok'));
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(pairs(missing.issues)).toContainEqual(['submission/invalid-value', '/answers/c']);

    expect(() => validateSubmission(def, customSubmission('ok'), { types: [custom, custom] })).toThrow(TypeError);
    const shadow = defineQuestionType({ type: 'single', validate: () => null });
    expect(() => validateSubmission(def, customSubmission('ok'), { types: [shadow] })).toThrow(TypeError);
  });

  test('prefilled custom values are validated', () => {
    const def = customDef();
    const bad = validation(
      def,
      {
        ...customSubmission('ok'),
        meta: { outcome: 'complete', prefilled: { c: 'bad' } },
      },
      { types: [custom] },
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(pairs(bad.issues)).toContainEqual(['submission/invalid-metadata', '/meta/prefilled/c']);
  });
});

describe('validateSubmission hostile input', () => {
  test('never throws on hostile roots, maps, values and prototype names', () => {
    const def = baseDefinition();
    const protoAnswers = { single: 'a', agree: 3, req: 'ok' };
    Object.defineProperty(protoAnswers, '__proto__', { value: 'x', enumerable: true });
    Object.defineProperty(protoAnswers, 'constructor', { value: 'x', enumerable: true });
    const protoHidden = {};
    Object.defineProperty(protoHidden, '__proto__', { value: 'x', enumerable: true });
    const protoMeta = { outcome: 'complete' };
    Object.defineProperty(protoMeta, '__proto__', { value: 1, enumerable: true });
    const protoGrid = { r1: 'c1' };
    Object.defineProperty(protoGrid, '__proto__', { value: 'c1', enumerable: true });

    const hostileSubmissions: unknown[] = [
      { ...validSubmission(), answers: protoAnswers },
      { ...validSubmission(), hidden: protoHidden },
      { ...validSubmission(), meta: protoMeta },
      { ...validSubmission(), answers: { single: 'a', agree: 3, req: 'ok', grid: protoGrid } },
      {
        ...validSubmission(),
        answers: { single: 'a', agree: 3, req: 'ok', multi: Array.from({ length: 5000 }, () => 'a') },
      },
      { ...validSubmission(), meta: { outcome: 'complete', client: { x: 'a'.repeat(100000) } } },
      {
        ...validSubmission(),
        answers: { single: 'a', agree: 3, req: 'ok', ranking: Array.from({ length: 10000 }, () => 'a') },
      },
      {
        ...validSubmission(),
        meta: {
          outcome: 'complete',
          prefilled: {
            single: {
              toString: () => {
                throw new Error('boom');
              },
            },
          },
        },
      },
      {
        ...validSubmission(),
        answers: { single: new Date(), multi: new Map(), grid: /x/, ranking: new Set(['a']) },
      },
    ];

    const throwingGetter = {};
    Object.defineProperty(throwingGetter, 'single', {
      enumerable: true,
      get() {
        throw new Error('getter');
      },
    });
    hostileSubmissions.push({ ...validSubmission(), answers: throwingGetter });

    const throwingClient = {};
    Object.defineProperty(throwingClient, 'x', {
      enumerable: true,
      get() {
        throw new Error('client getter');
      },
    });
    hostileSubmissions.push({ ...validSubmission(), meta: { outcome: 'complete', client: throwingClient } });

    for (const submission of hostileSubmissions) {
      let result: ReturnType<typeof validateSubmission> | undefined;
      expect(() => {
        result = validation(def, submission);
      }).not.toThrow();
      expect(result?.ok).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).__proto__).toBe(Object.prototype);
  });

  test('large valid option sets do not blow up validation', () => {
    const options = Array.from({ length: 5000 }, (_, index) => ({
      value: `o${index}`,
      label: `O${index}`,
    }));
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'wide',
      title: 'Wide',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'm',
              type: 'multi',
              title: 'M',
              options,
            },
          ],
        },
      ],
    };
    const values = Array.from({ length: 5000 }, (_, index) => `o${index}`).toReversed();
    const result = validation(def, {
      schemaVersion: 1,
      surveyId: 'wide',
      definitionHash: 'sha256:abc',
      answers: { m: values },
      hidden: {},
      meta: { outcome: 'complete' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect((result.clean.answers.m as string[]).slice(0, 2)).toEqual(['o0', 'o1']);
  });
});

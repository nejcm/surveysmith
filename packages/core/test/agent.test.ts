import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Answers, Issue } from '../src/types';
import { createSurvey } from '../src/index';
import { PREFILL_WARNING_LENGTH, buildPrefillUrl, parsePrefill } from '../src/agent';

const rootDir = join(import.meta.dir, '../../..');
const sampleDef = Bun.YAML.parse(
  readFileSync(join(rootDir, 'examples/sample-survey/survey.yaml'), 'utf8'),
) as SurveyDefinition;

function sampleAnswer(question: Question): unknown {
  switch (question.type) {
    case 'single':
    case 'dropdown':
      return question.options[0]?.value ?? '';
    case 'multi':
      return [question.options[0]?.value ?? ''];
    case 'grid': {
      const result: Record<string, unknown> = {};
      for (const row of question.rows) {
        const column = question.columns[0]?.value ?? '';
        result[row.value] = question.mode === 'single' ? column : [column];
      }
      return result;
    }
    case 'agree':
      return 1;
    case 'text':
    case 'longtext': {
      const minLength = Math.max(1, question.minLength ?? 1);
      const maxLength = Math.min(question.maxLength ?? 5000, 5000);
      if (question.type === 'text' && question.format === 'email') {
        const local = 'a'.repeat(Math.max(1, minLength - 5));
        const email = `${local}@b.co`;
        return email.length <= maxLength ? email : 'a@b.co';
      }
      return 'a'.repeat(Math.min(minLength, maxLength));
    }
    case 'number': {
      const min = question.min ?? 0;
      const max = question.max ?? min;
      if (question.step !== undefined && question.step > 0) {
        return min <= max ? min : max;
      }
      return min;
    }
    case 'boolean':
      return true;
    case 'nps':
      return 5;
    case 'rating':
      return 1;
    case 'date':
      return '2026-01-01';
    case 'slider':
      return question.min;
    case 'ranking':
      return question.options.map((option) => option.value);
    case 'info':
      return undefined;
  }
}

function completedAnswers(def: SurveyDefinition): Answers {
  const questions = new Map<string, Question>();
  for (const section of def.sections) {
    for (const question of section.questions) questions.set(question.id, question);
  }
  const survey = createSurvey(def, { seed: 'prefill-roundtrip' });
  let guard = 0;
  while (survey.getState().status === 'in-progress') {
    guard += 1;
    if (guard > 500) throw new Error(`prefill round trip: too many pages for ${def.id}`);
    for (let inner = 0; inner < 200; inner += 1) {
      const state = survey.getState();
      let changed = false;
      for (const id of state.page.questions) {
        const question = questions.get(id);
        if (!question || question.type === 'info') continue;
        if (Object.hasOwn(state.answers, id)) continue;
        survey.setAnswer(id, sampleAnswer(question));
        changed = true;
      }
      if (!changed) break;
    }
    const before = survey.getState().page;
    survey.next();
    const after = survey.getState();
    if (
      after.status === 'in-progress' &&
      after.page.sections.join(',') === before.sections.join(',') &&
      after.page.questions.join(',') === before.questions.join(',')
    ) {
      throw new Error(`prefill round trip: survey did not advance for ${def.id}`);
    }
  }
  return survey.toSubmission(`sha256:${'0'.repeat(64)}`).answers;
}

function encode(value: unknown): string {
  return `#prefill=${encodeURIComponent(JSON.stringify(value))}`;
}

function summary(issues: Issue[]): Array<[string, string]> {
  return issues.map((issue) => [issue.code, issue.path]);
}

function smallDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'prefill-small',
    title: 'Small',
    hidden: [{ id: 'src', values: ['web', 'email'] }],
    pagination: 'section',
    sections: [
      {
        id: 'one',
        questions: [
          {
            id: 'pick',
            type: 'single',
            title: 'Pick',
            other: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          {
            id: 'many',
            type: 'multi',
            title: 'Many',
            other: true,
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
              { value: 'none', label: 'None', exclusive: true },
            ],
          },
          {
            id: 'matrix',
            type: 'grid',
            title: 'Matrix',
            mode: 'multi',
            rows: [
              { value: 'r1', label: 'R1' },
              { value: 'r2', label: 'R2' },
            ],
            columns: [
              { value: 'c1', label: 'C1' },
              { value: 'c2', label: 'C2' },
              { value: 'c3', label: 'C3' },
            ],
          },
          { id: 'scale', type: 'agree', title: 'Scale', naOption: { label: 'No opinion' } },
          { id: 'short', type: 'text', title: 'Short', format: 'email', minLength: 3, maxLength: 20 },
          { id: 'long', type: 'longtext', title: 'Long' },
          { id: 'intro', type: 'info', title: 'Intro' },
        ],
      },
      {
        id: 'two',
        visibleIf: { q: 'pick', eq: 'b' },
        questions: [
          { id: 'follow', type: 'text', title: 'Follow' },
          {
            id: 'custom_q',
            type: 'custom',
            title: 'Custom',
          } as unknown as Question,
        ],
      },
    ],
  };
}

describe('buildPrefillUrl', () => {
  test('replaces any existing fragment with canonical percent-encoded JSON', () => {
    const link = buildPrefillUrl(
      sampleDef,
      { transport: 'car', visits: 'monthly', skip: undefined, flow: ['b', 'a'] },
      'https://example.test/survey?src=hn#old',
    );
    const expectedPayload = encodeURIComponent('{"flow":["b","a"],"transport":"car","visits":"monthly"}');
    expect(link).toBe(`https://example.test/survey?src=hn#prefill=${expectedPayload}`);
    expect(link).not.toContain('hidden');
    expect(
      buildPrefillUrl(
        sampleDef,
        { visits: 'monthly', transport: 'car', flow: ['b', 'a'] },
        'https://example.test/survey?src=hn',
      ),
    ).toBe(link);
  });

  test('warns above 2000 characters without truncating and stays quiet below', () => {
    expect(PREFILL_WARNING_LENGTH).toBe(2000);
    const warnings: string[] = [];
    const small = buildPrefillUrl(sampleDef, { transport: 'car' }, 'https://example.test/survey', {
      onWarning: (message) => warnings.push(message),
    });
    expect(small.length).toBeLessThanOrEqual(2000);
    expect(warnings).toEqual([]);

    const big = buildPrefillUrl(sampleDef, { shopping_note: 'a'.repeat(3000) }, 'https://example.test/survey', {
      onWarning: (message) => warnings.push(message),
    });
    expect(big.length).toBeGreaterThan(2000);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(String(big.length));
  });

  test('keeps unicode, quotes and fragment markers intact through encoding', () => {
    const answers = { shopping_note: 'žlutý kůň #1 & "quoted"' };
    const link = buildPrefillUrl(sampleDef, answers, 'https://example.test/survey');
    expect(parsePrefill(sampleDef, link.slice(link.indexOf('#'))).answers).toEqual(answers);
  });
});

describe('parsePrefill fragment handling', () => {
  test('ignores empty or unrelated fragments', () => {
    for (const fragment of ['', '#', '#other=1', 'prefill', 'prefillx=abc']) {
      expect(parsePrefill(sampleDef, fragment)).toEqual({ answers: {}, rejected: [], rejectedCount: 0 });
    }
    expect(parsePrefill(sampleDef, undefined as unknown as string)).toEqual({
      answers: {},
      rejected: [],
      rejectedCount: 0,
    });
  });

  test('accepts prefill= with or without the leading hash', () => {
    const payload = encodeURIComponent(JSON.stringify({ transport: 'car', visits: 'monthly' }));
    const expected = { answers: { transport: 'car', visits: 'monthly' }, rejected: [], rejectedCount: 0 };
    expect(parsePrefill(sampleDef, `#prefill=${payload}`)).toEqual(expected);
    expect(parsePrefill(sampleDef, `prefill=${payload}`)).toEqual(expected);
  });

  test('malformed payloads return one prefill-invalid issue at /prefill', () => {
    for (const fragment of [
      '#prefill=',
      '#prefill=not-json',
      '#prefill=%E0%A4%A',
      '#prefill=null',
      '#prefill=[]',
      '#prefill=%22text%22',
      '#prefill=1',
    ]) {
      const result = parsePrefill(sampleDef, fragment);
      expect(result.answers).toEqual({});
      expect(result.rejected).toHaveLength(1);
      expect(result.rejectedCount).toBe(1);
      expect(result.rejected[0]).toEqual({
        code: 'submission/prefill-invalid',
        severity: 'error',
        path: '/prefill',
        message: 'prefill-invalid',
        hint: 'Rebuild the link with buildPrefillUrl',
      });
    }
  });
});

describe('parsePrefill answer validation and normalization', () => {
  test('round trips valid full-path answers and normalizes order and Other text', () => {
    const input = {
      transport: 'other',
      'transport.other': '  Bus  ',
      visits: 'monthly',
      email: 'shopper@example.com',
      stalls: ['other', 'bakery'],
      'stalls.other': '  Honey  ',
      ratings: { prices: 'bad', variety: 'good', freshness: 'ok' },
      hours_fit: 3,
      shopping_note: 'More shade',
      incentive: 'discounts',
      followup: 'Open until noon',
      final_note: 'None',
      note: 'https://example.com/jam',
    };
    const result = parsePrefill(sampleDef, encode(input));
    const expected: Answers = {
      transport: 'other',
      'transport.other': 'Bus',
      visits: 'monthly',
      email: 'shopper@example.com',
      stalls: ['bakery', 'other'],
      'stalls.other': 'Honey',
      ratings: { variety: 'good', freshness: 'ok', prices: 'bad' },
      hours_fit: 3,
      shopping_note: 'More shade',
      incentive: 'discounts',
      followup: 'Open until noon',
      final_note: 'None',
      note: 'https://example.com/jam',
    };
    expect(result).toEqual({ answers: expected, rejected: [], rejectedCount: 0 });
    const link = buildPrefillUrl(sampleDef, input, 'https://example.test/survey');
    expect(parsePrefill(sampleDef, link.slice(link.indexOf('#')))).toEqual({
      answers: expected,
      rejected: [],
      rejectedCount: 0,
    });
  });

  test('keeps valid answers and reports each rejected key with nested pointers', () => {
    const result = parsePrefill(
      sampleDef,
      encode({
        transport: 'train',
        visits: 'monthly',
        email: 'bad@',
        stalls: ['produce', 'nope'],
        ghost: 'x',
        'hidden.src': 'hn',
      }),
    );
    expect(result.answers).toEqual({ visits: 'monthly' });
    expect(result.rejectedCount).toBe(5);
    expect(summary(result.rejected)).toEqual([
      ['submission/option-not-in-list', '/prefill/transport'],
      ['submission/invalid-format', '/prefill/email'],
      ['submission/option-not-in-list', '/prefill/stalls/1'],
      ['submission/unknown-id', '/prefill/ghost'],
      ['submission/unknown-id', '/prefill/hidden.src'],
    ]);
  });

  test('processes keys in definition answer-key order regardless of payload order', () => {
    const raw = '{"stalls":["produce"],"visits":"never","transport":"car"}';
    const result = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(raw)}`);
    expect(result.answers).toEqual({ transport: 'car', visits: 'never' });
    expect(result.rejectedCount).toBe(1);
    expect(summary(result.rejected)).toEqual([['submission/hidden-answer', '/prefill/stalls']]);
  });

  test('rejects hidden answers for skipped sections and hidden questions', () => {
    const result = parsePrefill(
      sampleDef,
      encode({
        transport: 'car',
        visits: 'never',
        'stalls.other': 'x',
        followup: 'x',
      }),
    );
    expect(result.answers).toEqual({ transport: 'car', visits: 'never' });
    expect(summary(result.rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/stalls.other'],
      ['submission/hidden-answer', '/prefill/followup'],
    ]);
  });

  test('Other completeness and orphan Other text', () => {
    const missing = parsePrefill(sampleDef, encode({ transport: 'other' }));
    expect(missing.answers).toEqual({});
    expect(summary(missing.rejected)).toEqual([['submission/missing-other', '/prefill/transport.other']]);

    const blank = parsePrefill(sampleDef, encode({ transport: 'other', 'transport.other': '   ' }));
    expect(blank.answers).toEqual({});
    expect(summary(blank.rejected)).toEqual([['submission/missing-other', '/prefill/transport.other']]);

    const wrongShape = parsePrefill(sampleDef, encode({ transport: 'other', 'transport.other': 42 }));
    expect(wrongShape.answers).toEqual({});
    expect(summary(wrongShape.rejected)).toEqual([['submission/wrong-shape', '/prefill/transport.other']]);

    const tooLong = parsePrefill(sampleDef, encode({ transport: 'other', 'transport.other': 'a'.repeat(5001) }));
    expect(tooLong.answers).toEqual({});
    expect(summary(tooLong.rejected)).toEqual([['submission/too-long', '/prefill/transport.other']]);

    const orphan = parsePrefill(sampleDef, encode({ transport: 'car', 'transport.other': 'x' }));
    expect(orphan.answers).toEqual({ transport: 'car' });
    expect(summary(orphan.rejected)).toEqual([['submission/other-not-selected', '/prefill/transport.other']]);

    const emptyOrphan = parsePrefill(sampleDef, encode({ transport: 'car', 'transport.other': '   ' }));
    expect(emptyOrphan).toEqual({ answers: { transport: 'car' }, rejected: [], rejectedCount: 0 });

    const reversed = parsePrefill(
      sampleDef,
      `#prefill=${encodeURIComponent('{"transport.other":" Bus ","transport":"other"}')}`,
    );
    expect(reversed).toEqual({
      answers: { transport: 'other', 'transport.other': 'Bus' },
      rejected: [],
      rejectedCount: 0,
    });
  });

  test('multi rules, exclusivity and Other text', () => {
    const accepted = parsePrefill(sampleDef, encode({ stalls: ['other', 'produce'], 'stalls.other': ' Custom ' }));
    expect(accepted.answers).toEqual({
      stalls: ['produce', 'other'],
      'stalls.other': 'Custom',
    });
    expect(accepted.rejected).toEqual([]);
    expect(accepted.rejectedCount).toBe(0);

    const missingOther = parsePrefill(sampleDef, encode({ stalls: ['produce', 'other'] }));
    expect(missingOther.answers).toEqual({});
    expect(summary(missingOther.rejected)).toEqual([['submission/missing-other', '/prefill/stalls.other']]);

    const conflict = parsePrefill(sampleDef, encode({ stalls: ['none', 'produce'] }));
    expect(conflict.answers).toEqual({});
    expect(summary(conflict.rejected)).toEqual([['submission/exclusive-conflict', '/prefill/stalls']]);

    const duplicate = parsePrefill(sampleDef, encode({ stalls: ['produce', 'produce'] }));
    expect(duplicate.answers).toEqual({});
    expect(summary(duplicate.rejected)).toEqual([['submission/option-not-in-list', '/prefill/stalls/1']]);

    const wrongShape = parsePrefill(sampleDef, encode({ stalls: 'produce' }));
    expect(wrongShape.answers).toEqual({});
    expect(summary(wrongShape.rejected)).toEqual([['submission/wrong-shape', '/prefill/stalls']]);
  });

  test('grid, agree and text prefill rules', () => {
    const grid = parsePrefill(sampleDef, encode({ ratings: { prices: 'bad' } }));
    expect(grid).toEqual({
      answers: { ratings: { prices: 'bad' } },
      rejected: [],
      rejectedCount: 0,
    });
    const rowOrder = parsePrefill(smallDef(), encode({ matrix: { r2: ['c3', 'c1'], r1: ['c2'] } }));
    expect(rowOrder.answers).toEqual({ matrix: { r1: ['c2'], r2: ['c1', 'c3'] } });
    const badRow = parsePrefill(smallDef(), encode({ matrix: { bogus: 'c1' } }));
    expect(summary(badRow.rejected)).toEqual([['submission/unknown-row-key', '/prefill/matrix/bogus']]);
    const badColumn = parsePrefill(smallDef(), encode({ matrix: { r1: ['c1', 'zzz'] } }));
    expect(summary(badColumn.rejected)).toEqual([['submission/option-not-in-list', '/prefill/matrix/r1/1']]);
    const emptyGrid = parsePrefill(smallDef(), encode({ matrix: {} }));
    expect(emptyGrid).toEqual({ answers: {}, rejected: [], rejectedCount: 0 });

    const agree = parsePrefill(smallDef(), encode({ scale: 'na' }));
    expect(agree).toEqual({ answers: { scale: 'na' }, rejected: [], rejectedCount: 0 });
    for (const [value, code] of [
      [6, 'submission/out-of-range'],
      [3.5, 'submission/out-of-range'],
      ['yes', 'submission/wrong-shape'],
    ] as const) {
      const result = parsePrefill(smallDef(), encode({ scale: value }));
      expect(result.answers).toEqual({});
      expect(summary(result.rejected)).toEqual([[code, '/prefill/scale']]);
    }
    const noNa: SurveyDefinition = {
      ...smallDef(),
      sections: [
        {
          id: 'one',
          questions: [{ id: 'scale', type: 'agree', title: 'Scale' }],
        },
      ],
    };
    expect(summary(parsePrefill(noNa, encode({ scale: 'na' })).rejected)).toEqual([
      ['submission/option-not-in-list', '/prefill/scale'],
    ]);

    const text = parsePrefill(smallDef(), encode({ short: 'ab' }));
    expect(text.answers).toEqual({});
    expect(summary(text.rejected)).toEqual([
      ['submission/too-short', '/prefill/short'],
      ['submission/invalid-format', '/prefill/short'],
    ]);
    expect(summary(parsePrefill(smallDef(), encode({ short: 'not-an-email' })).rejected)).toEqual([
      ['submission/invalid-format', '/prefill/short'],
    ]);
    expect(summary(parsePrefill(smallDef(), encode({ short: 'a'.repeat(21) })).rejected)).toEqual([
      ['submission/too-long', '/prefill/short'],
    ]);
    expect(parsePrefill(smallDef(), encode({ short: '   ' }))).toEqual({
      answers: {},
      rejected: [],
      rejectedCount: 0,
    });
    expect(parsePrefill(smallDef(), encode({ short: '' }))).toEqual({
      answers: {},
      rejected: [],
      rejectedCount: 0,
    });
    expect(summary(parsePrefill(smallDef(), encode({ short: 42 })).rejected)).toEqual([
      ['submission/wrong-shape', '/prefill/short'],
    ]);
    expect(parsePrefill(smallDef(), encode({ long: 'Keep   spaces ' })).answers).toEqual({
      long: 'Keep   spaces ',
    });
  });

  test('rejects info, custom and undeclared answer keys as unknown-id', () => {
    const def = smallDef();
    const result = parsePrefill(def, encode({ intro: 'x', custom_q: 'x', 'hidden.src': 'web', nope: 1 }));
    expect(result.answers).toEqual({});
    expect(summary(result.rejected)).toEqual([
      ['submission/unknown-id', '/prefill/intro'],
      ['submission/unknown-id', '/prefill/custom_q'],
      ['submission/unknown-id', '/prefill/hidden.src'],
      ['submission/unknown-id', '/prefill/nope'],
    ]);
  });

  test('registered custom prefills use validators and participate in visibility', () => {
    const def = smallDef();
    def.sections[1]!.questions.push({
      id: 'detail',
      type: 'text',
      title: 'Detail',
      visibleIf: { q: 'custom_q', answered: true },
    });
    const types = [{ type: 'custom', validate: (value: unknown) => (value === 'ok' ? null : ['Bad code']) }];
    const parse = (custom_q: string) => parsePrefill(def, encode({ pick: 'b', custom_q, detail: 'shown' }), types);
    expect(parse('ok').answers).toEqual({ pick: 'b', custom_q: 'ok', detail: 'shown' });
    const bad = parse('bad');
    expect(summary(bad.rejected)).toEqual([['submission/invalid-value', '/prefill/custom_q']]);
    expect(bad.answers).toEqual({ pick: 'b', detail: 'shown' });
    expect(parse('').answers).toEqual({ pick: 'b', detail: 'shown' });
    expect(parsePrefill(def, encode({ custom_q: 'ok' }), types).answers).toEqual({ custom_q: 'ok' });
    expect(parsePrefill(def, encode({ pick: 'a', custom_q: 'ok' }), types).rejected[0]?.code).toBe(
      'submission/hidden-answer',
    );
  });

  test('hostile payloads do not throw or pollute prototypes', () => {
    const huge = '{"stalls":[' + Array.from({ length: 20000 }, () => '"x"').join(',') + ']}';
    const hugeResult = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(huge)}`);
    expect(hugeResult.answers).toEqual({});
    expect(hugeResult.rejected.length).toBeGreaterThan(0);
    expect(hugeResult.rejected.length).toBeLessThanOrEqual(100);
    expect(hugeResult.rejectedCount).toBe(1);
    expect(hugeResult.truncated).toBe(true);
    expect(hugeResult.rejected[0]?.code).toBe('submission/option-not-in-list');

    const proto = '{"__proto__":"polluted","constructor":"c","prototype":"p"}';
    const protoResult = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(proto)}`);
    expect(protoResult.answers).toEqual({});
    expect(protoResult.rejectedCount).toBe(3);
    expect(protoResult.rejected.map((issue) => issue.path)).toEqual([
      '/prefill/__proto__',
      '/prefill/constructor',
      '/prefill/prototype',
    ]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');

    const nulls = parsePrefill(
      sampleDef,
      encode({ transport: null, stalls: [null], ratings: null, hours_fit: null, email: null }),
    );
    expect(nulls.answers).toEqual({});
    expect(nulls.rejected.length).toBeGreaterThanOrEqual(4);
  });
  test('warns only above exactly 2000 characters', () => {
    const base = 'https://example.test/';
    const overhead = encodeURIComponent(JSON.stringify({ note: '' })).length;
    const baseLength = base.length + '#prefill='.length + overhead;
    const warnings: string[] = [];
    const exact = buildPrefillUrl(sampleDef, { note: 'a'.repeat(2000 - baseLength) }, base, {
      onWarning: (message) => warnings.push(message),
    });
    expect(exact.length).toBe(2000);
    expect(warnings).toEqual([]);
    const over = buildPrefillUrl(sampleDef, { note: 'a'.repeat(2001 - baseLength) }, base, {
      onWarning: (message) => warnings.push(message),
    });
    expect(over.length).toBe(2001);
    expect(warnings).toHaveLength(1);
  });

  test('round trips accepted answers for every valid fixture and the sample survey', () => {
    const names = readdirSync(join(rootDir, 'fixtures/valid'))
      .filter((name) => /\.(yaml|yml|json)$/.test(name) && !name.endsWith('.expect.json'))
      .toSorted();
    expect(names.length).toBeGreaterThan(5);
    const schemaOnly = ['boolean', 'date', 'dropdown', 'nps', 'number', 'ranking', 'rating', 'slider'].map((name) =>
      join(rootDir, 'fixtures/schema-only', `${name}.yaml`),
    );
    const paths = [
      ...names.map((name) => join(rootDir, 'fixtures/valid', name)),
      ...schemaOnly,
      join(rootDir, 'examples/sample-survey/survey.yaml'),
    ];
    for (const path of paths) {
      const contents = readFileSync(path, 'utf8');
      const def = (path.endsWith('.json') ? JSON.parse(contents) : Bun.YAML.parse(contents)) as SurveyDefinition;
      const answers = completedAnswers(def);
      expect(Object.keys(answers).length).toBeGreaterThan(0);
      const link = buildPrefillUrl(def, answers, 'https://example.test/survey');
      const parsed = parsePrefill(def, link.slice(link.indexOf('#')));
      expect(parsed.rejected).toEqual([]);
      expect(parsed.rejectedCount).toBe(0);
      expect(parsed.answers).toEqual(answers);
    }
  });

  test('rejects Other text when an invalid multi base selected other', () => {
    const result = parsePrefill(sampleDef, encode({ stalls: ['produce', 'bogus', 'other'], 'stalls.other': 'Custom' }));
    expect(result.answers).toEqual({});
    expect(summary(result.rejected)).toEqual([
      ['submission/option-not-in-list', '/prefill/stalls/1'],
      ['submission/other-not-selected', '/prefill/stalls.other'],
    ]);
    expect(result.rejectedCount).toBe(2);
  });

  test('caps rejected issues while counting all rejected keys', () => {
    const payload: Record<string, string> = {};
    for (let index = 0; index < 150; index += 1) payload[`ghost_${index}`] = 'x';
    const result = parsePrefill(sampleDef, encode(payload));
    expect(result.answers).toEqual({});
    expect(result.rejected).toHaveLength(100);
    expect(result.rejectedCount).toBe(150);
    expect(result.truncated).toBe(true);
  });

  test('deeply nested hostile JSON does not throw', () => {
    const raw = `{"stalls":${'['.repeat(50_000)}${']'.repeat(50_000)}}`;
    let result: ReturnType<typeof parsePrefill> | undefined;
    expect(() => {
      result = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(raw)}`);
    }).not.toThrow();
    expect(result?.answers).toEqual({});
    expect(result?.rejected.length).toBeGreaterThan(0);
    expect(result?.rejectedCount).toBe(1);
  });
});

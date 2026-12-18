import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Answers, Issue } from '../src/types';
import { PREFILL_WARNING_LENGTH, buildPrefillUrl, parsePrefill } from '../src/agent';

const rootDir = join(import.meta.dir, '../../..');
const sampleDef = Bun.YAML.parse(
  readFileSync(join(rootDir, 'examples/sample-survey/survey.yaml'), 'utf8'),
) as SurveyDefinition;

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
      { role: 'developer', usage: 'weekly', skip: undefined, flow: ['b', 'a'] },
      'https://example.test/survey?src=hn#old',
    );
    const expectedPayload = encodeURIComponent('{"flow":["b","a"],"role":"developer","usage":"weekly"}');
    expect(link).toBe(`https://example.test/survey?src=hn#prefill=${expectedPayload}`);
    expect(link).not.toContain('hidden');
    expect(
      buildPrefillUrl(
        sampleDef,
        { usage: 'weekly', role: 'developer', flow: ['b', 'a'] },
        'https://example.test/survey?src=hn',
      ),
    ).toBe(link);
  });

  test('warns above 2000 characters without truncating and stays quiet below', () => {
    expect(PREFILL_WARNING_LENGTH).toBe(2000);
    const warnings: string[] = [];
    const small = buildPrefillUrl(sampleDef, { role: 'developer' }, 'https://example.test/survey', {
      onWarning: (message) => warnings.push(message),
    });
    expect(small.length).toBeLessThanOrEqual(2000);
    expect(warnings).toEqual([]);

    const big = buildPrefillUrl(sampleDef, { team_note: 'a'.repeat(3000) }, 'https://example.test/survey', {
      onWarning: (message) => warnings.push(message),
    });
    expect(big.length).toBeGreaterThan(2000);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain(String(big.length));
  });

  test('keeps unicode, quotes and fragment markers intact through encoding', () => {
    const answers = { team_note: 'žlutý kůň #1 & "quoted"' };
    const link = buildPrefillUrl(sampleDef, answers, 'https://example.test/survey');
    expect(parsePrefill(sampleDef, link.slice(link.indexOf('#'))).answers).toEqual(answers);
  });
});

describe('parsePrefill fragment handling', () => {
  test('ignores empty or unrelated fragments', () => {
    for (const fragment of ['', '#', '#other=1', 'prefill', 'prefillx=abc']) {
      expect(parsePrefill(sampleDef, fragment)).toEqual({ answers: {}, rejected: [] });
    }
    expect(parsePrefill(sampleDef, undefined as unknown as string)).toEqual({ answers: {}, rejected: [] });
  });

  test('accepts prefill= with or without the leading hash', () => {
    const payload = encodeURIComponent(JSON.stringify({ role: 'developer', usage: 'weekly' }));
    const expected = { answers: { role: 'developer', usage: 'weekly' }, rejected: [] };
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
      role: 'other',
      'role.other': '  Designer  ',
      usage: 'weekly',
      email: 'dev@example.com',
      workflow: ['other', 'testing'],
      'workflow.other': '  Custom tool  ',
      review: { reliability: 'bad', speed: 'good', clarity: 'ok' },
      explainable: 3,
      team_note: 'Keep notes',
      friction: 'cost',
      followup: 'Docs',
      final_note: 'None',
      note: 'https://example.com/tool',
    };
    const result = parsePrefill(sampleDef, encode(input));
    const expected: Answers = {
      role: 'other',
      'role.other': 'Designer',
      usage: 'weekly',
      email: 'dev@example.com',
      workflow: ['testing', 'other'],
      'workflow.other': 'Custom tool',
      review: { speed: 'good', clarity: 'ok', reliability: 'bad' },
      explainable: 3,
      team_note: 'Keep notes',
      friction: 'cost',
      followup: 'Docs',
      final_note: 'None',
      note: 'https://example.com/tool',
    };
    expect(result).toEqual({ answers: expected, rejected: [] });
    const link = buildPrefillUrl(sampleDef, input, 'https://example.test/survey');
    expect(parsePrefill(sampleDef, link.slice(link.indexOf('#')))).toEqual({ answers: expected, rejected: [] });
  });

  test('keeps valid answers and reports each rejected key with nested pointers', () => {
    const result = parsePrefill(
      sampleDef,
      encode({
        role: 'editor',
        usage: 'weekly',
        email: 'bad@',
        workflow: ['formatting', 'nope'],
        ghost: 'x',
        'hidden.src': 'hn',
      }),
    );
    expect(result.answers).toEqual({ usage: 'weekly' });
    expect(summary(result.rejected)).toEqual([
      ['submission/option-not-in-list', '/prefill/role'],
      ['submission/invalid-format', '/prefill/email'],
      ['submission/option-not-in-list', '/prefill/workflow/1'],
      ['submission/unknown-id', '/prefill/ghost'],
      ['submission/unknown-id', '/prefill/hidden.src'],
    ]);
  });

  test('processes keys in definition answer-key order regardless of payload order', () => {
    const raw = '{"workflow":["formatting"],"usage":"never","role":"developer"}';
    const result = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(raw)}`);
    expect(result.answers).toEqual({ role: 'developer', usage: 'never' });
    expect(summary(result.rejected)).toEqual([['submission/hidden-answer', '/prefill/workflow']]);
  });

  test('rejects hidden answers for skipped sections and hidden questions', () => {
    const result = parsePrefill(
      sampleDef,
      encode({
        role: 'developer',
        usage: 'never',
        'workflow.other': 'x',
        followup: 'x',
      }),
    );
    expect(result.answers).toEqual({ role: 'developer', usage: 'never' });
    expect(summary(result.rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/workflow.other'],
      ['submission/hidden-answer', '/prefill/followup'],
    ]);
  });

  test('Other completeness and orphan Other text', () => {
    const missing = parsePrefill(sampleDef, encode({ role: 'other' }));
    expect(missing.answers).toEqual({});
    expect(summary(missing.rejected)).toEqual([['submission/missing-other', '/prefill/role.other']]);

    const blank = parsePrefill(sampleDef, encode({ role: 'other', 'role.other': '   ' }));
    expect(blank.answers).toEqual({});
    expect(summary(blank.rejected)).toEqual([['submission/missing-other', '/prefill/role.other']]);

    const wrongShape = parsePrefill(sampleDef, encode({ role: 'other', 'role.other': 42 }));
    expect(wrongShape.answers).toEqual({});
    expect(summary(wrongShape.rejected)).toEqual([['submission/wrong-shape', '/prefill/role.other']]);

    const tooLong = parsePrefill(sampleDef, encode({ role: 'other', 'role.other': 'a'.repeat(5001) }));
    expect(tooLong.answers).toEqual({});
    expect(summary(tooLong.rejected)).toEqual([['submission/too-long', '/prefill/role.other']]);

    const orphan = parsePrefill(sampleDef, encode({ role: 'developer', 'role.other': 'x' }));
    expect(orphan.answers).toEqual({ role: 'developer' });
    expect(summary(orphan.rejected)).toEqual([['submission/other-not-selected', '/prefill/role.other']]);

    const emptyOrphan = parsePrefill(sampleDef, encode({ role: 'developer', 'role.other': '   ' }));
    expect(emptyOrphan).toEqual({ answers: { role: 'developer' }, rejected: [] });

    const reversed = parsePrefill(
      sampleDef,
      `#prefill=${encodeURIComponent('{"role.other":" Designer ","role":"other"}')}`,
    );
    expect(reversed).toEqual({ answers: { role: 'other', 'role.other': 'Designer' }, rejected: [] });
  });

  test('multi rules, exclusivity and Other text', () => {
    const accepted = parsePrefill(
      sampleDef,
      encode({ workflow: ['other', 'formatting'], 'workflow.other': ' Custom ' }),
    );
    expect(accepted.answers).toEqual({
      workflow: ['formatting', 'other'],
      'workflow.other': 'Custom',
    });
    expect(accepted.rejected).toEqual([]);

    const missingOther = parsePrefill(sampleDef, encode({ workflow: ['formatting', 'other'] }));
    expect(missingOther.answers).toEqual({});
    expect(summary(missingOther.rejected)).toEqual([['submission/missing-other', '/prefill/workflow.other']]);

    const conflict = parsePrefill(sampleDef, encode({ workflow: ['none', 'formatting'] }));
    expect(conflict.answers).toEqual({});
    expect(summary(conflict.rejected)).toEqual([['submission/exclusive-conflict', '/prefill/workflow']]);

    const duplicate = parsePrefill(sampleDef, encode({ workflow: ['formatting', 'formatting'] }));
    expect(duplicate.answers).toEqual({});
    expect(summary(duplicate.rejected)).toEqual([['submission/option-not-in-list', '/prefill/workflow/1']]);

    const wrongShape = parsePrefill(sampleDef, encode({ workflow: 'formatting' }));
    expect(wrongShape.answers).toEqual({});
    expect(summary(wrongShape.rejected)).toEqual([['submission/wrong-shape', '/prefill/workflow']]);
  });

  test('grid, agree and text prefill rules', () => {
    const grid = parsePrefill(sampleDef, encode({ review: { reliability: 'bad' } }));
    expect(grid).toEqual({ answers: { review: { reliability: 'bad' } }, rejected: [] });
    const rowOrder = parsePrefill(smallDef(), encode({ matrix: { r2: ['c3', 'c1'], r1: ['c2'] } }));
    expect(rowOrder.answers).toEqual({ matrix: { r1: ['c2'], r2: ['c1', 'c3'] } });
    const badRow = parsePrefill(smallDef(), encode({ matrix: { bogus: 'c1' } }));
    expect(summary(badRow.rejected)).toEqual([['submission/unknown-row-key', '/prefill/matrix/bogus']]);
    const badColumn = parsePrefill(smallDef(), encode({ matrix: { r1: ['c1', 'zzz'] } }));
    expect(summary(badColumn.rejected)).toEqual([['submission/option-not-in-list', '/prefill/matrix/r1/1']]);
    const emptyGrid = parsePrefill(smallDef(), encode({ matrix: {} }));
    expect(emptyGrid).toEqual({ answers: {}, rejected: [] });

    const agree = parsePrefill(smallDef(), encode({ scale: 'na' }));
    expect(agree).toEqual({ answers: { scale: 'na' }, rejected: [] });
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
    expect(parsePrefill(smallDef(), encode({ short: '   ' }))).toEqual({ answers: {}, rejected: [] });
    expect(parsePrefill(smallDef(), encode({ short: '' }))).toEqual({ answers: {}, rejected: [] });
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

  test('hostile payloads do not throw or pollute prototypes', () => {
    const huge = '{"workflow":[' + Array.from({ length: 20000 }, () => '"x"').join(',') + ']}';
    const hugeResult = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(huge)}`);
    expect(hugeResult.answers).toEqual({});
    expect(hugeResult.rejected.length).toBeGreaterThan(0);
    expect(hugeResult.rejected.length).toBeLessThanOrEqual(101);
    expect(hugeResult.rejected[0]?.code).toBe('submission/option-not-in-list');

    const proto = '{"__proto__":"polluted","constructor":"c","prototype":"p"}';
    const protoResult = parsePrefill(sampleDef, `#prefill=${encodeURIComponent(proto)}`);
    expect(protoResult.answers).toEqual({});
    expect(protoResult.rejected.map((issue) => issue.path)).toEqual([
      '/prefill/__proto__',
      '/prefill/constructor',
      '/prefill/prototype',
    ]);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');

    const nulls = parsePrefill(
      sampleDef,
      encode({ role: null, workflow: [null], review: null, explainable: null, email: null }),
    );
    expect(nulls.answers).toEqual({});
    expect(nulls.rejected.length).toBeGreaterThanOrEqual(4);
  });
});

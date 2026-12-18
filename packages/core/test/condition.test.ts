import { describe, expect, test } from 'bun:test';
import type { Condition, Question, SurveyDefinition } from '../src/types.generated';
import { evaluate } from '../src/condition';
import { defineQuestionType } from '../src/question-types';
import { resolvePath } from '../src/path';

const baseDef: SurveyDefinition = {
  schemaVersion: 1,
  id: 'condition-test',
  title: 'Condition test',
  hidden: [{ id: 'src', values: ['x', 'y'] }],
  sections: [
    {
      id: 'main',
      questions: [
        {
          id: 'single',
          type: 'single',
          title: 'Single',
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
          ],
        },
        { id: 'agree', type: 'agree', title: 'Agree', naOption: { label: 'N/A' } },
        { id: 'num', type: 'number', title: 'Number', min: 0, max: 10, step: 1 },
        { id: 'textq', type: 'text', title: 'Text' },
        { id: 'bool', type: 'boolean', title: 'Boolean' },
        {
          id: 'grid',
          type: 'grid',
          title: 'Grid',
          mode: 'single',
          rows: [{ value: 'r1', label: 'R1' }],
          columns: [{ value: 'c1', label: 'C1' }],
        },
        {
          id: 'gridm',
          type: 'grid',
          title: 'Grid multi',
          mode: 'multi',
          rows: [{ value: 'r1', label: 'R1' }],
          columns: [
            { value: 'c1', label: 'C1' },
            { value: 'c2', label: 'C2' },
          ],
        },
      ],
    },
  ],
};

const allVisible = new Set(baseDef.sections[0]!.questions.map((question) => question.id));

function check(
  condition: Condition,
  answers: Record<string, unknown> = {},
  options: { hidden?: Record<string, string>; visible?: Set<string>; def?: SurveyDefinition } = {},
): boolean {
  return evaluate(condition, {
    def: options.def ?? baseDef,
    answers,
    hidden: options.hidden ?? {},
    visible: options.visible ?? allVisible,
  });
}

describe('condition truth table', () => {
  test('scalar equality and membership on single', () => {
    const answers = { single: 'a' };
    expect(check({ q: 'single', eq: 'a' }, answers)).toBe(true);
    expect(check({ q: 'single', eq: 'b' }, answers)).toBe(false);
    expect(check({ q: 'single', ne: 'a' }, answers)).toBe(false);
    expect(check({ q: 'single', ne: 'b' }, answers)).toBe(true);
    expect(check({ q: 'single', in: ['a', 'b'] }, answers)).toBe(true);
    expect(check({ q: 'single', notIn: ['a', 'b'] }, answers)).toBe(false);
    expect(check({ q: 'single', notIn: ['b'] }, answers)).toBe(true);
  });

  test('unanswered comparisons are false including ne and notIn', () => {
    const unanswered: Record<string, unknown>[] = [
      {},
      { single: '' },
      { single: null },
      { single: 42 },
      { single: 'other' },
      { multi: [] },
      { multi: ['other'] },
      { multi: ['other'], 'multi.other': '   ' },
      { textq: '   ' },
      { grid: {} },
      { grid: { r1: '' } },
      { gridm: { r1: [] } },
      { num: Number.NaN },
    ];
    for (const answers of unanswered) {
      expect(check({ q: 'single', ne: 'a' }, answers)).toBe(false);
      expect(check({ q: 'single', notIn: ['a'] }, answers)).toBe(false);
      expect(check({ q: 'single', answered: true }, answers)).toBe(false);
      expect(check({ q: 'single', answered: false }, answers)).toBe(true);
    }
    expect(check({ q: 'multi', ne: 'a' }, { multi: ['b'] })).toBe(true);
    expect(check({ q: 'multi', notIn: ['a'] }, { multi: ['a'] })).toBe(false);
    expect(check({ q: 'multi', notIn: ['a'] }, { multi: [] })).toBe(false);
    expect(check({ q: 'num', gte: 1 }, { num: undefined })).toBe(false);
  });

  test('hidden targets treat stale answers as unanswered', () => {
    const visible = new Set(allVisible);
    visible.delete('single');
    const answers = { single: 'a' };
    expect(check({ q: 'single', eq: 'a' }, answers, { visible })).toBe(false);
    expect(check({ q: 'single', ne: 'b' }, answers, { visible })).toBe(false);
    expect(check({ q: 'single', answered: true }, answers, { visible })).toBe(false);
    expect(check({ q: 'single', answered: false }, answers, { visible })).toBe(true);
  });

  test('answered true and false follow visibility and emptiness', () => {
    expect(check({ q: 'single', answered: true }, { single: 'a' })).toBe(true);
    expect(check({ q: 'single', answered: false }, { single: 'a' })).toBe(false);
    expect(check({ q: 'single', answered: true }, {})).toBe(false);
    expect(check({ q: 'single', answered: false }, {})).toBe(true);
    expect(check({ q: 'grid', answered: true }, { grid: { r1: 'c1' } })).toBe(true);
    expect(check({ q: 'grid', answered: false }, { grid: { r1: '' } })).toBe(true);
    expect(check({ q: 'bool', answered: true }, { bool: false })).toBe(true);
    expect(check({ q: 'bool', answered: false }, { bool: false })).toBe(false);
    expect(check({ q: 'textq', answered: true }, { textq: 'x' })).toBe(true);
    expect(check({ q: 'textq', answered: true }, { textq: ' ' })).toBe(false);
  });

  test('ordering operators compare numbers without coercion', () => {
    expect(check({ q: 'agree', gt: 2 }, { agree: 3 })).toBe(true);
    expect(check({ q: 'agree', gte: 3 }, { agree: 3 })).toBe(true);
    expect(check({ q: 'agree', lt: 3 }, { agree: 3 })).toBe(false);
    expect(check({ q: 'agree', lte: 2 }, { agree: 3 })).toBe(false);
    expect(check({ q: 'agree', gt: 2 }, { agree: 'na' })).toBe(false);
    expect(check({ q: 'agree', ne: 3 }, { agree: 'na' })).toBe(true);
    expect(check({ q: 'num', gte: 5 }, { num: 5 })).toBe(true);
    expect(check({ q: 'num', lt: 5 }, { num: 4.5 })).toBe(true);
    expect(check({ q: 'num', gte: '5' as unknown as number }, { num: 5 })).toBe(false);
    expect(check({ q: 'num', gte: 5 }, { num: '5' })).toBe(false);
  });

  test('contains uses case-sensitive substring and array membership', () => {
    expect(check({ q: 'textq', contains: 'lo' }, { textq: 'hello' })).toBe(true);
    expect(check({ q: 'textq', contains: 'LO' }, { textq: 'hello' })).toBe(false);
    expect(check({ q: 'textq', contains: '' }, { textq: '   ' })).toBe(false);
    expect(check({ q: 'multi', contains: 'a' }, { multi: ['a', 'b'] })).toBe(true);
    expect(check({ q: 'multi', contains: 'a' }, { multi: ['b'] })).toBe(false);
    expect(check({ q: 'multi', contains: 'a' }, { multi: [] })).toBe(false);
  });

  test('other text and grid rows', () => {
    expect(check({ q: 'single.other', eq: 'hi' }, { single: 'other', 'single.other': '  hi  ' })).toBe(true);
    expect(check({ q: 'single.other', answered: true }, { single: 'other', 'single.other': 'hi' })).toBe(true);
    expect(check({ q: 'single.other', answered: true }, { single: 'a', 'single.other': 'hi' })).toBe(false);
    expect(check({ q: 'multi.other', eq: 'hi' }, { multi: ['a', 'other'], 'multi.other': 'hi' })).toBe(true);
    expect(check({ q: 'single', answered: true }, { single: 'other', 'single.other': 'hi' })).toBe(true);
    expect(check({ q: 'single', eq: 'other' }, { single: 'other', 'single.other': 'hi' })).toBe(true);
    expect(check({ q: 'grid.r1', eq: 'c1' }, { grid: { r1: 'c1' } })).toBe(true);
    expect(check({ q: 'grid.r1', ne: 'c2' }, { grid: { r1: 'c1' } })).toBe(true);
    expect(check({ q: 'grid.r1', answered: true }, { grid: { r1: '' } })).toBe(false);
    expect(check({ q: 'gridm.r1', contains: 'c1' as never }, { gridm: { r1: ['c1', 'c2'] } })).toBe(false);
    expect(check({ q: 'gridm.r1', in: ['c1', 'cx'] }, { gridm: { r1: ['c1', 'c2'] } })).toBe(true);
    expect(check({ q: 'gridm.r1', notIn: ['c1'] }, { gridm: { r1: ['c1', 'c2'] } })).toBe(false);
  });

  test('hidden fields are always visible and non-empty strings answer', () => {
    expect(check({ q: 'hidden.src', eq: 'x' }, {}, { hidden: { src: 'x' } })).toBe(true);
    expect(check({ q: 'hidden.src', in: ['y', 'x'] }, {}, { hidden: { src: 'x' } })).toBe(true);
    expect(check({ q: 'hidden.src', answered: true }, {}, { hidden: { src: 'x' } })).toBe(true);
    expect(check({ q: 'hidden.src', answered: false }, {}, { hidden: {} })).toBe(true);
    expect(check({ q: 'hidden.src', answered: true }, {}, { hidden: { src: '' } })).toBe(false);
    expect(check({ q: 'hidden.src', ne: 'y' }, {}, { hidden: {} })).toBe(false);
  });

  test('all, any and not compose and short-circuit', () => {
    const answers = { single: 'a', multi: ['a'], agree: 3 };
    expect(
      check(
        {
          all: [
            { q: 'single', eq: 'a' },
            { q: 'multi', contains: 'a' },
          ],
        },
        answers,
      ),
    ).toBe(true);
    expect(
      check(
        {
          all: [
            { q: 'single', eq: 'a' },
            { q: 'multi', contains: 'b' },
          ],
        },
        answers,
      ),
    ).toBe(false);
    expect(
      check(
        {
          any: [
            { q: 'single', eq: 'b' },
            { q: 'agree', gt: 2 },
          ],
        },
        answers,
      ),
    ).toBe(true);
    expect(
      check(
        {
          any: [
            { q: 'single', eq: 'b' },
            { q: 'agree', gt: 4 },
          ],
        },
        answers,
      ),
    ).toBe(false);
    expect(check({ not: { q: 'single', eq: 'a' } }, answers)).toBe(false);
    expect(
      check(
        {
          not: {
            any: [
              { q: 'single', eq: 'b' },
              { q: 'multi', contains: 'b' },
            ],
          },
        },
        answers,
      ),
    ).toBe(true);
  });

  test('depth is capped at 32 and aborts the whole condition to false', () => {
    let depth32: Condition = { q: 'single', eq: 'b' };
    for (let i = 0; i < 31; i += 1) depth32 = { not: depth32 };
    expect(check(depth32, { single: 'a' })).toBe(true);

    let depth33: Condition = { q: 'single', eq: 'a' };
    for (let i = 0; i < 32; i += 1) depth33 = { not: depth33 };
    expect(check(depth33, { single: 'a' })).toBe(false);

    let depth30: Condition = { q: 'single', eq: 'b' };
    for (let i = 0; i < 29; i += 1) depth30 = { not: depth30 };
    const anyWithDeep: Condition = { any: [{ q: 'single', eq: 'a' }, { all: [depth30] }] };
    expect(check(anyWithDeep, { single: 'a' })).toBe(true);
    const anyWithTooDeep: Condition = { any: [{ q: 'single', eq: 'a' }, depth33] };
    expect(check(anyWithTooDeep, { single: 'a' })).toBe(false);
  });

  test('custom types answer through validate and reject non-answered operators', () => {
    const custom = defineQuestionType({
      type: 'custom',
      validate: (value) => (value === 'ok' ? null : ['bad value']),
    });
    const customQuestion = {
      id: 'c1',
      type: 'custom',
      title: 'Custom',
      required: true,
    } as unknown as Question;
    const customDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'custom-def',
      title: 'Custom',
      sections: [{ id: 'main', questions: [customQuestion] }],
    };
    const context = {
      def: customDef,
      visible: new Set(['c1']),
      types: [custom],
    };
    expect(evaluate({ q: 'c1', answered: true }, { ...context, answers: { c1: 'ok' }, hidden: {} })).toBe(true);
    expect(evaluate({ q: 'c1', answered: true }, { ...context, answers: { c1: 'bad' }, hidden: {} })).toBe(false);
    expect(evaluate({ q: 'c1', answered: true }, { ...context, answers: { c1: '' }, hidden: {} })).toBe(false);
    expect(evaluate({ q: 'c1', eq: 'ok' }, { ...context, answers: { c1: 'ok' }, hidden: {} })).toBe(false);
    expect(evaluate({ q: 'c1', ne: 'x' }, { ...context, answers: { c1: 'ok' }, hidden: {} })).toBe(false);
    expect(evaluate({ q: 'c1', answered: false }, { ...context, answers: { c1: 'ok' }, hidden: {} })).toBe(false);
  });
});

describe('resolvePath', () => {
  const pathDef: SurveyDefinition = {
    schemaVersion: 1,
    id: 'path-test',
    title: 'Path test',
    sections: [
      {
        id: 'first',
        questions: [
          {
            id: 'q1',
            type: 'single',
            title: 'Q1',
            required: true,
            options: [
              { value: 'yes', label: 'Yes' },
              { value: 'no', label: 'No' },
            ],
          },
          { id: 'q2', type: 'text', title: 'Q2', visibleIf: { q: 'q1', eq: 'yes' } },
        ],
        next: [
          { if: { q: 'q1', eq: 'yes' }, goto: 'third' },
          { if: { q: 'q1', eq: 'no' }, end: 'screen-out' },
        ],
      },
      {
        id: 'second',
        questions: [{ id: 'q3', type: 'text', title: 'Q3' }],
      },
      {
        id: 'third',
        visibleIf: { q: 'q1', answered: true },
        questions: [{ id: 'q4', type: 'text', title: 'Q4' }],
        next: [{ end: 'complete' }],
      },
    ],
  };

  test('skips hidden questions and keeps their in-memory answers hidden', () => {
    const answers = { q1: 'no', q2: 'stale answer' };
    const path = resolvePath(pathDef, answers);
    expect(path.sections).toEqual(['first']);
    expect(path.visible.has('q1')).toBe(true);
    expect(path.visible.has('q2')).toBe(false);
    expect(path.end).toBe('screen-out');
  });

  test('first matching next rule wins and end sets the outcome', () => {
    const yes = resolvePath(pathDef, { q1: 'yes' });
    expect(yes.sections).toEqual(['first', 'third']);
    expect(yes.visible.has('q3')).toBe(false);
    expect(yes.end).toBe('complete');

    const none = resolvePath(pathDef, {});
    expect(none.sections).toEqual(['first', 'second']);
    expect(none.end).toBe('complete');
  });

  test('the target may be skipped and fall through in file order', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'skip-target',
      title: 'Skip target',
      sections: [
        {
          id: 's0',
          questions: [{ id: 'a', type: 'text', title: 'A' }],
          next: [{ goto: 's2' }],
        },
        { id: 's1', questions: [{ id: 'b', type: 'text', title: 'B' }] },
        {
          id: 's2',
          visibleIf: { q: 'missing', answered: true },
          questions: [{ id: 'c', type: 'text', title: 'C' }],
        },
        { id: 's3', questions: [{ id: 'd', type: 'text', title: 'D' }] },
      ],
    };
    const path = resolvePath(def, {});
    expect(path.sections).toEqual(['s0', 's3']);
    expect([...path.visible]).toEqual(['a', 'd']);
  });

  test('the visits bound and unknown goto throw', () => {
    const loopDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'loop',
      title: 'Loop',
      sections: [
        {
          id: 'main',
          questions: [{ id: 'q', type: 'text', title: 'Q' }],
          next: [{ goto: 'main' }],
        },
      ],
    };
    expect(() => resolvePath(loopDef, {})).toThrow('resolvePath: section visit limit exceeded');

    const unknownDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'unknown',
      title: 'Unknown',
      sections: [
        {
          id: 'main',
          questions: [{ id: 'q', type: 'text', title: 'Q' }],
          next: [{ goto: 'nowhere' }],
        },
      ],
    };
    expect(() => resolvePath(unknownDef, {})).toThrow('resolvePath: unknown section');
  });
});

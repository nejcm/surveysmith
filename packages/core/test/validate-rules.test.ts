import { describe, expect, test } from 'bun:test';
import type { Condition, Question, SurveyDefinition } from '../src/types.generated';
import type { Issue } from '../src/types';
import { validateDefinition } from '../src/validate';

function conditionIssues(target: Question, condition: Condition, hidden?: SurveyDefinition['hidden']): Issue[] {
  const targetQuestion = (target.type === 'info' ? target : { ...target, required: true }) as Question;
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'rules',
    title: 'Rules',
    sections: [
      {
        id: 's',
        questions: [targetQuestion, { id: 'q2', type: 'text', title: 'Q2', visibleIf: condition }],
      },
    ],
  };
  if (hidden) def.hidden = hidden;
  return validateDefinition(def).filter((issue) => issue.path.startsWith('/sections/0/questions/1/visibleIf'));
}

function hint(target: Question, condition: Condition, hidden?: SurveyDefinition['hidden']): (string | undefined)[] {
  return conditionIssues(target, condition, hidden).map((issue) => issue.hint);
}

function summary(issues: Issue[]): [string, string][] {
  return issues.map((issue) => [issue.code, issue.path]);
}

const single: Question = {
  id: 'target',
  type: 'single',
  title: 'Single',
  other: true,
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ],
};

const multi: Question = {
  id: 'target',
  type: 'multi',
  title: 'Multi',
  other: true,
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ],
};

const grid: Question = {
  id: 'target',
  type: 'grid',
  title: 'Grid',
  mode: 'single',
  rows: [{ value: 'r1', label: 'R1' }],
  columns: [{ value: 'c1', label: 'C1' }],
};

describe('validateDefinition literal and operator rules', () => {
  test('number and slider bounds and step apply to equality literals only', () => {
    const number: Question = { id: 'target', type: 'number', title: 'Number', min: 0, max: 10, step: 2 };
    expect(conditionIssues(number, { q: 'target', eq: 4 })).toEqual([]);
    expect(summary(conditionIssues(number, { q: 'target', eq: 3 }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
    ]);
    expect(conditionIssues(number, { q: 'target', gt: 3 })).toEqual([]);
    expect(conditionIssues(number, { q: 'target', gte: 3.5 })).toEqual([]);
    expect(summary(conditionIssues(number, { q: 'target', gt: '3' }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/gt'],
    ]);
    expect(summary(conditionIssues(number, { q: 'target', eq: 11 }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
    ]);

    const slider: Question = { id: 'target', type: 'slider', title: 'Slider', min: 0, max: 10, step: 5 };
    expect(conditionIssues(slider, { q: 'target', eq: 5 })).toEqual([]);
    expect(summary(conditionIssues(slider, { q: 'target', eq: 3 }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
    ]);
    expect(conditionIssues(slider, { q: 'target', lt: 3 })).toEqual([]);
  });

  test('scale, boolean and date literal domains', () => {
    const nps: Question = { id: 'target', type: 'nps', title: 'NPS' };
    expect(conditionIssues(nps, { q: 'target', eq: 10 })).toEqual([]);
    expect(summary(conditionIssues(nps, { q: 'target', eq: 11 }))[0]?.[0]).toBe('type/unknown-option');
    expect(summary(conditionIssues(nps, { q: 'target', eq: 3.5 }))[0]?.[0]).toBe('type/unknown-option');
    expect(conditionIssues(nps, { q: 'target', gte: 6.5 })).toEqual([]);

    const rating: Question = { id: 'target', type: 'rating', title: 'Rating', max: 10 };
    expect(conditionIssues(rating, { q: 'target', eq: 10 })).toEqual([]);
    expect(summary(conditionIssues(rating, { q: 'target', eq: 0 }))[0]?.[0]).toBe('type/unknown-option');
    expect(conditionIssues(rating, { q: 'target', lte: 3.5 })).toEqual([]);

    const booleanQuestion: Question = { id: 'target', type: 'boolean', title: 'Boolean' };
    expect(conditionIssues(booleanQuestion, { q: 'target', eq: false })).toEqual([]);
    expect(summary(conditionIssues(booleanQuestion, { q: 'target', eq: 1 }))[0]?.[0]).toBe('type/unknown-option');

    const date: Question = { id: 'target', type: 'date', title: 'Date' };
    expect(conditionIssues(date, { q: 'target', eq: '2024-02-29' })).toEqual([]);
    expect(summary(conditionIssues(date, { q: 'target', eq: '1900-02-29' }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
    ]);
    expect(summary(conditionIssues(date, { q: 'target', eq: '2024-2-3' }))[0]?.[0]).toBe('type/unknown-option');

    const agree: Question = { id: 'target', type: 'agree', title: 'Agree', naOption: { label: 'N/A' } };
    expect(conditionIssues(agree, { q: 'target', eq: 'na' })).toEqual([]);
    expect(conditionIssues(agree, { q: 'target', gt: 3 })).toEqual([]);
    expect(summary(conditionIssues(agree, { q: 'target', gt: 3.5 }))[0]?.[0]).toBe('type/unknown-option');
    expect(summary(conditionIssues(agree, { q: 'target', gt: 'na' }))[0]?.[0]).toBe('type/unknown-option');
    const agreeNoNa: Question = { id: 'target', type: 'agree', title: 'Agree' };
    expect(summary(conditionIssues(agreeNoNa, { q: 'target', eq: 'na' }))[0]?.[0]).toBe('type/unknown-option');
  });

  test('choice, text, grid, hidden and other targets', () => {
    expect(conditionIssues(single, { q: 'target', eq: 'other' })).toEqual([]);
    expect(summary(conditionIssues(single, { q: 'target', eq: 'c' }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
    ]);
    expect(summary(conditionIssues(single, { q: 'target', contains: 'a' }))).toEqual([
      ['type/contains-incompatible', '/sections/0/questions/1/visibleIf/contains'],
    ]);
    expect(summary(conditionIssues(single, { q: 'target', gt: 1 }))).toEqual([
      ['type/operator-incompatible', '/sections/0/questions/1/visibleIf/gt'],
    ]);
    expect(summary(conditionIssues(single, { q: 'target', in: ['a', 'c'] }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/in/1'],
    ]);
    expect(conditionIssues(single, { q: 'target.other', eq: 'hello' })).toEqual([]);
    expect(summary(conditionIssues(single, { q: 'target.other', eq: 5 }))[0]?.[0]).toBe('type/unknown-option');

    expect(conditionIssues(multi, { q: 'target', contains: 'a' })).toEqual([]);
    expect(summary(conditionIssues(multi, { q: 'target', contains: 'z' }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/contains'],
    ]);
    expect(summary(conditionIssues(multi, { q: 'target', notIn: ['a', 'z'] }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/notIn/1'],
    ]);

    const ranking: Question = {
      id: 'target',
      type: 'ranking',
      title: 'Ranking',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    };
    expect(summary(conditionIssues(ranking, { q: 'target', contains: 'a' }))[0]?.[0]).toBe(
      'type/contains-incompatible',
    );
    expect(conditionIssues(ranking, { q: 'target', eq: 'a' })).toEqual([]);

    const text: Question = { id: 'target', type: 'text', title: 'Text' };
    expect(conditionIssues(text, { q: 'target', contains: 'x' })).toEqual([]);
    expect(summary(conditionIssues(text, { q: 'target', contains: 1 }))[0]?.[0]).toBe('type/unknown-option');
    expect(summary(conditionIssues(text, { q: 'target', eq: 'x' }))[0]?.[0]).toBe('type/operator-incompatible');

    const gridRowIssues = validateDefinition({
      schemaVersion: 1,
      id: 'grid-rule',
      title: 'Grid',
      sections: [
        {
          id: 's',
          questions: [
            { ...grid, required: true },
            { id: 'q2', type: 'text', title: 'Q2', visibleIf: { q: 'target.r1', eq: 'c1' } },
            { id: 'q3', type: 'text', title: 'Q3', visibleIf: { q: 'target.r1', eq: 'bad' } },
            { id: 'q4', type: 'text', title: 'Q4', visibleIf: { q: 'target', contains: 'c1' } },
          ],
        },
      ],
    });
    expect(gridRowIssues.map((issue) => [issue.code, issue.path])).toEqual([
      ['type/unknown-option', '/sections/0/questions/2/visibleIf/eq'],
      ['type/contains-incompatible', '/sections/0/questions/3/visibleIf/contains'],
    ]);

    expect(conditionIssues(single, { q: 'hidden.src', eq: 'x' }, [{ id: 'src', values: ['x', 'y'] }])).toEqual([]);
    expect(summary(conditionIssues(single, { q: 'hidden.src', eq: 'z' }, [{ id: 'src', values: ['x', 'y'] }]))).toEqual(
      [['type/unknown-hidden-value', '/sections/0/questions/1/visibleIf/eq']],
    );
    expect(summary(conditionIssues(single, { q: 'hidden.src', eq: '' }, [{ id: 'src' }]))).toEqual([
      ['type/unknown-hidden-value', '/sections/0/questions/1/visibleIf/eq'],
    ]);
    expect(summary(conditionIssues(single, { q: 'hidden.src', contains: 'x' }, [{ id: 'src' }]))).toEqual([
      ['type/contains-incompatible', '/sections/0/questions/1/visibleIf/contains'],
    ]);

    const info: Question = { id: 'target', type: 'info', title: 'Info' };
    expect(summary(conditionIssues(info, { q: 'target', eq: 'x' }))).toEqual([
      ['type/operator-incompatible', '/sections/0/questions/1/visibleIf/eq'],
    ]);
    expect(summary(conditionIssues(info, { q: 'target', answered: true }))).toEqual([
      ['type/operator-incompatible', '/sections/0/questions/1/visibleIf/answered'],
    ]);
  });

  test('numeric literal defaults and step tolerance', () => {
    const rating: Question = { id: 'target', type: 'rating', title: 'Rating' };
    expect(conditionIssues(rating, { q: 'target', eq: 5 })).toEqual([]);
    expect(summary(conditionIssues(rating, { q: 'target', eq: 6 }))[0]?.[0]).toBe('type/unknown-option');

    const slider: Question = { id: 'target', type: 'slider', title: 'Slider', min: 0, max: 10 };
    expect(conditionIssues(slider, { q: 'target', eq: 2 })).toEqual([]);
    expect(summary(conditionIssues(slider, { q: 'target', eq: 1.5 }))[0]?.[0]).toBe('type/unknown-option');

    const number: Question = { id: 'target', type: 'number', title: 'Number', min: 1, step: 2 };
    expect(conditionIssues(number, { q: 'target', eq: 3 })).toEqual([]);
    expect(summary(conditionIssues(number, { q: 'target', eq: 2 }))[0]?.[0]).toBe('type/unknown-option');

    const precise: Question = { id: 'target', type: 'number', title: 'Precise', step: 0.1 };
    expect(conditionIssues(precise, { q: 'target', eq: 0.1 })).toEqual([]);
    expect(summary(conditionIssues(precise, { q: 'target', eq: 0.1000005 }))[0]?.[0]).toBe('type/unknown-option');
  });

  test('forward references, section ownership, rule never fires and depth', () => {
    const selfRef: Condition = { q: 'q1', eq: 'a' };
    const selfDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'self',
      title: 'Self',
      sections: [
        {
          id: 's',
          visibleIf: selfRef,
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [{ value: 'a', label: 'A' }],
              visibleIf: { q: 'q1', eq: 'a' },
            },
          ],
        },
      ],
    };
    expect(summary(validateDefinition(selfDef))).toEqual([
      ['logic/forward-reference', '/sections/0/visibleIf/q'],
      ['logic/forward-reference', '/sections/0/questions/0/visibleIf/q'],
    ]);

    const nextRefDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'next-ref',
      title: 'Next',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [{ value: 'a', label: 'A' }],
            },
          ],
          next: [{ if: { q: 'q1', eq: 'a' }, end: 'complete' }],
        },
      ],
    };
    expect(validateDefinition(nextRefDef)).toEqual([]);

    const shadowedDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'shadowed',
      title: 'Shadowed',
      sections: [
        {
          id: 's0',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [{ value: 'a', label: 'A' }],
            },
          ],
          next: [{ goto: 's1' }, { if: { q: 'q1', eq: 'a' }, goto: 's1' }],
        },
        { id: 's1', questions: [{ id: 'q2', type: 'text', title: 'Q2' }] },
      ],
    };
    expect(summary(validateDefinition(shadowedDef))).toEqual([['logic/rule-never-fires', '/sections/0/next/1']]);

    let tooDeep: Condition = { q: 'q1', eq: 'missing' };
    for (let i = 0; i < 32; i += 1) tooDeep = { not: tooDeep };
    const deepDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'deep',
      title: 'Deep',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [{ value: 'a', label: 'A' }],
            },
            { id: 'q2', type: 'text', title: 'Q2', visibleIf: tooDeep },
          ],
        },
      ],
    };
    expect(summary(validateDefinition(deepDef))).toEqual([['logic/too-deep', '/sections/0/questions/1/visibleIf']]);
  });

  test('validateDefinition reflects in-place option and hidden value mutations', () => {
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ];
    const hiddenValues = ['x'];
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'mutable',
      title: 'Mutable',
      hidden: [{ id: 'h', values: hiddenValues }],
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options,
            },
            { id: 'q2', type: 'text', title: 'Q2', visibleIf: { q: 'q1', eq: 'c' } },
            { id: 'q3', type: 'text', title: 'Q3', visibleIf: { q: 'hidden.h', eq: 'y' } },
            { id: 'q4', type: 'text', title: 'Q4', visibleIf: { q: 'q1', eq: 'a' } },
          ],
        },
      ],
    };
    expect(summary(validateDefinition(def))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
      ['type/unknown-hidden-value', '/sections/0/questions/2/visibleIf/eq'],
    ]);

    options.push({ value: 'c', label: 'C' });
    hiddenValues.push('y');
    expect(validateDefinition(def)).toEqual([]);

    options[0]!.value = 'z';
    expect(summary(validateDefinition(def))).toEqual([['type/unknown-option', '/sections/0/questions/3/visibleIf/eq']]);
  });

  test('null option and column entries do not crash validation', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'null-entries',
      title: 'Null entries',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'single_null',
              type: 'single',
              title: 'Single',
              required: true,
              options: [null],
            } as unknown as Question,
            { id: 'q2', type: 'text', title: 'Q2', visibleIf: { q: 'single_null', eq: 'a' } },
            {
              id: 'grid_null',
              type: 'grid',
              title: 'Grid',
              mode: 'single',
              required: true,
              rows: [{ value: 'r1', label: 'R1' }],
              columns: [null],
            } as unknown as Question,
            { id: 'q3', type: 'text', title: 'Q3', visibleIf: { q: 'grid_null.r1', eq: 'a' } },
          ],
        },
      ],
    };
    expect(summary(validateDefinition(def))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/eq'],
      ['type/unknown-option', '/sections/0/questions/3/visibleIf/eq'],
    ]);
  });

  test('sparse in-list literal arrays are not skipped', () => {
    const sparse: string[] = [];
    sparse.length = 2;
    expect(summary(conditionIssues(single, { q: 'target', in: sparse }))).toEqual([
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/in/0'],
      ['type/unknown-option', '/sections/0/questions/1/visibleIf/in/1'],
    ]);
  });

  test('dead goto rules do not make sections reachable', () => {
    const deadRuleDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'dead-rule',
      title: 'Dead rule',
      sections: [
        {
          id: 's0',
          questions: [{ id: 'q1', type: 'text', title: 'Q1' }],
          next: [{ end: 'complete' }, { goto: 's1' }],
        },
        { id: 's1', questions: [{ id: 'q2', type: 'text', title: 'Q2' }] },
      ],
    };
    expect(summary(validateDefinition(deadRuleDef))).toEqual([
      ['logic/rule-never-fires', '/sections/0/next/1'],
      ['logic/unreachable-section', '/sections/1'],
    ]);
  });

  test('null conditions are ignored and DAG conditions validate once', () => {
    const nullDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'null-condition',
      title: 'Null condition',
      sections: [
        {
          id: 's',
          questions: [
            { id: 'q1', type: 'text', title: 'Q1', visibleIf: null as unknown as Condition },
            { id: 'q2', type: 'text', title: 'Q2', visibleIf: { all: [null] } as unknown as Condition },
          ],
        },
      ],
    };
    expect(validateDefinition(nullDef)).toEqual([]);

    const target: Question = {
      id: 'target',
      type: 'single',
      title: 'Target',
      required: true,
      options: [{ value: 'a', label: 'A' }],
    };
    let dag: Condition = { q: 'target', eq: 'a' };
    for (let index = 0; index < 31; index += 1) dag = { all: [dag, dag] };
    const dagDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'dag',
      title: 'DAG',
      sections: [
        {
          id: 's',
          questions: [target, { id: 'q2', type: 'text', title: 'Q2', visibleIf: dag }],
        },
      ],
    };
    expect(validateDefinition(dagDef)).toEqual([]);
  });

  test('unknown literal hints list the allowed values', () => {
    const options = [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ];
    const ranking: Question = { id: 'target', type: 'ranking', title: 'Ranking', options };
    const plainSingle: Question = { id: 'target', type: 'single', title: 'Single', options };
    expect(hint(single, { q: 'target', eq: 'z' })).toEqual(['Use one of: a, b, other']);
    expect(hint(multi, { q: 'target', in: ['z'] })).toEqual(['Use one of: a, b, other']);
    expect(hint(plainSingle, { q: 'target', eq: 'z' })).toEqual(['Use one of: a, b']);
    expect(hint(ranking, { q: 'target', eq: 'z' })).toEqual(['Use one of: a, b']);
    expect(hint(grid, { q: 'target.r1', eq: 'z' })).toEqual(['Use one of: c1']);
    expect(hint(single, { q: 'hidden.src', eq: 'z' }, [{ id: 'src', values: ['x', 'y'] }])).toEqual([
      'Use a declared value for "hidden.src": x, y',
    ]);
    expect(hint(single, { q: 'hidden.src', eq: '' }, [{ id: 'src' }])).toEqual([
      'Use a declared value for "hidden.src"',
    ]);
    expect(hint({ id: 'target', type: 'number', title: 'Number' }, { q: 'target', eq: 'z' })).toEqual([
      `Use a value from "target"'s options/scale or the right literal type`,
    ]);
  });
});

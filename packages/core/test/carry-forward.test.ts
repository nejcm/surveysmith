import { expect, test } from 'bun:test';
import type { Condition, Question, SurveyDefinition } from '../src/types.generated';
import { validateDefinition } from '../src/validate';

function text(id: string): Question {
  return { id, type: 'text', title: id };
}

test('null entries in next rules do not crash the reachability pass', () => {
  const def = {
    schemaVersion: 1,
    id: 'null-next',
    title: 'Null next',
    sections: [
      { id: 'first', questions: [text('q1')], next: [null] },
      { id: 'second', questions: [text('q2')] },
    ],
  } as unknown as SurveyDefinition;
  expect(() => validateDefinition(def)).not.toThrow();
  expect(validateDefinition(def)).toEqual([]);

  const blocked = {
    schemaVersion: 1,
    id: 'null-next-blocked',
    title: 'Null next blocked',
    sections: [
      { id: 'first', questions: [text('q1')], next: [null, { end: 'complete' }] },
      { id: 'second', questions: [text('q2')] },
    ],
  } as unknown as SurveyDefinition;
  expect(() => validateDefinition(blocked)).not.toThrow();
  expect(validateDefinition(blocked).map((issue) => [issue.code, issue.path])).toEqual([
    ['logic/unreachable-section', '/sections/1'],
  ]);
});

test('in-list literal validation scans options per leaf and reports exact items', () => {
  const options = Array.from({ length: 2000 }, (_, index) => ({ value: `o${index}`, label: `O${index}` }));
  const literals = options.map((option) => option.value).concat('missing');
  const condition = { q: 'target', in: literals } as Condition;
  const target: Question = { id: 'target', type: 'single', title: 'Target', required: true, options };
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'linear-list',
    title: 'Linear list',
    sections: [
      {
        id: 'main',
        questions: [target, { id: 'next_q', type: 'text', title: 'Next', visibleIf: condition }],
      },
    ],
  };
  expect(validateDefinition(def).map((issue) => [issue.code, issue.path])).toEqual([
    ['type/unknown-option', '/sections/0/questions/1/visibleIf/in/2000'],
  ]);
  const withoutMissing: Condition = { q: 'target', in: literals.slice(0, -1) };
  const cleanDef: SurveyDefinition = {
    ...def,
    sections: [
      {
        ...def.sections[0]!,
        questions: [target, { id: 'next_q', type: 'text', title: 'Next', visibleIf: withoutMissing }],
      },
    ],
  };
  expect(validateDefinition(cleanDef)).toEqual([]);
});

test('large in and notIn leaves use a per-leaf option set and validate linearly', () => {
  const count = 20000;
  const options = Array.from({ length: count }, (_, index) => ({ value: `o${index}`, label: `O${index}` }));
  const literals = options.map((option) => option.value);
  const target: Question = { id: 'target', type: 'single', title: 'Target', required: true, options };
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'linear-lists',
    title: 'Linear lists',
    sections: [
      {
        id: 'main',
        questions: [
          target,
          { id: 'in_q', type: 'text', title: 'In', visibleIf: { q: 'target', in: literals } },
          { id: 'not_in_q', type: 'text', title: 'NotIn', visibleIf: { q: 'target', notIn: literals } },
        ],
      },
    ],
  };
  const started = performance.now();
  const issues = validateDefinition(def);
  const elapsed = performance.now() - started;
  expect(issues).toEqual([]);
  expect(elapsed).toBeLessThan(400);
});

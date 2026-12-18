import { expect, test } from 'bun:test';
import type { Condition, Question, SurveyDefinition } from '../src/types.generated';
import { validateSubmission } from '../src/submission';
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

function countSetHas(prefix: string, run: () => void): number {
  const original = Set.prototype.has;
  let calls = 0;
  // oxlint-disable-next-line no-extend-native -- count Set.has calls to prove the truncation guard stops scanning unknown keys
  Set.prototype.has = function patchedHas(this: Set<unknown>, value: unknown): boolean {
    if (typeof value === 'string' && value.startsWith(prefix)) calls += 1;
    return original.call(this, value);
  };
  try {
    run();
  } finally {
    // oxlint-disable-next-line no-extend-native -- restore the spy after counting
    Set.prototype.has = original;
  }
  return calls;
}

test('unknown top-level keys stop scanning after the issue cap is reached', () => {
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'truncate-top',
    title: 'Truncate top',
    sections: [{ id: 'main', questions: [text('q')] }],
  };
  const submission: Record<string, unknown> = {
    schemaVersion: 1,
    surveyId: 'truncate-top',
    definitionHash: 'sha256:abc',
    answers: {},
    hidden: {},
    meta: { outcome: 'complete' },
  };
  for (let index = 0; index < 400; index += 1) submission[`unknown_top_${index}`] = 1;
  let result: ReturnType<typeof validateSubmission> | undefined;
  const hasCalls = countSetHas('unknown_top_', () => {
    result = validateSubmission(def, submission);
  });
  expect(hasCalls).toBe(101);
  expect(result?.ok).toBe(false);
  if (result && !result.ok) {
    expect(result.issues.length).toBe(100);
    expect(result.truncated).toBe(true);
  }
});

test('unknown meta keys stop scanning after the issue cap is reached', () => {
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'truncate-meta',
    title: 'Truncate meta',
    sections: [{ id: 'main', questions: [text('q')] }],
  };
  const meta: Record<string, unknown> = { outcome: 'complete' };
  for (let index = 0; index < 400; index += 1) meta[`unknown_meta_${index}`] = 1;
  const submission = {
    schemaVersion: 1,
    surveyId: 'truncate-meta',
    definitionHash: 'sha256:abc',
    answers: {},
    hidden: {},
    meta,
  };
  let result: ReturnType<typeof validateSubmission> | undefined;
  const hasCalls = countSetHas('unknown_meta_', () => {
    result = validateSubmission(def, submission);
  });
  expect(hasCalls).toBe(101);
  expect(result?.ok).toBe(false);
  if (result && !result.ok) {
    expect(result.issues.length).toBe(100);
    expect(result.truncated).toBe(true);
  }
});

test('large multi answer with other enabled validates without a slow array scan', () => {
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'large-multi',
    title: 'Large multi',
    sections: [
      {
        id: 'main',
        questions: [
          {
            id: 'm',
            type: 'multi',
            title: 'M',
            other: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          { id: 'after', type: 'text', title: 'After', visibleIf: { q: 'm', answered: true } },
        ],
      },
    ],
  };
  const submission = {
    schemaVersion: 1,
    surveyId: 'large-multi',
    definitionHash: 'sha256:abc',
    answers: { m: Array.from({ length: 2_000_000 }, () => 'a') },
    hidden: {},
    meta: { outcome: 'complete' },
  };
  const started = performance.now();
  const result = validateSubmission(def, submission);
  const elapsed = performance.now() - started;
  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.issues.length).toBe(100);
    expect(result.truncated).toBe(true);
    expect(result.issues[0]?.code).toBe('submission/option-not-in-list');
  }
  expect(elapsed).toBeLessThan(250);
});

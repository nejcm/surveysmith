import { describe, expect, test } from 'bun:test';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { AnswerCommittedEvent, Issue, StepChangedEvent } from '../src/types';
import { createSurvey, defineQuestionType, validateSubmission } from '../src/index';

function navigationDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'nav',
    title: 'Navigation',
    pagination: 'section',
    sections: [
      {
        id: 'one',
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
          { id: 'q2', type: 'text', title: 'Q2' },
        ],
      },
      {
        id: 'two',
        questions: [
          {
            id: 'q3',
            type: 'single',
            title: 'Q3',
            required: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
        ],
      },
    ],
  };
}

describe('createSurvey state and navigation', () => {
  test('initial state shape, progress and subscription', () => {
    const def = navigationDef();
    const survey = createSurvey(def, { hidden: { src: 'web' } });
    const state = survey.getState();
    expect(state.status).toBe('in-progress');
    expect(state.page).toEqual({ sections: ['one'], questions: ['q1', 'q2'] });
    expect(state.answers).toEqual({});
    expect(state.hidden).toEqual({});
    expect(state.errors).toEqual({});
    expect(state.progress).toEqual({ currentPage: 1, totalPages: 2, answered: 0, total: 3 });
    expect(state.canGoBack).toBe(false);
    expect(state.isLastPage).toBe(false);

    const seen: string[] = [];
    const unsubscribe = survey.subscribe((next) => seen.push(next.status));
    survey.setAnswer('q1', 'yes');
    expect(seen).toHaveLength(1);
    unsubscribe();
    survey.setAnswer('q2', 'hello');
    expect(seen).toHaveLength(1);
    expect(survey.getState().answers).toEqual({ q1: 'yes', q2: 'hello' });
  });

  test('next validates the page, errors clear on setAnswer, and events fire in order', () => {
    const def = navigationDef();
    const survey = createSurvey(def);
    const log: unknown[] = [];
    survey.on('answer-committed', (event: AnswerCommittedEvent) => log.push({ type: 'answer-committed', ...event }));
    survey.on('step-changed', (event: StepChangedEvent) => log.push({ type: 'step-changed', ...event }));

    survey.next();
    expect(log).toEqual([]);
    const errors = survey.getState().errors;
    expect(Object.keys(errors)).toEqual(['q1']);
    expect(errors.q1?.map((issue) => [issue.code, issue.path])).toEqual([
      ['submission/missing-required', '/answers/q1'],
    ]);
    expect(survey.getState().page).toEqual({ sections: ['one'], questions: ['q1', 'q2'] });

    const erroredState = survey.getState();
    survey.setAnswer('unknown', 'x');
    survey.setAnswer('q1.other', 'x');
    expect(survey.getState()).toBe(erroredState);

    survey.setAnswer('q1', 'yes');
    expect(survey.getState().errors).toEqual({});
    expect(survey.getState().progress).toEqual({ currentPage: 1, totalPages: 2, answered: 1, total: 3 });
    survey.setAnswer('q2', 'hello');
    survey.next();
    expect(log).toEqual([
      { type: 'answer-committed', id: 'q1', value: 'yes' },
      { type: 'answer-committed', id: 'q2', value: 'hello' },
      { type: 'step-changed', from: 0, to: 1, direction: 'next' },
    ]);
    expect(survey.getState().page).toEqual({ sections: ['two'], questions: ['q3'] });
    expect(survey.getState().progress).toEqual({ currentPage: 2, totalPages: 2, answered: 2, total: 3 });
    expect(survey.getState().canGoBack).toBe(true);
    expect(survey.getState().isLastPage).toBe(true);

    log.length = 0;
    survey.next();
    expect(log).toEqual([]);
    expect(survey.getState().errors.q3?.[0]?.code).toBe('submission/missing-required');

    survey.setAnswer('q3', 'a');
    survey.next();
    expect(log).toEqual([
      { type: 'answer-committed', id: 'q3', value: 'a' },
      { type: 'step-changed', from: 1, to: 2, direction: 'next' },
    ]);
    expect(survey.getState().status).toBe('complete');
    expect(survey.getState().canGoBack).toBe(false);
    expect(survey.getState().isLastPage).toBe(true);

    log.length = 0;
    survey.next();
    survey.back();
    expect(log).toEqual([]);
  });

  test('back commits changed answers and emits step-changed', () => {
    const def = navigationDef();
    const survey = createSurvey(def, { answers: { q1: 'yes' } });
    const log: unknown[] = [];
    survey.on('answer-committed', (event) => log.push({ type: 'answer-committed', id: event.id, value: event.value }));
    survey.on('step-changed', (event) => log.push({ type: 'step-changed', ...event }));
    survey.next();
    log.length = 0;
    survey.setAnswer('q3', 'b');
    survey.back();
    expect(log).toEqual([
      { type: 'answer-committed', id: 'q3', value: 'b' },
      { type: 'step-changed', from: 1, to: 0, direction: 'back' },
    ]);
    expect(survey.getState().page.sections).toEqual(['one']);
    expect(survey.getState().answers).toEqual({ q1: 'yes', q3: 'b' });
    expect(survey.getState().status).toBe('in-progress');
  });

  test('cleared answers emit null on the next commit', () => {
    const def = navigationDef();
    const survey = createSurvey(def, { answers: { q1: 'yes', q2: 'hello' } });
    const log: unknown[] = [];
    survey.on('answer-committed', (event) => log.push(event));
    survey.setAnswer('q2', '');
    survey.next();
    expect(log).toEqual([{ id: 'q2', value: null }]);
  });
});

function chainDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'chain',
    title: 'Chain',
    pagination: 'section',
    sections: [
      {
        id: 's1',
        questions: [
          {
            id: 'root',
            type: 'single',
            title: 'Root',
            required: true,
            options: [
              { value: 'go_a', label: 'Go A' },
              { value: 'go_b', label: 'Go B' },
            ],
          },
        ],
      },
      {
        id: 's2',
        visibleIf: { q: 'root', eq: 'go_a' },
        questions: [
          {
            id: 'branch',
            type: 'single',
            title: 'Branch',
            required: true,
            options: [
              { value: 'deep', label: 'Deep' },
              { value: 'shallow', label: 'Shallow' },
            ],
          },
        ],
      },
      {
        id: 's3',
        visibleIf: { q: 'branch', eq: 'deep' },
        questions: [{ id: 'leaf', type: 'text', title: 'Leaf' }],
      },
      { id: 's4', questions: [{ id: 'final', type: 'text', title: 'Final' }] },
    ],
  };
}

describe('Q3 clearing chains and two-level branches', () => {
  test('two-level hidden answers stay in state, drop from submission and cannot be re-added', () => {
    const def = chainDef();
    const survey = createSurvey(def);
    survey.setAnswer('root', 'go_a');
    survey.next();
    survey.setAnswer('branch', 'deep');
    survey.next();
    survey.setAnswer('leaf', 'leaf-answer');
    survey.back();
    survey.setAnswer('branch', 'shallow');
    survey.next();
    survey.back();
    survey.back();
    survey.setAnswer('root', 'go_b');

    expect(survey.getState().page.sections).toEqual(['s1']);
    expect(survey.getState().answers).toEqual({
      root: 'go_b',
      branch: 'shallow',
      leaf: 'leaf-answer',
    });
    expect(survey.getState().progress.total).toBe(2);

    const base = survey.toSubmission('sha256:abc');
    expect(base.answers).toEqual({ root: 'go_b' });
    expect(validateSubmission(def, base).ok).toBe(true);

    const tampered = {
      ...base,
      answers: { ...base.answers, branch: 'shallow', leaf: 'leaf-answer' },
    };
    const result = validateSubmission(def, tampered);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((issue) => [issue.code, issue.path])).toEqual([
        ['submission/hidden-answer', '/answers/branch'],
        ['submission/hidden-answer', '/answers/leaf'],
      ]);
    }

    survey.setAnswer('root', 'go_a');
    expect(survey.getState().answers.branch).toBe('shallow');
    survey.next();
    expect(survey.getState().page.sections).toEqual(['s2']);
  });
});

function mutationDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'mut',
    title: 'Mutation',
    sections: [
      {
        id: 's',
        questions: [
          { id: 'info', type: 'info', title: 'Info' },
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
              { value: 'none', label: 'None', exclusive: true },
            ],
          },
          { id: 'text', type: 'text', title: 'Text' },
          {
            id: 'hidden_q',
            type: 'single',
            title: 'Hidden',
            options: [{ value: 'a', label: 'A' }],
            visibleIf: { q: 'single', eq: 'b' },
          },
        ],
      },
    ],
  };
}

describe('setAnswer mutation rules', () => {
  test('unknown, hidden, info and invalid other keys are no-ops', () => {
    const survey = createSurvey(mutationDef());
    const initial = survey.getState();
    expect(initial.page.questions).toContain('info');
    for (const [id, value] of [
      ['ghost', 'x'],
      ['info', 'x'],
      ['hidden_q', 'a'],
      ['single.other', 'text'],
    ] as const) {
      survey.setAnswer(id, value);
      expect(survey.getState()).toBe(initial);
    }
    survey.setAnswer('single', 'a');
    const afterSingle = survey.getState();
    survey.setAnswer('single.other', 'text');
    expect(survey.getState()).toBe(afterSingle);
  });

  test('single Other selection and deselection updates other text immediately', () => {
    const survey = createSurvey(mutationDef());
    survey.setAnswer('single', 'other');
    survey.setAnswer('single.other', '  hi  ');
    expect(survey.getState().answers).toEqual({ single: 'other', 'single.other': 'hi' });
    survey.setAnswer('single', 'a');
    expect(survey.getState().answers).toEqual({ single: 'a' });
    survey.setAnswer('single', 'other');
    survey.setAnswer('single.other', '   ');
    expect(survey.getState().answers).toEqual({ single: 'other' });
    survey.setAnswer('single', '');
    expect(survey.getState().answers).toEqual({});
  });

  test('multi exclusive options, other text and clearing', () => {
    const survey = createSurvey(mutationDef());
    survey.setAnswer('multi', ['a', 'b']);
    expect(survey.getState().answers.multi).toEqual(['a', 'b']);
    survey.setAnswer('multi', ['a', 'other']);
    survey.setAnswer('multi.other', '  text  ');
    expect(survey.getState().answers).toEqual({ multi: ['a', 'other'], 'multi.other': 'text' });
    survey.setAnswer('multi', ['a']);
    expect(survey.getState().answers).toEqual({ multi: ['a'] });
    survey.setAnswer('multi', ['a', 'none']);
    expect(survey.getState().answers).toEqual({ multi: ['none'] });
    survey.setAnswer('multi', ['none', 'b']);
    expect(survey.getState().answers).toEqual({ multi: ['b'] });
    survey.setAnswer('multi', ['other']);
    survey.setAnswer('multi.other', 'text');
    survey.setAnswer('multi', ['none']);
    expect(survey.getState().answers).toEqual({ multi: ['none'] });
    survey.setAnswer('multi', []);
    expect(survey.getState().answers).toEqual({});
  });

  test('text clearing keeps non-empty whitespace and clear removes empty values', () => {
    const survey = createSurvey(mutationDef());
    survey.setAnswer('text', '   ');
    expect(survey.getState().answers).toEqual({ text: '   ' });
    survey.setAnswer('text', '');
    expect(survey.getState().answers).toEqual({});
  });
});

function shuffleDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'shuffle',
    title: 'Shuffle',
    sections: [
      {
        id: 's',
        questions: [
          {
            id: 'shuffled',
            type: 'multi',
            title: 'Shuffled',
            shuffle: true,
            other: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
              { value: 'c', label: 'C' },
              { value: 'd', label: 'D' },
            ],
          },
          {
            id: 'plain_multi',
            type: 'multi',
            title: 'Plain',
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
            ],
          },
          {
            id: 'single',
            type: 'single',
            title: 'Single',
            options: [
              { value: 's1', label: 'S1' },
              { value: 's2', label: 'S2' },
            ],
          },
          {
            id: 'ranking',
            type: 'ranking',
            title: 'Ranking',
            options: [
              { value: 'r1', label: 'R1' },
              { value: 'r2', label: 'R2' },
            ],
          },
          { id: 'info', type: 'info', title: 'Info' },
        ],
      },
    ],
  };
}

describe('getOptionOrder and seeded shuffle', () => {
  test('shuffle is deterministic per seed, stable for lifetime and independent of answers', () => {
    const def = shuffleDef();
    const first = createSurvey(def, { seed: 123 });
    const second = createSurvey(def, { seed: 123 });
    const order = first.getOptionOrder('shuffled');
    expect(order.toSorted()).toEqual(['a', 'b', 'c', 'd']);
    expect(order).not.toContain('other');
    expect(second.getOptionOrder('shuffled')).toEqual(order);
    expect(first.getOptionOrder('shuffled')).toEqual(order);
    first.setAnswer('shuffled', ['a']);
    first.setAnswer('single', 's2');
    expect(first.getOptionOrder('shuffled')).toEqual(order);

    const third = createSurvey(def, { seed: 124 });
    expect(third.getOptionOrder('shuffled')).not.toEqual(order);

    expect(first.getOptionOrder('plain_multi')).toEqual(['x', 'y']);
    expect(first.getOptionOrder('single')).toEqual(['s1', 's2']);
    expect(first.getOptionOrder('ranking')).toEqual(['r1', 'r2']);
    expect(first.getOptionOrder('info')).toEqual([]);
    expect(first.getOptionOrder('unknown')).toEqual([]);
    const returned = first.getOptionOrder('single');
    returned.push('mutated');
    expect(first.getOptionOrder('single')).toEqual(['s1', 's2']);
  });

  test('without a seed the order is a stable permutation for the survey lifetime', () => {
    const survey = createSurvey(shuffleDef());
    const first = survey.getOptionOrder('shuffled');
    expect(first.toSorted()).toEqual(['a', 'b', 'c', 'd']);
    expect(survey.getOptionOrder('shuffled')).toEqual(first);
  });
});

function metaDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'meta',
    title: 'Meta',
    hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'skin' }],
    sections: [
      {
        id: 's',
        questions: [
          {
            id: 'choice',
            type: 'single',
            title: 'Choice',
            required: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          {
            id: 'multi',
            type: 'multi',
            title: 'Multi',
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
          { id: 'note', type: 'text', title: 'Note' },
        ],
      },
    ],
  };
}

describe('toSubmission meta, prefilled, hidden and outcomes', () => {
  test('prefilled answers merge and snapshot, hidden filters, startToken override, client passthrough', async () => {
    const def = metaDef();
    const survey = createSurvey(def, {
      prefilled: { choice: 'a', multi: ['a'] },
      hidden: { src: 'web', skin: 'dark', ghost: 'x' },
      startToken: 'orig',
    });
    expect(survey.getState().answers).toEqual({ choice: 'a', multi: ['a'] });
    expect(survey.getState().hidden).toEqual({ src: 'web', skin: 'dark' });
    expect(survey.getState().progress.answered).toBe(2);

    survey.setAnswer('choice', 'b');
    survey.setAnswer('multi', ['b']);
    const overridden = survey.toSubmission('sha256:hash', {
      client: { screen: 12 },
      startToken: 'override',
    });
    expect(overridden).toEqual({
      schemaVersion: 1,
      surveyId: 'meta',
      definitionHash: 'sha256:hash',
      answers: { choice: 'b', multi: ['b'] },
      hidden: { src: 'web', skin: 'dark' },
      meta: {
        outcome: 'complete',
        prefilled: { choice: 'a', multi: ['a'] },
        startToken: 'override',
        client: { screen: 12 },
      },
    });
    const usingStored = survey.toSubmission('sha256:hash');
    expect(usingStored.meta.startToken).toBe('orig');
    expect(usingStored.meta.client).toEqual({});
    expect(validateSubmission(def, usingStored).ok).toBe(true);

    survey.setAnswer('choice', '');
    const cleared = survey.toSubmission('sha256:hash');
    expect(cleared.answers).toEqual({ multi: ['b'] });
    expect(cleared.meta.prefilled).toEqual({ choice: 'a', multi: ['a'] });

    const big = survey.toSubmission('sha256:hash', { client: { x: 'a'.repeat(5000) } });
    expect(big.meta.client).toEqual({ x: 'a'.repeat(5000) });
    const rejected = validateSubmission(def, big);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) {
      expect(rejected.issues.map((issue) => [issue.code, issue.path])).toContainEqual([
        'submission/client-too-large',
        '/meta/client',
      ]);
    }
  });

  test('prefill option alias also seeds answers and metadata', () => {
    const def = metaDef();
    const survey = createSurvey(def, { prefill: { choice: 'a' } });
    expect(survey.getState().answers).toEqual({ choice: 'a' });
    expect(survey.toSubmission('sha256:hash').meta.prefilled).toEqual({ choice: 'a' });
  });

  test('disallowed hidden values are dropped from state, visibility and submission', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'hidden-allowlist',
      title: 'Hidden allowlist',
      hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'skin' }],
      sections: [
        {
          id: 's',
          questions: [
            { id: 'always', type: 'text', title: 'Always' },
            {
              id: 'when_src',
              type: 'text',
              title: 'When src',
              visibleIf: { q: 'hidden.src', answered: true },
            },
            {
              id: 'when_no_src',
              type: 'text',
              title: 'When no src',
              visibleIf: { not: { q: 'hidden.src', answered: true } },
            },
            {
              id: 'when_skin',
              type: 'text',
              title: 'When skin',
              visibleIf: { q: 'hidden.skin', answered: true },
            },
          ],
        },
      ],
    };

    const disallowed = createSurvey(def, { hidden: { src: 'bogus', skin: 'dark', ghost: 'x' } });
    expect(disallowed.getState().hidden).toEqual({ skin: 'dark' });
    expect(disallowed.getState().page.questions).toEqual(['always', 'when_no_src', 'when_skin']);
    expect(disallowed.toSubmission('sha256:hash').hidden).toEqual({ skin: 'dark' });

    const allowed = createSurvey(def, { hidden: { src: 'web', skin: 'light' } });
    expect(allowed.getState().hidden).toEqual({ src: 'web', skin: 'light' });
    expect(allowed.getState().page.questions).toEqual(['always', 'when_src', 'when_skin']);
    expect(allowed.toSubmission('sha256:hash').hidden).toEqual({ src: 'web', skin: 'light' });
  });

  test('screen-out outcome and completion outcome', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'outcome',
      title: 'Outcome',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'q',
              type: 'single',
              title: 'Q',
              required: true,
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
          ],
          next: [{ if: { q: 'q', eq: 'b' }, end: 'screen-out' }],
        },
      ],
    };
    const screenOut = createSurvey(def);
    screenOut.setAnswer('q', 'b');
    screenOut.next();
    expect(screenOut.getState().status).toBe('screen-out');
    expect(screenOut.toSubmission('sha256:abc').meta.outcome).toBe('screen-out');

    const complete = createSurvey(def);
    complete.setAnswer('q', 'a');
    complete.next();
    expect(complete.getState().status).toBe('complete');
    expect(complete.toSubmission('sha256:abc').meta.outcome).toBe('complete');
  });

  test('no pages completes immediately and info counts in pages but not progress', () => {
    const noPagesDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'no-pages',
      title: 'No pages',
      sections: [
        {
          id: 'skipped',
          visibleIf: { q: 'hidden.src', eq: 'yes' },
          questions: [{ id: 'q', type: 'text', title: 'Q' }],
        },
      ],
    };
    const noPages = createSurvey(noPagesDef, { hidden: {} });
    expect(noPages.getState()).toEqual({
      status: 'complete',
      page: { sections: [], questions: [] },
      answers: {},
      hidden: {},
      errors: {},
      progress: { currentPage: 0, totalPages: 0, answered: 0, total: 0 },
      canGoBack: false,
      isLastPage: true,
    });
    noPages.next();
    noPages.back();
    expect(noPages.getState().status).toBe('complete');

    const infoDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'info-only',
      title: 'Info only',
      pagination: 'question',
      sections: [{ id: 's', questions: [{ id: 'intro', type: 'info', title: 'Intro' }] }],
    };
    const infoSurvey = createSurvey(infoDef);
    expect(infoSurvey.getState().progress).toEqual({
      currentPage: 1,
      totalPages: 1,
      answered: 0,
      total: 0,
    });
    const steps: StepChangedEvent[] = [];
    infoSurvey.on('step-changed', (event) => steps.push(event));
    infoSurvey.next();
    expect(steps).toEqual([{ from: 0, to: 1, direction: 'next' }]);
    expect(infoSurvey.getState().status).toBe('complete');
  });
});

describe('createSurvey custom types', () => {
  test('duplicate supplied types throw TypeError and custom validation participates in next', () => {
    const custom = defineQuestionType({
      type: 'custom',
      validate: (value) => (value === 'ok' ? null : ['bad']),
    });
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'custom-state',
      title: 'Custom',
      sections: [
        {
          id: 's',
          questions: [{ id: 'c', type: 'custom', title: 'C', required: true } as unknown as Question],
        },
      ],
    };
    expect(() => createSurvey(def, { types: [custom, custom] })).toThrow(TypeError);
    const survey = createSurvey(def, { types: [custom] });
    survey.setAnswer('c', 'bad');
    survey.next();
    expect(survey.getState().status).toBe('in-progress');
    expect(survey.getState().errors.c?.some((issue) => issue.code === 'submission/invalid-value')).toBe(true);
    survey.setAnswer('c', 'ok');
    survey.next();
    expect(survey.getState().status).toBe('complete');
    const submission = survey.toSubmission('sha256:abc');
    expect(validateSubmission(def, submission, { types: [custom] }).ok).toBe(true);
  });
});

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.getOwnPropertyNames(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function exclusiveDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'excl',
    title: 'Exclusive',
    sections: [
      {
        id: 's',
        questions: [
          {
            id: 'multi',
            type: 'multi',
            title: 'Multi',
            options: [
              { value: 'a', label: 'A' },
              { value: 'none', label: 'None', exclusive: true },
              { value: 'dk', label: 'DK', exclusive: true },
            ],
          },
        ],
      },
    ],
  };
}

describe('state review-round fixes', () => {
  test('setAnswer can switch between two exclusive multi options', () => {
    const survey = createSurvey(exclusiveDef());
    survey.setAnswer('multi', ['none']);
    expect(survey.getState().answers.multi).toEqual(['none']);
    survey.setAnswer('multi', ['none', 'dk']);
    expect(survey.getState().answers.multi).toEqual(['dk']);
    survey.setAnswer('multi', ['dk', 'none']);
    expect(survey.getState().answers.multi).toEqual(['none']);
    survey.setAnswer('multi', ['none', 'a']);
    expect(survey.getState().answers.multi).toEqual(['a']);
    survey.setAnswer('multi', ['none', 'dk']);
    expect(survey.getState().answers.multi).toEqual(['none']);
  });

  test('re-entrant next and setAnswer from answer-committed listeners are ignored', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'reentrant',
      title: 'Reentrant',
      pagination: 'section',
      sections: [
        {
          id: 'p0',
          questions: [
            {
              id: 'q0',
              type: 'single',
              title: 'Q0',
              required: true,
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
          ],
        },
        {
          id: 'p1',
          questions: [
            {
              id: 'q1',
              type: 'single',
              title: 'Q1',
              required: true,
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
          ],
        },
        { id: 'p2', questions: [{ id: 'q2', type: 'text', title: 'Q2' }] },
      ],
    };
    const survey = createSurvey(def, { answers: { q0: 'a' } });
    survey.setAnswer('q0', 'b');
    const events: string[] = [];
    survey.on('answer-committed', (event) => {
      events.push(`commit:${event.id}:${String(event.value)}`);
      survey.next();
      survey.setAnswer('q0', '');
    });
    survey.on('step-changed', (event) => events.push(`step:${event.from}->${event.to}`));
    survey.next();
    expect(events).toEqual(['commit:q0:b', 'step:0->1']);
    const afterFirst = survey.getState();
    expect(afterFirst.page.sections).toEqual(['p1']);
    expect(afterFirst.answers).toEqual({ q0: 'b' });
    expect(afterFirst.errors).toEqual({});

    survey.next();
    expect(survey.getState().page.sections).toEqual(['p1']);
    expect(survey.getState().errors.q1?.[0]?.code).toBe('submission/missing-required');
    expect(events).toHaveLength(2);
  });

  test('re-entrant setAnswer inside a subscriber does not double-deliver to other subscribers', () => {
    const def = metaDef();
    const survey = createSurvey(def);
    const seen: string[] = [];
    let triggered = false;
    survey.subscribe((state) => {
      if (!triggered && state.answers.choice === 'a') {
        triggered = true;
        survey.setAnswer('note', 'a@b.co');
      }
    });
    survey.subscribe((state) => seen.push(JSON.stringify(state.answers)));
    survey.setAnswer('choice', 'a');
    expect(seen).toEqual(['{"choice":"a"}', '{"choice":"a","note":"a@b.co"}']);
    expect(survey.getState().answers).toEqual({ choice: 'a', note: 'a@b.co' });
  });

  test('initial undefined answers emit no answer-committed events', () => {
    const def = metaDef();
    const survey = createSurvey(def, { answers: { choice: undefined } });
    const committed: unknown[] = [];
    survey.on('answer-committed', (event) => committed.push(event));
    expect(survey.getState().answers).toEqual({});
    survey.next();
    expect(committed).toEqual([]);
  });

  test('prefilled and initial answer snapshots are deep copies', () => {
    const def = metaDef();
    const prefilled = { multi: ['a'] };
    const answers = { choice: 'a' };
    const survey = createSurvey(def, { prefilled, answers });
    prefilled.multi.push('b');
    answers.choice = 'b';
    expect(survey.getState().answers).toEqual({ choice: 'a', multi: ['a'] });
    expect(survey.toSubmission('sha256:abc').meta.prefilled).toEqual({ multi: ['a'] });
  });

  test('frozen definitions, answers, hidden, prefilled and client run without mutation', () => {
    const def = deepFreeze(metaDef());
    const answers = deepFreeze({ choice: 'a' });
    const hidden = deepFreeze({ src: 'web' });
    const prefilled = deepFreeze({ multi: ['a'] });
    const client = deepFreeze({ screen: 1 });
    const survey = createSurvey(def, { answers, hidden, prefilled, seed: 3 });
    let submission: ReturnType<typeof survey.toSubmission> | undefined;
    expect(() => {
      survey.setAnswer('choice', 'b');
      survey.setAnswer('multi', ['b']);
      survey.next();
      submission = survey.toSubmission('sha256:abc', { client });
    }).not.toThrow();
    expect(submission).toBeDefined();
    if (!submission) return;
    const frozenSubmission = deepFreeze(submission);
    const result = validateSubmission(def, frozenSubmission);
    expect(result.ok).toBe(true);
  });
});

describe('state round 2 fixes', () => {
  const threePage: SurveyDefinition = {
    schemaVersion: 1,
    id: 'round2',
    title: 'Round 2',
    pagination: 'section',
    sections: [
      {
        id: 'p0',
        questions: [
          {
            id: 'q0',
            type: 'single',
            title: 'Q0',
            required: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
        ],
      },
      {
        id: 'p1',
        questions: [
          {
            id: 'q1',
            type: 'single',
            title: 'Q1',
            required: true,
            options: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
        ],
      },
      { id: 'p2', questions: [{ id: 'q2', type: 'text', title: 'Q2' }] },
    ],
  };

  test('subscribers can setAnswer after next(), failed next(), and back()', () => {
    const advance = createSurvey(threePage, { answers: { q0: 'a' } });
    let filled = false;
    advance.subscribe((state) => {
      if (!filled && state.page.sections[0] === 'p1') {
        filled = true;
        advance.setAnswer('q1', 'b');
      }
    });
    advance.next();
    expect(advance.getState().page.sections).toEqual(['p1']);
    expect(advance.getState().answers.q1).toBe('b');
    advance.next();
    expect(advance.getState().page.sections).toEqual(['p2']);

    const failed = createSurvey(threePage);
    let fixed = false;
    failed.subscribe((state) => {
      if (!fixed && Object.keys(state.errors).includes('q0')) {
        fixed = true;
        failed.setAnswer('q0', 'a');
      }
    });
    failed.next();
    expect(failed.getState().errors).toEqual({});
    expect(failed.getState().answers.q0).toBe('a');
    expect(failed.getState().page.sections).toEqual(['p0']);
    failed.next();
    expect(failed.getState().page.sections).toEqual(['p1']);

    const goBack = createSurvey(threePage, { answers: { q0: 'a', q1: 'b' } });
    goBack.next();
    let revised = false;
    goBack.subscribe((state) => {
      if (!revised && state.page.sections[0] === 'p0') {
        revised = true;
        goBack.setAnswer('q0', 'b');
      }
    });
    goBack.back();
    expect(goBack.getState().page.sections).toEqual(['p0']);
    expect(goBack.getState().answers.q0).toBe('b');
  });

  test('subscriber-triggered next() does not bypass page validation', () => {
    const survey = createSurvey(threePage, { answers: { q0: 'a' } });
    let triggered = false;
    survey.subscribe((state) => {
      if (!triggered && state.page.sections[0] === 'p1' && Object.keys(state.errors).length === 0) {
        triggered = true;
        survey.next();
      }
    });
    survey.next();
    expect(survey.getState().page.sections).toEqual(['p1']);
    expect(survey.getState().errors.q1?.[0]?.code).toBe('submission/missing-required');
  });

  test('cloneAnswer never throws on non-JSON or cyclic values and preserves Date', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    let created: ReturnType<typeof createSurvey> | undefined;
    expect(() => {
      created = createSurvey(threePage, { answers: { q0: cyclic } });
    }).not.toThrow();
    const copied = created?.getState().answers.q0 as Record<string, unknown> | undefined;
    expect(copied).toBeDefined();
    expect(copied?.self).toBe(copied);

    const date = new Date('2025-01-01T00:00:00.000Z');
    const withDate = createSurvey(threePage, { answers: { q0: date } });
    expect(withDate.getState().answers.q0).toBeInstanceOf(Date);
    expect(withDate.getState().answers.q0).toBe(date);

    const toJson = createSurvey(threePage, { answers: { q0: 'a' } });
    toJson.next();
    toJson.setAnswer('q1', { toJSON: () => undefined });
    expect(() => toJson.back()).not.toThrow();

    const bigint = createSurvey(threePage, { answers: { q0: 'a' } });
    bigint.next();
    bigint.setAnswer('q1', { n: 1n });
    expect(() => bigint.back()).not.toThrow();
  });

  test('self-triggering subscriber notifications are bounded', () => {
    const survey = createSurvey(threePage);
    let calls = 0;
    survey.subscribe(() => {
      calls += 1;
      survey.setAnswer('q0', calls % 2 === 1 ? 'a' : 'b');
    });
    survey.setAnswer('q0', 'a');
    expect(calls).toBeGreaterThan(0);
    expect(calls).toBeLessThanOrEqual(100);
  });
});

function blockedPageDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'blocked-next',
    title: 'Blocked next',
    pagination: 'section',
    sections: [
      {
        id: 'p1',
        questions: [
          { id: 'intro', type: 'info', title: 'Intro' },
          { id: 'opt_num', type: 'number', title: 'Optional number' },
          { id: 'req_num', type: 'number', title: 'Required number', required: true, min: 1, max: 10 },
          { id: 'req_date', type: 'date', title: 'Required date', required: true },
          {
            id: 'hidden_num',
            type: 'number',
            title: 'Hidden number',
            visibleIf: { q: 'req_num', eq: 9 },
          },
        ],
      },
      {
        id: 'p2',
        questions: [{ id: 'later_num', type: 'number', title: 'Later number' }],
      },
    ],
  };
}

function blockedIssue(code: string, id: string): Issue {
  return { code, severity: 'error', path: `/answers/${id}`, message: code.slice(code.indexOf('/') + 1) };
}

describe('next({ blocked }) page validation', () => {
  test('blocked alone stays on page, notifies subscribers, emits no events and clears on setAnswer', () => {
    const def = blockedPageDef();
    const survey = createSurvey(def, { answers: { req_num: 5, req_date: '2024-02-29' } });
    survey.setAnswer('req_num', 6);
    const snapshots: Array<Record<string, Issue[]>> = [];
    const events: string[] = [];
    survey.subscribe((state) => snapshots.push(state.errors));
    survey.on('answer-committed', (event) => events.push(`commit:${event.id}`));
    survey.on('step-changed', (event) => events.push(`step:${event.from}->${event.to}`));

    const issues = [blockedIssue('submission/wrong-shape', 'opt_num')];
    survey.next({ blocked: { opt_num: issues } });
    issues.push(blockedIssue('submission/out-of-range', 'opt_num'));

    expect(events).toEqual([]);
    expect(survey.getState().page.sections).toEqual(['p1']);
    expect(survey.getState().status).toBe('in-progress');
    expect(survey.getState().errors).toEqual({
      opt_num: [blockedIssue('submission/wrong-shape', 'opt_num')],
    });
    expect(snapshots).toEqual([survey.getState().errors]);

    survey.setAnswer('opt_num', 4);
    expect(survey.getState().errors).toEqual({});
    survey.next();
    expect(survey.getState().page.sections).toEqual(['p2']);
    expect(events).toEqual(['commit:opt_num', 'commit:req_num', 'step:0->1']);
  });

  test('blocked question takes precedence over core validation and combines with sibling page errors', () => {
    const customOffPage = defineQuestionType({
      type: 'offpage_custom',
      validate: () => ['off-page failure'],
    });
    const base = blockedPageDef();
    const def: SurveyDefinition = {
      ...base,
      sections: [
        base.sections[0]!,
        {
          id: 'p2',
          questions: [
            { id: 'later_num', type: 'number', title: 'Later number' },
            {
              id: 'later_custom',
              type: 'offpage_custom',
              title: 'Later custom',
              required: true,
            } as unknown as Question,
          ],
        },
      ],
    };
    const survey = createSurvey(def, {
      types: [customOffPage],
      answers: { req_num: 99, later_custom: 'bad' },
    });
    const events: string[] = [];
    survey.on('step-changed', () => events.push('step'));

    survey.next({
      blocked: {
        opt_num: [blockedIssue('submission/wrong-shape', 'opt_num')],
        req_date: [blockedIssue('submission/invalid-date', 'req_date')],
      },
    });

    expect(events).toEqual([]);
    expect(survey.getState().page.sections).toEqual(['p1']);
    expect(Object.keys(survey.getState().errors)).toEqual(['opt_num', 'req_num', 'req_date']);
    expect(survey.getState().errors.opt_num).toEqual([blockedIssue('submission/wrong-shape', 'opt_num')]);
    expect(survey.getState().errors.req_num?.map((item) => item.code)).toEqual(['submission/out-of-range']);
    expect(survey.getState().errors.req_date).toEqual([blockedIssue('submission/invalid-date', 'req_date')]);
  });

  test('blocked id off-page is ignored', () => {
    const def = blockedPageDef();
    const survey = createSurvey(def, { answers: { req_num: 5, req_date: '2024-02-29' } });
    const steps: StepChangedEvent[] = [];
    survey.on('step-changed', (event) => steps.push(event));

    survey.next({
      blocked: {
        later_num: [blockedIssue('submission/wrong-shape', 'later_num')],
      },
    });

    expect(steps).toEqual([{ from: 0, to: 1, direction: 'next' }]);
    expect(survey.getState().page.sections).toEqual(['p2']);
    expect(survey.getState().errors).toEqual({});
  });

  test('blocked hidden, info, unknown, empty and non-array entries are ignored', () => {
    const def = blockedPageDef();
    const survey = createSurvey(def, { answers: { req_num: 5, req_date: '2024-02-29' } });
    const steps: StepChangedEvent[] = [];
    survey.on('step-changed', (event) => steps.push(event));

    survey.next({
      blocked: {
        hidden_num: [blockedIssue('submission/wrong-shape', 'hidden_num')],
        intro: [blockedIssue('submission/wrong-shape', 'intro')],
        ghost: [blockedIssue('submission/wrong-shape', 'ghost')],
        opt_num: [],
        req_num: 'bad' as never,
      },
    });

    expect(steps).toEqual([{ from: 0, to: 1, direction: 'next' }]);
    expect(survey.getState().page.sections).toEqual(['p2']);
    expect(survey.getState().errors).toEqual({});
  });

  test('no blocked, empty options and empty blocked map keep current behavior', () => {
    for (const options of [undefined, {}, { blocked: {} }] as const) {
      const def = blockedPageDef();
      const survey = createSurvey(def);
      survey.next(options);
      expect(survey.getState().page.sections).toEqual(['p1']);
      expect(Object.keys(survey.getState().errors)).toEqual(['req_num', 'req_date']);
      expect(survey.getState().errors.req_num?.[0]?.code).toBe('submission/missing-required');
      expect(survey.getState().errors.req_date?.[0]?.code).toBe('submission/missing-required');

      survey.setAnswer('req_num', 5);
      survey.setAnswer('req_date', '2024-02-29');
      survey.next(options);
      expect(survey.getState().page.sections).toEqual(['p2']);
      expect(survey.getState().errors).toEqual({});
    }
  });
});

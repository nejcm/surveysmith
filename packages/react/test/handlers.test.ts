import { describe, expect, test } from 'bun:test';
import {
  createSurvey,
  type Issue,
  type Question,
  type QuestionDate,
  type QuestionNumber,
  type SurveyDefinition,
} from '@nejcm/surveysmith-core';
import { SV_ATTR } from '../src/index';
import { collectBadInputs } from '../src/dom-effects';
import { createControlHandlers } from '../src/handlers';

type FakeInputInit = {
  type?: string;
  value?: string;
  badInput?: boolean;
};

function FakeSelect(): void {}

function withFakeDomGlobals<T>(run: (makeInput: (init?: FakeInputInit) => HTMLInputElement) => T): T {
  const globals = globalThis as Record<string, unknown>;
  const saved = {
    HTMLInputElement: globals.HTMLInputElement,
    HTMLSelectElement: globals.HTMLSelectElement,
  };

  class FakeInput {
    type: string;
    value: string;
    validity: { badInput: boolean };
    constructor(init: FakeInputInit = {}) {
      this.type = init.type ?? 'text';
      this.value = init.value ?? '';
      this.validity = { badInput: init.badInput ?? false };
    }
  }

  globals.HTMLInputElement = FakeInput;
  globals.HTMLSelectElement = FakeSelect;
  try {
    return run((init) => new FakeInput(init) as unknown as HTMLInputElement);
  } finally {
    if (saved.HTMLInputElement === undefined) delete globals.HTMLInputElement;
    else globals.HTMLInputElement = saved.HTMLInputElement;
    if (saved.HTMLSelectElement === undefined) delete globals.HTMLSelectElement;
    else globals.HTMLSelectElement = saved.HTMLSelectElement;
  }
}

function makeHarness(definition: SurveyDefinition, options?: { initialAnswers?: Record<string, unknown> }) {
  const survey = createSurvey(
    definition,
    options?.initialAnswers === undefined ? undefined : { answers: options.initialAnswers },
  );
  const localErrorsCell: { value: Record<string, Issue[]> | null } = { value: null };
  let clearCount = 0;
  let applyCount = 0;

  const handlers = createControlHandlers({
    survey,
    definition,
    locale: undefined,
    cell: { root: { value: null }, localErrors: localErrorsCell },
    applyAnswer: (action) => {
      applyCount += 1;
      action();
      localErrorsCell.value = null;
    },
    clearDisplayedErrors: () => {
      clearCount += 1;
      localErrorsCell.value = {};
    },
    setRankingStatus: () => {},
    requestFocusId: () => {},
  });

  return {
    survey,
    handlers,
    localErrorsCell,
    getClearCount: () => clearCount,
    getApplyCount: () => applyCount,
  };
}

describe('collectBadInputs', () => {
  const numQuestion: QuestionNumber = { id: 'age', type: 'number', title: 'Age' };
  const dateQuestion: QuestionDate = { id: 'visited', type: 'date', title: 'Visited' };
  const textQuestion: Question = { id: 'note', type: 'text', title: 'Note' };
  const questionById = new Map<string, Question>([
    [numQuestion.id, numQuestion],
    [dateQuestion.id, dateQuestion],
    [textQuestion.id, textQuestion],
  ]);

  test('returns empty object when root is null', () => {
    expect(collectBadInputs(null, questionById)).toEqual({});
  });

  test('collects bad number and date inputs and ignores valid, non-numeric and unknown controls', () => {
    const hosts: Array<{ attrs: Record<string, string>; input: { validity: { badInput: boolean } } }> = [
      {
        attrs: { [SV_ATTR.id]: 'age', [SV_ATTR.type]: 'number' },
        input: { validity: { badInput: true } },
      },
      {
        attrs: { [SV_ATTR.id]: 'visited', [SV_ATTR.type]: 'date' },
        input: { validity: { badInput: true } },
      },
      {
        attrs: { [SV_ATTR.id]: 'note', [SV_ATTR.type]: 'text' },
        input: { validity: { badInput: true } },
      },
      {
        attrs: { [SV_ATTR.id]: 'unknown', [SV_ATTR.type]: 'number' },
        input: { validity: { badInput: true } },
      },
    ];
    const root = {
      querySelectorAll: () =>
        hosts.map((host) => ({
          getAttribute: (name: string) => host.attrs[name] ?? null,
          querySelector: () => host.input,
        })),
    } as unknown as HTMLElement;

    expect(collectBadInputs(root, questionById)).toEqual({
      age: [{ code: 'submission/wrong-shape', severity: 'error', path: '/answers/age', message: 'wrong-shape' }],
      visited: [
        { code: 'submission/invalid-date', severity: 'error', path: '/answers/visited', message: 'invalid-date' },
      ],
    });

    hosts[0]!.input.validity.badInput = false;
    hosts[1]!.input.validity.badInput = false;
    expect(collectBadInputs(root, questionById)).toEqual({});
  });
});

describe('createControlHandlers bad input and input sync', () => {
  const numQuestion: QuestionNumber = { id: 'age', type: 'number', title: 'Age', required: true };
  const dateQuestion: QuestionDate = { id: 'visited', type: 'date', title: 'Visited', required: true };
  const textQuestion: Question = { id: 'note', type: 'text', title: 'Note', required: true };
  const definition: SurveyDefinition = {
    schemaVersion: 1,
    id: 'handlers-bad-input',
    title: 'Handlers bad input',
    sections: [{ id: 's1', questions: [numQuestion, dateQuestion, textQuestion] }],
  };

  test('badInput on number and date clears stale valid answers and clears displayed errors when already empty', () => {
    withFakeDomGlobals((makeInput) => {
      const h = makeHarness(definition, { initialAnswers: { age: 25, visited: '2024-02-29' } });

      h.handlers.controlChange(numQuestion, {
        currentTarget: makeInput({ type: 'number', value: '', badInput: true }),
      });
      expect(h.survey.getState().answers.age).toBeUndefined();

      h.handlers.controlChange(dateQuestion, { currentTarget: makeInput({ type: 'date', value: '', badInput: true }) });
      expect(h.survey.getState().answers.visited).toBeUndefined();

      h.survey.next({
        blocked: {
          age: [{ code: 'submission/wrong-shape', severity: 'error', path: '/answers/age', message: 'wrong-shape' }],
        },
      });
      expect(h.survey.getState().errors.age).toEqual([
        { code: 'submission/wrong-shape', severity: 'error', path: '/answers/age', message: 'wrong-shape' },
      ]);

      h.handlers.controlChange(numQuestion, {
        currentTarget: makeInput({ type: 'number', value: '', badInput: false }),
      });
      expect(h.getClearCount()).toBe(1);
      expect(h.localErrorsCell.value).toEqual({});

      h.handlers.controlChange(numQuestion, { currentTarget: makeInput({ type: 'number', value: '42' }) });
      expect(h.survey.getState().answers.age).toBe(42);
      expect(h.localErrorsCell.value).toBeNull();

      h.handlers.controlChange(dateQuestion, { currentTarget: makeInput({ type: 'date', value: '2024-05-01' }) });
      expect(h.survey.getState().answers.visited).toBe('2024-05-01');
    });
  });

  test('date controlKeyUp ignores unchanged badInput state from core errors and clears once badInput resolves', () => {
    withFakeDomGlobals((makeInput) => {
      const h = makeHarness(definition);
      h.survey.next({
        blocked: {
          visited: [
            { code: 'submission/invalid-date', severity: 'error', path: '/answers/visited', message: 'invalid-date' },
          ],
        },
      });
      expect(h.localErrorsCell.value).toBeNull();

      h.handlers.controlKeyUp(dateQuestion, {
        currentTarget: makeInput({ type: 'date', value: '', badInput: true }),
      });
      expect(h.getClearCount()).toBe(0);
      expect(h.getApplyCount()).toBe(0);

      h.handlers.controlKeyUp(dateQuestion, {
        currentTarget: makeInput({ type: 'date', value: '', badInput: false }),
      });
      expect(h.getClearCount()).toBe(1);
      expect(h.localErrorsCell.value).toEqual({});

      h.handlers.controlKeyUp(dateQuestion, {
        currentTarget: makeInput({ type: 'date', value: '2024-06-15', badInput: false }),
      });
      expect(h.survey.getState().answers.visited).toBe('2024-06-15');
      expect(h.localErrorsCell.value).toBeNull();
    });
  });

  test('text controlInput updates answers and clears displayed core errors when unchanged', () => {
    withFakeDomGlobals((makeInput) => {
      const h = makeHarness(definition);
      h.survey.next();
      expect(Object.keys(h.survey.getState().errors)).toContain('note');

      h.handlers.controlInput(textQuestion, { currentTarget: makeInput({ type: 'text', value: 'hello' }) });
      expect(h.survey.getState().answers.note).toBe('hello');
      expect(h.survey.getState().errors).toEqual({});

      h.survey.next({
        blocked: {
          note: [{ code: 'submission/wrong-shape', severity: 'error', path: '/answers/note', message: 'wrong-shape' }],
        },
      });
      expect(h.localErrorsCell.value).toBeNull();
      expect(Object.keys(h.survey.getState().errors)).toContain('note');

      h.handlers.controlInput(textQuestion, { currentTarget: makeInput({ type: 'text', value: 'hello' }) });
      expect(h.getClearCount()).toBe(1);
      expect(h.localErrorsCell.value).toEqual({});
    });
  });
});

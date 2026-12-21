import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '../src/types.generated';
import type { HiddenValues, Survey } from '../src/types';
import { createSurvey } from '../src/index';
import { openDraft } from '../src/adapter';
import type { DraftStorage } from '../src/adapter';

const KEY = 'surveysmith:draft:draft';

function def(pagination: 'section' | 'question' = 'section'): SurveyDefinition {
  return {
    $schema: 'https://example.com/schema.json',
    schemaVersion: 1,
    id: 'draft',
    title: 'Draft',
    pagination,
    hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'ref' }],
    sections: [
      {
        id: 's1',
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
        id: 's2',
        questions: [
          {
            id: 'q3',
            type: 'multi',
            title: 'Q3',
            shuffle: true,
            options: ['a', 'b', 'c', 'd', 'e', 'f'].map((value) => ({ value, label: value })),
          },
        ],
      },
      { id: 's3', questions: [{ id: 'q4', type: 'text', title: 'Q4' }] },
    ],
  };
}

function memoryStorage(initial?: Record<string, string>) {
  const map = new Map(Object.entries(initial ?? {}));
  const writes: string[] = [];
  const removed: string[] = [];
  const storage: DraftStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      writes.push(value);
      map.set(key, value);
    },
    removeItem: (key) => {
      removed.push(key);
      map.delete(key);
    },
  };
  return { map, writes, removed, storage };
}

function start(
  definition: SurveyDefinition,
  storage: DraftStorage,
  hidden: HiddenValues = {},
  seed?: string | number,
): { survey: Survey; draft: NonNullable<ReturnType<typeof openDraft>> } {
  const draft = openDraft(definition, () => storage, hidden, seed)!;
  const survey = createSurvey(definition, { answers: draft.answers, hidden: draft.hidden, seed: draft.seed });
  draft.resume(survey);
  survey.subscribe(draft.save);
  return { survey, draft };
}

function blockedStorage(): DraftStorage {
  throw new Error('SecurityError');
}

function payload(overrides: Record<string, unknown> = {}, definition = def()): string {
  const fresh = memoryStorage();
  const { survey } = start(definition, fresh.storage, {}, 1);
  survey.setAnswer('q1', 'yes');
  return JSON.stringify({ ...JSON.parse(fresh.map.get(KEY)!), ...overrides });
}

describe('openDraft', () => {
  test('returns null without storage or when storage is unavailable', () => {
    expect(openDraft(def(), undefined, {}, undefined)).toBeNull();
    expect(openDraft(def(), blockedStorage, {}, undefined)).toBeNull();
    const throwing: DraftStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {},
      removeItem: () => {},
    };
    expect(openDraft(def(), () => throwing, {}, undefined)).toBeNull();
  });

  test('empty storage yields no answers, the passed hidden values and a seed', () => {
    const { storage } = memoryStorage();
    const draft = openDraft(def(), () => storage, { src: 'web' }, undefined)!;
    expect(draft.answers).toBeUndefined();
    expect(draft.hidden).toEqual({ src: 'web' });
    expect(typeof draft.seed).toBe('number');
  });

  test('round-trips answers, hidden values, seed and anchor page', () => {
    const memory = memoryStorage();
    const first = start(def(), memory.storage, { src: 'web', ref: 'abc' });
    first.survey.setAnswer('q1', 'yes');
    first.survey.setAnswer('q2', 'hello');
    first.survey.next();
    first.survey.setAnswer('q3', ['b']);
    const order = first.survey.getOptionOrder('q3');
    const stored = JSON.parse(memory.map.get(KEY)!);
    expect(stored).toMatchObject({ v: 1, at: 'q3', hidden: { src: 'web', ref: 'abc' }, seed: first.draft.seed });
    expect(stored.fp).toMatch(/^[0-9a-f]{8}$/);

    const second = start(def(), memory.storage);
    const state = second.survey.getState();
    expect(state.page.questions).toEqual(['q3']);
    expect(state.answers).toEqual({ q1: 'yes', q2: 'hello', q3: ['b'] });
    expect(state.hidden).toEqual({ src: 'web', ref: 'abc' });
    expect(second.survey.getOptionOrder('q3')).toEqual(order);
  });

  test('a changed definition removes the entry', () => {
    const memory = memoryStorage({ [KEY]: payload() });
    const changed = def();
    changed.title = 'Changed';
    const draft = openDraft(changed, () => memory.storage, {}, undefined)!;
    expect(draft.answers).toBeUndefined();
    expect(memory.map.has(KEY)).toBe(false);
  });

  test('a clone with different key order or $schema still matches', () => {
    const memory = memoryStorage({ [KEY]: payload() });
    const { $schema: _schema, ...rest } = def();
    const reordered = Object.fromEntries(Object.entries(rest).toReversed()) as unknown as SurveyDefinition;
    const draft = openDraft(reordered, () => memory.storage, {}, undefined)!;
    expect(draft.answers).toEqual({ q1: 'yes' });
    expect(memory.map.has(KEY)).toBe(true);
  });

  test.each([
    ['version mismatch', () => payload({ v: 2 })],
    ['corrupt JSON', () => '{not json'],
    ['non-object answers', () => payload({ answers: ['q1'] })],
    ['non-object hidden', () => payload({ hidden: 'src' })],
    ['non-string anchor', () => payload({ at: 3 })],
    ['null seed', () => payload({ seed: null })],
    ['non-finite seed', () => payload().replace(/"seed":1/, '"seed":1e500')],
    ['non-object payload', () => '"draft"'],
  ])('%s removes the entry', (_label, make) => {
    const memory = memoryStorage({ [KEY]: make() });
    const draft = openDraft(def(), () => memory.storage, {}, undefined)!;
    expect(draft.answers).toBeUndefined();
    expect(memory.removed).toEqual([KEY]);
  });

  test('hidden conflict discards the draft; non-conflicting keys merge', () => {
    const saved = payload({ hidden: { src: 'web', ref: 'abc' } });
    const conflict = memoryStorage({ [KEY]: saved });
    const discarded = openDraft(def(), () => conflict.storage, { src: 'email' }, undefined)!;
    expect(discarded.answers).toBeUndefined();
    expect(discarded.hidden).toEqual({ src: 'email' });
    expect(conflict.map.has(KEY)).toBe(false);

    const added = memoryStorage({ [KEY]: payload({ hidden: { src: 'web' } }) });
    expect(openDraft(def(), () => added.storage, { ref: 'abc' }, undefined)!.hidden).toEqual({
      src: 'web',
      ref: 'abc',
    });

    const merge = memoryStorage({ [KEY]: saved });
    const merged = openDraft(def(), () => merge.storage, { src: 'web' }, undefined)!;
    expect(merged.answers).toEqual({ q1: 'yes' });
    expect(merged.hidden).toEqual({ src: 'web', ref: 'abc' });
  });

  test('seed precedence: explicit, then saved, then random', () => {
    const memory = memoryStorage({ [KEY]: payload({ seed: 'saved' }) });
    expect(openDraft(def(), () => memory.storage, {}, 'explicit')!.seed).toBe('explicit');
    expect(openDraft(def(), () => memory.storage, {}, undefined)!.seed).toBe('saved');
    expect(typeof openDraft(def(), () => memoryStorage().storage, {}, undefined)!.seed).toBe('number');
  });

  test('a __proto__ key in stored JSON does not pollute', () => {
    const raw = payload().replace('"answers":{', '"answers":{"__proto__":{"polluted":true},');
    const memory = memoryStorage({ [KEY]: raw });
    const { survey } = start(def(), memory.storage);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(survey.getState().answers)).toBe(Object.prototype);
  });
});

describe('Draft.resume', () => {
  test('lands on the anchor page with question pagination', () => {
    const memory = memoryStorage();
    const first = start(def('question'), memory.storage);
    first.survey.setAnswer('q1', 'no');
    first.survey.next();
    first.survey.next();
    expect(first.survey.getState().page.questions).toEqual(['q3']);
    const second = start(def('question'), memory.storage);
    expect(second.survey.getState().page.questions).toEqual(['q3']);
  });

  test('stops at the first invalid page', () => {
    const memory = memoryStorage({ [KEY]: payload({ answers: {}, at: 'q4' }) });
    const { survey } = start(def(), memory.storage);
    const state = survey.getState();
    expect(state.page.questions).toEqual(['q1', 'q2']);
    expect(Object.keys(state.errors)).toEqual(['q1']);
  });

  test('stops on a later invalid page instead of rewinding', () => {
    const required = def('question');
    required.sections[0]!.questions[1]!.required = true;
    const memory = memoryStorage({ [KEY]: payload({ at: 'q4' }, required) });
    const { survey } = start(required, memory.storage);
    const state = survey.getState();
    expect(state.page.questions).toEqual(['q2']);
    expect(Object.keys(state.errors)).toEqual(['q2']);
  });

  test('an anchor missing from the path falls back to page 0', () => {
    const memory = memoryStorage({ [KEY]: payload({ at: 'gone' }) });
    const { survey } = start(def(), memory.storage);
    const state = survey.getState();
    expect(state.page.questions).toEqual(['q1', 'q2']);
    expect(state.status).toBe('in-progress');
    expect(state.errors).toEqual({});
  });

  test('never reaches terminal status', () => {
    const memory = memoryStorage({ [KEY]: payload({ at: 'q4' }) });
    const { survey } = start(def(), memory.storage);
    const state = survey.getState();
    expect(state.page.questions).toEqual(['q4']);
    expect(state.isLastPage).toBe(true);
    expect(state.status).toBe('in-progress');
  });
});

describe('Draft.save and clear', () => {
  test('a restored draft is not rewritten until it changes', () => {
    const memory = memoryStorage({ [KEY]: payload({ at: 'q1' }) });
    const { survey, draft } = start(def(), memory.storage);
    draft.save(survey.getState());
    expect(memory.writes).toHaveLength(0);
  });

  test('skips unchanged writes and terminal status', () => {
    const memory = memoryStorage();
    const { survey, draft } = start(def(), memory.storage);
    survey.setAnswer('q1', 'yes');
    draft.save(survey.getState());
    expect(memory.writes).toHaveLength(1);
    survey.next();
    survey.next();
    const lastInProgress = memory.map.get(KEY);
    expect(JSON.parse(lastInProgress!).at).toBe('q4');
    survey.next();
    expect(survey.getState().status).toBe('complete');
    expect(memory.map.get(KEY)).toBe(lastInProgress);
  });

  test('a terminal transition without prior edits writes nothing', () => {
    const single: SurveyDefinition = {
      schemaVersion: 1,
      id: 'draft',
      title: 'Draft',
      sections: [{ id: 's1', questions: [{ id: 'q1', type: 'text', title: 'Q1' }] }],
    };
    const memory = memoryStorage();
    const { survey } = start(single, memory.storage);
    survey.next();
    expect(survey.getState().status).toBe('complete');
    expect(memory.writes).toHaveLength(0);
    expect(memory.map.has(KEY)).toBe(false);
  });

  test('swallows setItem failures', () => {
    const storage: DraftStorage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    };
    const { survey } = start(def(), storage);
    expect(() => survey.setAnswer('q1', 'yes')).not.toThrow();
    expect(survey.getState().answers).toEqual({ q1: 'yes' });
  });

  test('clear removes the entry and blocks later saves', () => {
    const memory = memoryStorage();
    const { survey, draft } = start(def(), memory.storage);
    survey.setAnswer('q1', 'yes');
    expect(memory.map.has(KEY)).toBe(true);
    draft.clear();
    expect(memory.map.has(KEY)).toBe(false);
    survey.setAnswer('q2', 'late');
    expect(memory.map.has(KEY)).toBe(false);
  });
});

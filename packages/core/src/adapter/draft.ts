import { canonicalJson } from '../hash.js';
import { isPlainObject, ownProp } from '../record.js';
import type { SurveyDefinition } from '../types.generated.js';
import type { Answers, HiddenValues, State, Survey } from '../types.js';

export type DraftStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type Draft = {
  answers: Answers | undefined;
  hidden: HiddenValues;
  seed: string | number;
  resume(survey: Survey): void;
  save(state: State): void;
  clear(): void;
};

type Payload = { v: 1; fp: string; answers: Answers; hidden: HiddenValues; seed: string | number; at: string };

function fingerprint(def: SurveyDefinition): string {
  const text = canonicalJson(def, true);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function parsePayload(raw: string, fp: string): Payload | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(value)) return null;
  const { v, answers, hidden, seed, at } = value;
  const validSeed = typeof seed === 'string' || (typeof seed === 'number' && Number.isFinite(seed));
  if (v !== 1 || value.fp !== fp || !isPlainObject(answers) || !isPlainObject(hidden)) return null;
  if (typeof at !== 'string' || !validSeed) return null;
  return value as Payload;
}

function hiddenConflict(saved: HiddenValues, current: HiddenValues): boolean {
  return Object.keys(current).some((key) => {
    const previous = ownProp(saved, key);
    return previous !== undefined && previous !== current[key];
  });
}

export function openDraft(
  def: SurveyDefinition,
  storage: (() => DraftStorage) | undefined,
  hidden: HiddenValues,
  seed: string | number | undefined,
): Draft | null {
  if (!storage) return null;
  const key = `surveysmith:draft:${def.id}`;
  const fp = fingerprint(def);
  let store: DraftStorage;
  let raw: string | null;
  try {
    store = storage();
    raw = store.getItem(key);
  } catch {
    return null;
  }
  let saved = raw === null ? null : parsePayload(raw, fp);
  if (saved && hiddenConflict(saved.hidden, hidden)) saved = null;
  if (raw !== null && !saved) {
    try {
      store.removeItem(key);
    } catch {}
  }
  let lastWritten = saved ? raw : null;
  let cleared = false;
  const draftSeed = seed ?? saved?.seed ?? Math.random();

  return {
    answers: saved?.answers,
    hidden: saved ? { ...saved.hidden, ...hidden } : hidden,
    seed: draftSeed,
    resume(survey) {
      if (!saved) return;
      const anchor = saved.at;
      let state = survey.getState();
      while (
        !state.page.questions.includes(anchor) &&
        !state.isLastPage &&
        state.status === 'in-progress' &&
        Object.keys(state.errors).length === 0
      ) {
        survey.next();
        state = survey.getState();
      }
      if (state.page.questions.includes(anchor) || Object.keys(state.errors).length > 0) return;
      while (state.canGoBack) {
        survey.back();
        state = survey.getState();
      }
    },
    // shortcut: synchronous write per state change, debounce if profiling shows input jank
    save(state) {
      if (cleared || state.status !== 'in-progress') return;
      try {
        const payload: Payload = {
          v: 1,
          fp,
          answers: state.answers,
          hidden: state.hidden,
          seed: draftSeed,
          at: state.page.questions[0] ?? '',
        };
        const text = JSON.stringify(payload);
        if (text === lastWritten) return;
        store.setItem(key, text);
        lastWritten = text;
      } catch {}
    },
    clear() {
      cleared = true;
      try {
        store.removeItem(key);
      } catch {}
    },
  };
}

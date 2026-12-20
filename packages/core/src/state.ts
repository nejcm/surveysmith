import type { Question, SurveyDefinition } from './types.generated.js';
import type {
  AnswerCommittedEvent,
  Answers,
  Issue,
  NextOptions,
  QuestionType,
  State,
  StepChangedEvent,
  Submission,
  SubmissionMeta,
  Survey,
  SurveyEventMap,
  SurveyOptions,
  SurveyStatus,
  ToSubmissionOptions,
} from './types.js';
import { declaredHidden, deleteKey, isPlainObject, ownProp, setOwn } from './record.js';
import {
  defaultIsEmpty,
  findCustomType,
  isOtherEnabled,
  questionAnswerState,
  type AnswerLookupContext,
} from './answer-state.js';
import { validateQuestionValue, validateRequiredAnswer } from './answers.js';
import { buildTypeRegistry } from './question-types.js';
import { cutPages, resolvePath } from './path.js';
import { indexDefinition, type DefinitionIndex } from './references.js';
import { buildVisibleAnswers } from './submission.js';

function cloneAnswer(value: unknown, seen = new WeakMap<object, unknown>()): unknown {
  if (value === null || typeof value !== 'object') return value;
  const prior = seen.get(value);
  if (prior !== undefined) return prior;
  try {
    if (Array.isArray(value)) {
      const out: unknown[] = [];
      seen.set(value, out);
      for (let index = 0; index < value.length; index += 1) {
        out.push(cloneAnswer(ownProp(value, String(index)), seen));
      }
      return out;
    }
    if (!isPlainObject(value)) return value;
    const out: Record<string, unknown> = {};
    seen.set(value, out);
    for (const key of Object.keys(value)) {
      const item = ownProp(value, key);
      if (item !== undefined) setOwn(out, key, cloneAnswer(item, seen));
    }
    return out;
  } catch {
    return value;
  }
}

function copyMap(source: Answers | undefined, deep = false): Answers {
  const out: Answers = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of Object.keys(source)) {
    const value = ownProp(source, key);
    if (value !== undefined) setOwn(out, key, deep ? cloneAnswer(value) : value);
  }
  return out;
}

function seededShuffle(values: string[], seed: string | number, questionId: string): string[] {
  const key = `${String(seed)}:${questionId}`;
  let state = 2166136261;
  for (let index = 0; index < key.length; index += 1) {
    state = Math.imul(state ^ key.charCodeAt(index), 16777619);
  }
  const out = [...values];
  for (let index = out.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swapIndex = (state >>> 16) % (index + 1);
    const current = out[index]!;
    out[index] = out[swapIndex]!;
    out[swapIndex] = current;
  }
  return out;
}

function sameAnswer(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null) return false;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}

function isClearValue(question: Question, value: unknown, types: readonly QuestionType[] | undefined): boolean {
  if (value === undefined || value === null) return true;
  const type = question.type;
  if (type === 'single' || type === 'text' || type === 'longtext') return value === '';
  if (type === 'multi') return Array.isArray(value) && value.length === 0;
  if (type === 'grid') return isPlainObject(value) && Object.keys(value).length === 0;
  const custom = findCustomType(question, types);
  return custom ? (custom.isEmpty ? custom.isEmpty(value) : defaultIsEmpty(value)) : defaultIsEmpty(value);
}

function applyBaseAnswer(
  question: Question,
  id: string,
  value: unknown,
  currentAnswers: Answers,
  target: Answers,
  types: readonly QuestionType[] | undefined,
): void {
  const otherKey = `${id}.other`;
  if (isClearValue(question, value, types)) {
    deleteKey(target, id);
    deleteKey(target, otherKey);
    return;
  }
  if (question.type === 'single') {
    setOwn(target, id, value);
    if (value !== 'other' || !isOtherEnabled(question)) deleteKey(target, otherKey);
    return;
  }
  if (question.type === 'multi') {
    if (!Array.isArray(value)) {
      setOwn(target, id, value);
      deleteKey(target, otherKey);
      return;
    }
    const exclusiveValues = new Set(
      question.options.filter((option) => option.exclusive === true).map((option) => option.value),
    );
    const currentRaw = ownProp(currentAnswers, id);
    const currentValues = Array.isArray(currentRaw) ? currentRaw : [];
    const chosen = value.find((item) => typeof item === 'string' && exclusiveValues.has(item));
    const fresh = value.find(
      (item) => typeof item === 'string' && exclusiveValues.has(item) && !currentValues.includes(item),
    );
    if (
      fresh !== undefined ||
      (chosen !== undefined && value.every((item) => typeof item === 'string' && exclusiveValues.has(item)))
    ) {
      setOwn(target, id, [fresh ?? chosen]);
      deleteKey(target, otherKey);
      return;
    }
    const result: unknown[] = [];
    for (const item of value) {
      if (typeof item === 'string' && exclusiveValues.has(item)) continue;
      if (!result.includes(item)) result.push(item);
    }
    if (result.length === 0) {
      deleteKey(target, id);
      deleteKey(target, otherKey);
      return;
    }
    setOwn(target, id, result);
    if (!(isOtherEnabled(question) && result.includes('other'))) deleteKey(target, otherKey);
    return;
  }
  setOwn(target, id, value);
}

function selectsOther(question: Question, answers: Answers): boolean {
  const raw = ownProp(answers, question.id);
  if (question.type === 'single') return raw === 'other';
  if (question.type === 'multi') return Array.isArray(raw) && raw.includes('other');
  return false;
}

export function createSurvey(def: SurveyDefinition, options: SurveyOptions = {}): Survey {
  const suppliedTypes = options.types;
  buildTypeRegistry(suppliedTypes ?? []);
  const index: DefinitionIndex = indexDefinition(def);
  const seed = options.seed === undefined ? Math.random() : options.seed;
  const shuffledOrders = new Map<string, string[]>();
  for (const entry of index.questionsById.values()) {
    const question = entry.question;
    if (question.type === 'multi' && question.shuffle === true) {
      const values = question.options
        .map((option) => option.value)
        .filter((value) => !(isOtherEnabled(question) && value === 'other'));
      shuffledOrders.set(question.id, seededShuffle(values, seed, question.id));
    }
  }

  const prefilledInput = copyMap({ ...options.prefill, ...options.prefilled }, true);
  let answers = { ...prefilledInput, ...copyMap(options.answers, true) };
  let hidden = declaredHidden(def, options.hidden);
  const startToken = options.startToken;
  let path = resolvePath(def, answers, hidden, suppliedTypes);
  let pages = cutPages(def, path);
  let activeIndex = 0;
  let status: SurveyStatus = pages.length === 0 ? path.end : 'in-progress';
  let errors: Record<string, Issue[]> = {};
  const committed = new Map<string, unknown>();
  for (const key of Object.keys(answers)) {
    const value = ownProp(answers, key);
    if (value !== undefined) committed.set(key, cloneAnswer(value));
  }
  const subscribers = new Set<(state: State) => void>();
  const eventListeners: { [K in keyof SurveyEventMap]: Set<(payload: SurveyEventMap[K]) => void> } = {
    'step-changed': new Set(),
    'answer-committed': new Set(),
  };
  const context: AnswerLookupContext = { def, hidden, types: suppliedTypes };

  function buildState(): State {
    const totalPages = pages.length;
    const currentIndex = totalPages === 0 ? 0 : Math.min(activeIndex, totalPages - 1);
    const page = pages[currentIndex] ?? { sections: [], questions: [] };
    let total = 0;
    let answered = 0;
    for (const entry of index.questionsById.values()) {
      const question = entry.question;
      if (question.type === 'info' || !path.visible.has(question.id)) continue;
      total += 1;
      if (questionAnswerState(question, answers, context).answered) answered += 1;
    }
    return {
      status,
      page,
      answers,
      hidden,
      errors,
      progress: { currentPage: totalPages === 0 ? 0 : currentIndex + 1, totalPages, answered, total },
      canGoBack: currentIndex > 0 && status === 'in-progress',
      isLastPage: totalPages === 0 || currentIndex === totalPages - 1,
    };
  }

  let state = buildState();
  let notifying = false;
  let notifyAgain = false;
  let transitioning = false;

  function notify(): void {
    if (notifying) {
      notifyAgain = true;
      return;
    }
    notifying = true;
    try {
      let passes = 0;
      do {
        notifyAgain = false;
        const snapshot = state;
        for (const listener of Array.from(subscribers)) listener(snapshot);
        passes += 1;
      } while (notifyAgain && passes < 100);
    } finally {
      notifying = false;
    }
  }

  function emit<E extends keyof SurveyEventMap>(event: E, payload: SurveyEventMap[E]): void {
    for (const listener of Array.from(eventListeners[event])) listener(payload);
  }

  function refreshPath(): void {
    path = resolvePath(def, answers, hidden, suppliedTypes);
    pages = cutPages(def, path);
    if (pages.length === 0) activeIndex = 0;
    else activeIndex = Math.min(activeIndex, pages.length - 1);
    if (status === 'in-progress' && pages.length === 0) status = path.end;
  }

  function commitLeavingPage(questions: string[]): void {
    for (const questionId of questions) {
      const entry = index.questionsById.get(questionId);
      if (!entry || entry.question.type === 'info') continue;
      const keys = [questionId];
      if (isOtherEnabled(entry.question)) keys.push(`${questionId}.other`);
      for (const key of keys) {
        const present = Object.hasOwn(answers, key) && answers[key] !== undefined;
        const current = present ? answers[key] : undefined;
        const had = committed.has(key);
        const prior = committed.get(key);
        const changed = present !== had || (present && !sameAnswer(current, prior));
        if (!changed) continue;
        if (present) committed.set(key, cloneAnswer(current));
        else committed.delete(key);
        const payload: AnswerCommittedEvent = { id: key, value: present ? current : null };
        emit('answer-committed', payload);
      }
    }
  }

  function validatePage(blocked?: Record<string, Issue[]>): Record<string, Issue[]> {
    const pageErrors: Record<string, Issue[]> = {};
    if (pages.length === 0) return pageErrors;
    const page = pages[activeIndex]!;
    for (const questionId of page.questions) {
      if (!path.visible.has(questionId)) continue;
      const entry = index.questionsById.get(questionId);
      if (!entry || entry.question.type === 'info') continue;
      const blockedIssues = ownProp(blocked, questionId);
      if (Array.isArray(blockedIssues) && blockedIssues.length > 0) {
        setOwn(pageErrors, questionId, [...blockedIssues]);
        continue;
      }
      const question = entry.question;
      const issues = [
        ...validateQuestionValue(question, answers, { root: '/answers', context }),
        ...validateRequiredAnswer(question, answers, { root: '/answers', context }),
      ];
      if (issues.length > 0) setOwn(pageErrors, questionId, issues);
    }
    return pageErrors;
  }

  function leavePage(validate: boolean, blocked?: Record<string, Issue[]>): boolean {
    if (validate) {
      const pageErrors = validatePage(blocked);
      if (Object.keys(pageErrors).length > 0) {
        errors = pageErrors;
        state = buildState();
        return false;
      }
    }
    const leaving = pages[activeIndex]!;
    errors = {};
    state = buildState();
    commitLeavingPage(leaving.questions);
    return true;
  }

  function next(nextOptions?: NextOptions): void {
    if (transitioning || status !== 'in-progress' || pages.length === 0) return;
    transitioning = true;
    try {
      if (leavePage(true, nextOptions?.blocked)) {
        const from = activeIndex;
        const last = activeIndex >= pages.length - 1;
        const oldTotal = pages.length;
        if (last) status = path.end;
        else activeIndex += 1;
        refreshPath();
        state = buildState();
        emit('step-changed', { from, to: last ? oldTotal : activeIndex, direction: 'next' } satisfies StepChangedEvent);
      }
    } finally {
      transitioning = false;
    }
    notify();
  }

  function back(): void {
    if (transitioning || status !== 'in-progress' || activeIndex <= 0 || pages.length === 0) return;
    transitioning = true;
    try {
      if (leavePage(false)) {
        const from = activeIndex;
        activeIndex -= 1;
        refreshPath();
        state = buildState();
        emit('step-changed', { from, to: activeIndex, direction: 'back' } satisfies StepChangedEvent);
      }
    } finally {
      transitioning = false;
    }
    notify();
  }

  function commitAnswers(nextAnswers: Answers): void {
    answers = nextAnswers;
    errors = {};
    refreshPath();
    state = buildState();
    notify();
  }

  function setAnswer(id: string, value: unknown): void {
    if (transitioning || status !== 'in-progress') return;
    const direct = index.questionsById.get(id);
    if (direct) {
      const question = direct.question;
      if (question.type === 'info' || !path.visible.has(question.id)) return;
      const updated = copyMap(answers);
      applyBaseAnswer(question, id, value, answers, updated, suppliedTypes);
      commitAnswers(updated);
      return;
    }
    const dot = id.indexOf('.');
    if (dot <= 0 || id.slice(dot + 1) !== 'other') return;
    const baseId = id.slice(0, dot);
    const entry = index.questionsById.get(baseId);
    if (!entry) return;
    const question = entry.question;
    if ((question.type !== 'single' && question.type !== 'multi') || !isOtherEnabled(question)) return;
    if (!path.visible.has(question.id) || !selectsOther(question, answers)) return;
    const updated = copyMap(answers);
    if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
      deleteKey(updated, id);
    } else {
      setOwn(updated, id, typeof value === 'string' ? value.trim() : value);
    }
    commitAnswers(updated);
  }

  function toSubmission(hash: string, submissionOptions: ToSubmissionOptions = {}): Submission {
    const currentPath = resolvePath(def, answers, hidden, suppliedTypes);
    const submissionAnswers = buildVisibleAnswers(def, currentPath.visible, answers, suppliedTypes);
    const meta: SubmissionMeta = {
      outcome: currentPath.end,
      prefilled: copyMap(prefilledInput, true),
      client: submissionOptions.client ?? {},
    };
    const token = submissionOptions.startToken !== undefined ? submissionOptions.startToken : startToken;
    if (token !== undefined) meta.startToken = token;
    return {
      schemaVersion: 1,
      surveyId: def.id,
      definitionHash: hash,
      answers: submissionAnswers,
      hidden: { ...hidden },
      meta,
    };
  }

  function getOptionOrder(questionId: string): string[] {
    const entry = index.questionsById.get(questionId);
    if (!entry) return [];
    const question = entry.question;
    if (!/^(single|multi|dropdown|ranking)$/.test(question.type) || !('options' in question)) return [];
    const shuffled = shuffledOrders.get(questionId);
    if (shuffled) return [...shuffled];
    const values = question.options.map((option) => option.value);
    return isOtherEnabled(question) ? values.filter((value) => value !== 'other') : values;
  }

  return {
    getState: () => state,
    subscribe(listener) {
      subscribers.add(listener);
      return () => {
        subscribers.delete(listener);
      };
    },
    on(event, listener) {
      const listeners = eventListeners[event];
      if (!listeners) return () => {};
      const target = listeners as Set<(payload: SurveyEventMap[typeof event]) => void>;
      target.add(listener);
      return () => {
        target.delete(listener);
      };
    },
    setAnswer,
    next,
    back,
    toSubmission,
    getOptionOrder,
  };
}

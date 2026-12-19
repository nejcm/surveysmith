import type {
  Answers,
  HiddenValues,
  Issue,
  Question,
  QuestionRanking,
  QuestionType,
  State,
  StepChangedEvent,
  Submission,
  Survey as CoreSurvey,
  SurveyDefinition,
  SurveyOptions,
} from '@surveysmith/core';
import { createSurvey, hashDefinition, validateSubmission } from '@surveysmith/core';
import { parsePrefill } from '@surveysmith/core/agent';
import type { FormEvent, MouseEvent, ReactNode } from 'react';
import { createElement, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { SV_ATTR, SV_CLASS } from './contract.js';
import type { ControlElement, RenderContext, Renderer, SurveyHandlers } from './render/context.js';
import { SurveyView } from './render/SurveyView.js';
import {
  answerAt,
  arrayContains,
  buildQuestionMaps,
  isRecord,
  rankingMoveId,
  rankingOptionIndex,
  rankingOrder,
  resolveLocalizedText,
} from './render/shared.js';
import { readHiddenFields } from './query.js';
import {
  beginTransition,
  createMotionController,
  exitBackAction,
  type ExitContext,
  type TransitionHandle,
} from './exit.js';
import { focusIntent, type FocusIntent } from './focus.js';
import { canonicalValue, definitionKey, normalizePrefillFragment } from './definition-key.js';

class Cell<T> {
  value: T;
  constructor(value: T) {
    this.value = value;
  }
  set(value: T): void {
    this.value = value;
  }
}

export type SurveyExitHandler = (el: HTMLElement, context: ExitContext) => Promise<void>;

export type SurveyProps = {
  definition: SurveyDefinition;
  options?: SurveyOptions;
  onSubmit?: (submission: Submission) => void | Promise<void>;
  definitionHash?: string;
  locale?: string;
  unstyled?: boolean;
  prefill?: string;
  hidden?: HiddenValues;
  types?: readonly QuestionType[];
  renderers?: Readonly<Record<string, Renderer>>;
  onExit?: SurveyExitHandler;
  exitTimeoutMs?: number;
  onSurvey?: (survey: CoreSurvey) => void;
};

type PreparedSnapshot = {
  fragment: string;
  hidden: HiddenValues;
  coreOptions: SurveyOptions;
  prefilled: Answers;
  rejectedCount: number;
};

type PreparedState = {
  setupKey: string;
  prepared: PreparedSnapshot;
  revision: number;
};

function sameHidden(left: HiddenValues, right: HiddenValues): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  return leftKeys.every((key) => Object.hasOwn(right, key) && left[key] === right[key]);
}

function sameAnswers(left: Answers, right: Answers): boolean {
  return canonicalValue(left) === canonicalValue(right);
}

function prepareSetupKey(
  definitionFingerprint: string,
  hidden: HiddenValues | undefined,
  prefill: string | undefined,
): string {
  return `${definitionFingerprint}\n${normalizePrefillFragment(prefill ?? '')}\n${canonicalValue(hidden ?? {})}`;
}

function prepareSnapshot(
  definition: SurveyDefinition,
  options: SurveyOptions | undefined,
  locale: string | undefined,
  types: readonly QuestionType[] | undefined,
  fragment: string,
  hidden: HiddenValues,
): PreparedSnapshot {
  const parsed = parsePrefill(definition, fragment, types ?? options?.types);
  const prefilled: Answers = {
    ...options?.prefill,
    ...options?.prefilled,
    ...parsed.answers,
  };
  const coreOptions: SurveyOptions = {
    ...options,
    prefilled,
    hidden,
    locale: locale ?? options?.locale,
    types: types ?? options?.types,
  };
  return { fragment, hidden, coreOptions, prefilled, rejectedCount: parsed.rejectedCount };
}

export function Survey(props: SurveyProps): ReactNode {
  const { definition, options, locale, types, prefill, hidden: hiddenProp } = props;
  const definitionFingerprint = useMemo(() => definitionKey(definition), [definition]);
  const setupKey = prepareSetupKey(definitionFingerprint, hiddenProp ?? options?.hidden, prefill);
  const [current, setCurrent] = useState<PreparedState>(() => {
    const explicit = hiddenProp ?? options?.hidden;
    const hidden = readHiddenFields(definition, '', explicit);
    const fragment = normalizePrefillFragment(prefill ?? '');
    return {
      setupKey,
      revision: 0,
      prepared: prepareSnapshot(definition, options, locale, types, fragment, hidden),
    };
  });
  const [locationCell] = useState(() => new Cell<string | null>(null));
  let active = current;
  if (current.setupKey !== setupKey) {
    const explicit = hiddenProp ?? options?.hidden;
    const hidden = readHiddenFields(definition, '', explicit);
    const fragment = normalizePrefillFragment(prefill ?? '');
    active = {
      setupKey,
      revision: current.revision + 1,
      prepared: prepareSnapshot(definition, options, locale, types, fragment, hidden),
    };
    setCurrent(active);
  }
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (locationCell.value === setupKey) return;
    locationCell.set(setupKey);
    const rawFragment = prefill !== undefined ? prefill : window.location.hash;
    const fragment = normalizePrefillFragment(rawFragment);
    const explicit = hiddenProp ?? options?.hidden;
    const hidden = readHiddenFields(definition, window.location.search, explicit);
    const next = prepareSnapshot(definition, options, locale, types, fragment, hidden);
    // Location prefill and query hidden fields are read once after hydration so server markup cannot depend on window.
    // oxlint-disable-next-line react/set-state-in-effect
    setCurrent((previous) => {
      if (previous.setupKey !== setupKey) return previous;
      if (
        previous.prepared.fragment === fragment &&
        sameHidden(previous.prepared.hidden, hidden) &&
        previous.prepared.rejectedCount === next.rejectedCount &&
        sameAnswers(previous.prepared.prefilled, next.prefilled)
      ) {
        return previous;
      }
      return { ...previous, revision: previous.revision + 1, prepared: next };
    });
  }, [definition, hiddenProp, options, prefill, locale, types, setupKey, locationCell]);
  return createElement(SurveyRuntime, { ...props, key: active.revision, prepared: active.prepared });
}

type ActiveExit = {
  context: ExitContext;
  leaving: HTMLElement | null;
  handle: TransitionHandle;
  cleanup: () => void;
};

function prefersReducedMotion(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function findElementById(root: HTMLElement | null, id: string): HTMLElement | null {
  if (root === null) return null;
  for (const element of root.querySelectorAll<HTMLElement>('[id]')) {
    if (element.id === id) return element;
  }
  return null;
}

function controlWheel(question: Question, event: { currentTarget: HTMLInputElement }): void {
  if (question.type !== 'number') return;
  const element = event.currentTarget;
  if (element.ownerDocument.activeElement === element) element.blur();
}

function focusIntentTargetAt(root: HTMLElement | null, intent: FocusIntent): void {
  if (intent === null || root === null) return;
  const selector = intent === 'error-summary' ? `[${SV_ATTR.errorSummary}]` : `[${SV_ATTR.pageHeading}]`;
  const element = root.querySelector<HTMLElement>(selector);
  if (element) element.focus();
}

function focusElementByIdAt(root: HTMLElement | null, id: string): void {
  const element = findElementById(root, id);
  if (element) element.focus();
}

const activeFadeListeners = new WeakMap<HTMLElement, (event: Event) => void>();

function clearFadeAt(root: HTMLElement | null): void {
  if (root === null) return;
  const previous = activeFadeListeners.get(root);
  if (previous === undefined) return;
  root.removeEventListener('animationend', previous);
  activeFadeListeners.delete(root);
}

function runFadeAt(root: HTMLElement | null, unstyledMode: boolean): (() => void) | undefined {
  if (unstyledMode || root === null) return undefined;
  clearFadeAt(root);
  root.classList.remove(SV_CLASS.fade);
  void root.offsetWidth;
  root.classList.add(SV_CLASS.fade);
  const clear = (event: Event): void => {
    if (event.target !== root) return;
    root.classList.remove(SV_CLASS.fade);
    clearFadeAt(root);
  };
  activeFadeListeners.set(root, clear);
  root.addEventListener('animationend', clear);
  return () => {
    if (activeFadeListeners.get(root) === clear) clearFadeAt(root);
  };
}

function SurveyRuntime(props: SurveyProps & { prepared: PreparedSnapshot }): ReactNode {
  const { definition, prepared } = props;
  const [survey] = useState(() => createSurvey(definition, prepared.coreOptions));
  const [frozenState, setFrozenState] = useState<State | null>(null);
  const [localErrors, setLocalErrors] = useState<Record<string, Issue[]> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [rankingStatus, setRankingStatus] = useState<Record<string, string>>({});
  const [skipAnimations, setSkipAnimations] = useState(false);
  const [pageKey, setPageKey] = useState(0);
  const [fadeRequest, setFadeRequest] = useState(0);
  const [cell] = useState(() => ({
    root: new Cell<HTMLDivElement | null>(null),
    destroyed: new Cell(false),
    activeExit: new Cell<ActiveExit | null>(null),
    submitting: new Cell(false),
    acting: new Cell(false),
    motion: createMotionController(prefersReducedMotion),
    localErrors: new Cell<Record<string, Issue[]> | null>(null),
    pendingFocus: new Cell<FocusIntent | null>(null),
    pendingFocusId: new Cell<string | null>(null),
    previousState: new Cell<State | null>(null),
  }));
  const [notifiedSurvey] = useState(() => new Cell<CoreSurvey | null>(null));
  const setRoot = useCallback(
    (element: HTMLDivElement | null) => {
      cell.root.set(element);
    },
    [cell],
  );
  const [subscribe] = useState(
    () => (onStoreChange: () => void) =>
      survey.subscribe(() => {
        if (!cell.acting.value) {
          setRankingStatus((previous) => (Object.keys(previous).length === 0 ? previous : {}));
          if (cell.localErrors.value !== null) {
            updateLocalErrors(null);
          }
          const exit = cell.activeExit.value;
          if (exit !== null) {
            exit.handle.cancel();
            cleanupActiveExit();
            setFrozenState(null);
            setPageKey((previousKey) => previousKey + 1);
            requestFocus(focusIntent(cell.previousState.value, survey.getState()) ?? 'page-heading');
          }
        }
        onStoreChange();
      }),
  );
  const state = useSyncExternalStore(subscribe, survey.getState, survey.getState);
  const questionById = useMemo(() => buildQuestionMaps(definition).questionMap, [definition]);
  const resolvedTypes = props.types ?? props.options?.types;
  const locale = props.locale ?? props.options?.locale;
  const unstyled = props.unstyled === true;
  const exitHook = props.onExit !== undefined;

  function clearRankingStatus(): void {
    setRankingStatus((previous) => (Object.keys(previous).length === 0 ? previous : {}));
  }

  function pruneRankingStatus(): void {
    const activeIds = new Set(survey.getState().page.questions);
    setRankingStatus((previous) => {
      const keys = Object.keys(previous);
      if (keys.every((key) => activeIds.has(key))) return previous;
      const next: Record<string, string> = {};
      for (const key of keys) {
        if (activeIds.has(key)) next[key] = previous[key] ?? '';
      }
      return next;
    });
  }

  function requestFocus(intent: FocusIntent): void {
    cell.pendingFocus.set(intent);
  }

  function requestFocusId(id: string): void {
    cell.pendingFocusId.set(id);
  }

  function updateLocalErrors(value: Record<string, Issue[]> | null): void {
    cell.localErrors.set(value);
    setLocalErrors(value);
  }

  function clearDisplayedErrors(): void {
    updateLocalErrors({});
  }

  function withActing(action: () => void): void {
    cell.acting.set(true);
    try {
      action();
    } finally {
      cell.acting.set(false);
    }
  }

  function applyAnswer(action: () => void, keepRankingStatus = false): void {
    if (!keepRankingStatus) clearRankingStatus();
    withActing(action);
    pruneRankingStatus();
    updateLocalErrors(null);
  }

  function leavingScreen(): HTMLElement | null {
    const root = cell.root.value;
    if (root === null) return null;
    return root.querySelector<HTMLElement>(`[${SV_ATTR.page}]`);
  }

  function cleanupActiveExit(): void {
    const exit = cell.activeExit.value;
    if (!exit) return;
    cell.activeExit.set(null);
    exit.cleanup();
  }

  function skipActiveExit(): void {
    cell.activeExit.value?.handle.skip();
  }

  function startExitUi(context: ExitContext, handle: TransitionHandle): void {
    const leaving = leavingScreen();
    const root = cell.root.value;
    const doc = root?.ownerDocument;
    if (leaving) {
      const active = doc?.activeElement;
      if (active instanceof HTMLElement && leaving.contains(active)) active.blur();
      leaving.setAttribute('inert', '');
      leaving.setAttribute('aria-hidden', 'true');
    }
    const exit: ActiveExit = {
      context,
      leaving,
      handle,
      cleanup: () => {},
    };
    const onClickExit = (event: Event): void => {
      if (cell.activeExit.value !== exit || root === null) return;
      const eventTarget = event.target;
      if (eventTarget instanceof Element && root.contains(eventTarget)) {
        if (eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
        const actionEl = eventTarget.closest(`[${SV_ATTR.action}]`);
        const action = actionEl?.getAttribute(SV_ATTR.action) ?? null;
        if (action === 'back') return;
        if (action === 'next' || action === 'submit' || action === 'retry') event.preventDefault();
      }
      skipActiveExit();
    };
    const onKeyExit = (event: Event): void => {
      if (cell.activeExit.value !== exit) return;
      const keyboard = event as unknown as { key: string };
      if (keyboard.key === 'Enter' || keyboard.key === ' ') {
        const eventTarget = event.target;
        if (eventTarget instanceof Element && root !== null && root.contains(eventTarget)) {
          if (eventTarget.closest(`[${SV_ATTR.action}]`) !== null) return;
          if (keyboard.key === ' ' && eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
        }
      }
      skipActiveExit();
    };
    exit.cleanup = () => {
      doc?.removeEventListener('click', onClickExit, true);
      doc?.removeEventListener('keydown', onKeyExit, true);
      if (leaving) {
        leaving.removeAttribute('inert');
        leaving.removeAttribute('aria-hidden');
      }
    };
    cell.activeExit.set(exit);
    doc?.addEventListener('click', onClickExit, true);
    doc?.addEventListener('keydown', onKeyExit, true);
  }

  function beginStep(commitCore: () => void): TransitionHandle | null {
    let previous = survey.getState();
    return beginTransition({
      onExit:
        props.onExit === undefined
          ? undefined
          : (context) => {
              const element = cell.activeExit.value?.leaving ?? leavingScreen() ?? cell.root.value;
              if (element === null) return undefined;
              return props.onExit!(element, context);
            },
      timeoutMs: props.exitTimeoutMs,
      motionEnabled: cell.motion.enabled(),
      commit: () => {
        previous = survey.getState();
        updateLocalErrors(null);
        clearRankingStatus();
        if (props.onExit !== undefined) setFrozenState(previous);
        let step: StepChangedEvent | null = null;
        const off = survey.on('step-changed', (event) => {
          if (step === null) step = event;
        });
        try {
          withActing(commitCore);
        } finally {
          off();
        }
        if (step === null) {
          if (props.onExit !== undefined) setFrozenState(null);
          return null;
        }
        const changed: StepChangedEvent = step;
        return { from: changed.from, to: changed.to, direction: changed.direction };
      },
      onExitStart: (context, handle) => startExitUi(context, handle),
      onReveal: (mode) => {
        cleanupActiveExit();
        if (cell.destroyed.value) return;
        setFrozenState(null);
        setPageKey((previousKey) => previousKey + 1);
        if (mode === 'fade') setFadeRequest((request) => request + 1);
        const current = survey.getState();
        if (Object.keys(current.errors).length > 0) {
          requestFocus('error-summary');
          return;
        }
        if (current.status !== 'in-progress') {
          requestFocus('page-heading');
          void submit();
          return;
        }
        requestFocus(focusIntent(previous, current) ?? 'page-heading');
      },
    });
  }

  function collectBadInputs(): Record<string, Issue[]> {
    const blocked: Record<string, Issue[]> = {};
    const root = cell.root.value;
    if (root === null) return blocked;
    for (const host of root.querySelectorAll(`[${SV_ATTR.type}]`)) {
      const questionId = host.getAttribute(SV_ATTR.id);
      if (questionId === null || !['number', 'date'].includes(host.getAttribute(SV_ATTR.type) ?? '')) continue;
      const input = host.querySelector<HTMLInputElement>('input[type="number"], input[type="date"]');
      if (!input || !input.validity.badInput) continue;
      const question = questionById.get(questionId);
      if (!question) continue;
      const code = question.type === 'date' ? 'submission/invalid-date' : 'submission/wrong-shape';
      blocked[questionId] = [
        {
          code,
          severity: 'error',
          path: `/answers/${questionId}`,
          message: code.slice(code.indexOf('/') + 1),
        },
      ];
    }
    return blocked;
  }

  function proceed(): void {
    if (cell.destroyed.value) return;
    if (cell.activeExit.value) {
      skipActiveExit();
      return;
    }
    const current = survey.getState();
    if (cell.submitting.value || current.status !== 'in-progress') return;
    const blocked = collectBadInputs();
    if (Object.keys(blocked).length > 0) {
      const merged: Record<string, Issue[]> = { ...blocked };
      const base = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
      const validation = validateSubmission(
        definition,
        { ...base, answers: current.answers },
        { types: resolvedTypes },
      );
      if (!validation.ok) {
        const pageQuestions = new Set(current.page.questions);
        for (const issue of validation.issues) {
          if (!issue.path.startsWith('/answers/')) continue;
          const key = issue.path.slice('/answers/'.length).split('/')[0] ?? '';
          const id = key.split('.')[0] ?? '';
          if (!pageQuestions.has(id) || Object.hasOwn(blocked, id)) continue;
          (merged[id] ??= []).push(issue);
        }
      }
      updateLocalErrors(merged);
      requestFocus('error-summary');
      return;
    }
    beginStep(() => survey.next());
  }

  function goBack(): void {
    if (cell.destroyed.value) return;
    const exit = cell.activeExit.value;
    const current = survey.getState();
    if (exit) {
      if (exitBackAction(exit.context, current.status) === 'back') {
        exit.handle.cancel();
        cleanupActiveExit();
        updateLocalErrors(null);
        clearRankingStatus();
        setFrozenState(null);
        setPageKey((previousKey) => previousKey + 1);
        withActing(() => survey.back());
        requestFocus('page-heading');
        return;
      }
      exit.handle.skip();
      return;
    }
    if (!current.canGoBack || cell.submitting.value || current.status !== 'in-progress') return;
    beginStep(() => survey.back());
  }

  function setMotion(enabled: boolean): void {
    if (cell.destroyed.value) return;
    cell.motion.setMotion(enabled);
    setSkipAnimations(!cell.motion.userMotion());
    if (!enabled && cell.activeExit.value) {
      skipActiveExit();
    }
  }

  async function submit(): Promise<void> {
    if (cell.submitting.value || cell.destroyed.value) return;
    cell.submitting.set(true);
    setSubmitting(true);
    setSubmitError(null);
    requestFocus('page-heading');
    try {
      const hash = props.definitionHash ?? (await hashDefinition(definition));
      if (cell.destroyed.value) return;
      await Promise.resolve();
      if (cell.destroyed.value) return;
      const submission = survey.toSubmission(hash);
      const validation = validateSubmission(definition, submission, { types: resolvedTypes });
      if (!validation.ok) {
        cell.submitting.set(false);
        setSubmitting(false);
        setSubmitError('Your answers could not be submitted. Please try again.');
        requestFocus('error-summary');
        return;
      }
      await props.onSubmit?.(submission);
      if (cell.destroyed.value) return;
      cell.submitting.set(false);
      setSubmitting(false);
      setSubmitError(null);
      requestFocus('page-heading');
    } catch {
      if (cell.destroyed.value) return;
      cell.submitting.set(false);
      setSubmitting(false);
      setSubmitError('Your answers could not be submitted. Please try again.');
      requestFocus('error-summary');
    }
  }

  function syncInputAnswer(question: Question, target: HTMLInputElement | HTMLTextAreaElement): void {
    const questionId = question.id;
    const current = answerAt(survey.getState().answers, questionId);
    let candidate: unknown;
    if (question.type === 'text' || question.type === 'longtext') {
      candidate = target.value;
    } else if (question.type === 'date' || question.type === 'number' || question.type === 'slider') {
      const bad = target instanceof HTMLInputElement && target.validity.badInput;
      if (bad || target.value === '') candidate = undefined;
      else candidate = question.type === 'date' ? target.value : Number(target.value);
    } else {
      return;
    }
    if (!Object.is(current, candidate)) {
      applyAnswer(() => survey.setAnswer(questionId, candidate));
      return;
    }
    const displayed = cell.localErrors.value === null ? survey.getState().errors : cell.localErrors.value;
    if (Object.keys(displayed).length > 0) clearDisplayedErrors();
  }

  function controlInput(question: Question, event: { currentTarget: HTMLInputElement | HTMLTextAreaElement }): void {
    if (question.type !== 'text' && question.type !== 'longtext') return;
    syncInputAnswer(question, event.currentTarget);
  }

  function controlKeyUp(question: Question, event: { currentTarget: HTMLInputElement }): void {
    if (question.type !== 'date') return;
    const element = event.currentTarget;
    const previous = answerAt(survey.getState().answers, question.id);
    const previousValue = typeof previous === 'string' ? previous : '';
    const bad = element.validity.badInput;
    const displayed = cell.localErrors.value === null ? survey.getState().errors : cell.localErrors.value;
    const errors = displayed[question.id] ?? [];
    const hasInvalidDate = errors.some((issue) => issue.code === 'submission/invalid-date');
    if (bad === hasInvalidDate && previousValue === element.value) return;
    syncInputAnswer(question, element);
  }

  function controlChange(question: Question, event: { currentTarget: ControlElement }): void {
    const element = event.currentTarget;
    const questionId = question.id;
    if (element instanceof HTMLSelectElement) {
      if (question.type !== 'dropdown') return;
      const value = element.value;
      applyAnswer(() => survey.setAnswer(questionId, value === '' ? undefined : value));
      return;
    }
    if (question.type === 'number' || question.type === 'date') {
      syncInputAnswer(question, element as HTMLInputElement);
      return;
    }
    if (element instanceof HTMLInputElement) {
      if (element.type === 'range' && question.type === 'slider') {
        applyAnswer(() => survey.setAnswer(questionId, Number(element.value)));
        return;
      }
      if (question.type === 'slider' && element.hasAttribute(SV_ATTR.sliderNone)) {
        if (element.checked) {
          applyAnswer(() => survey.setAnswer(questionId, undefined));
          return;
        }
        const slider = question as Extract<Question, { type: 'slider' }>;
        applyAnswer(() => survey.setAnswer(questionId, slider.min));
        return;
      }
      if (element.type !== 'radio' && element.type !== 'checkbox') return;
    }
    if (question.type === 'boolean') {
      applyAnswer(() => survey.setAnswer(questionId, element.value === 'true'));
      return;
    }
    if (question.type === 'single') {
      applyAnswer(() => survey.setAnswer(questionId, element.value));
      return;
    }
    if (question.type === 'multi') {
      const current = answerAt(survey.getState().answers, questionId);
      const values = arrayContains(current, element.value)
        ? Array.isArray(current)
          ? current.filter((value) => value !== element.value)
          : []
        : [...(Array.isArray(current) ? current : []), element.value];
      applyAnswer(() => survey.setAnswer(questionId, values));
      return;
    }
    if (question.type === 'agree') {
      const value = element.value === 'na' ? 'na' : Number(element.value);
      applyAnswer(() => survey.setAnswer(questionId, value));
      return;
    }
    if (question.type === 'nps' || question.type === 'rating') {
      applyAnswer(() => survey.setAnswer(questionId, Number(element.value)));
      return;
    }
    if (question.type === 'grid') {
      const rowHost = element.closest(`[${SV_ATTR.row}]`);
      const rowValue = rowHost?.getAttribute(SV_ATTR.row);
      if (!rowHost || !rowValue) return;
      const current = survey.getState().answers[questionId];
      const next: Record<string, unknown> = {};
      if (isRecord(current)) {
        for (const key of Object.keys(current)) {
          if (question.rows.some((row) => row.value === key)) next[key] = current[key];
        }
      }
      if (question.mode === 'single') {
        next[rowValue] = element.value;
      } else {
        const currentRow = next[rowValue];
        const values = arrayContains(currentRow, element.value)
          ? Array.isArray(currentRow)
            ? currentRow.filter((value) => value !== element.value)
            : []
          : [...(Array.isArray(currentRow) ? currentRow : []), element.value];
        if (values.length > 0) next[rowValue] = values;
        else delete next[rowValue];
      }
      for (const key of Object.keys(next)) {
        const value = next[key];
        if (Array.isArray(value) && value.length === 0) delete next[key];
      }
      applyAnswer(() => survey.setAnswer(questionId, next));
    }
  }

  function otherInput(questionId: string, value: string): void {
    applyAnswer(() => survey.setAnswer(`${questionId}.other`, value));
  }

  function rankMove(question: Question, value: string, direction: 'up' | 'down'): void {
    if (question.type !== 'ranking') return;
    const ranking = question as QuestionRanking;
    const answers = survey.getState().answers;
    const order = rankingOrder(ranking, answers);
    const values = order.map((option) => option.value);
    const index = values.indexOf(value);
    if (index === -1) return;
    const nextIndex = direction === 'up' ? index - 1 : index + 1;
    if (nextIndex < 0 || nextIndex >= values.length) return;
    const swapped = values[index]!;
    values[index] = values[nextIndex]!;
    values[nextIndex] = swapped;
    const option = ranking.options.find((candidate) => candidate.value === value);
    const label = option ? resolveLocalizedText(option.label, locale) : value;
    setRankingStatus({ [ranking.id]: `Item "${label}" moved to position ${nextIndex + 1} of ${values.length}` });
    applyAnswer(() => survey.setAnswer(ranking.id, values), true);
    requestFocusId(
      rankingMoveId(
        definition,
        ranking.id,
        option ? ranking.options.indexOf(option) : rankingOptionIndex(ranking, value),
        direction,
      ),
    );
  }

  function summaryClick(targetId: string, event: MouseEvent<HTMLAnchorElement>): void {
    event.preventDefault();
    const target = findElementById(cell.root.value, targetId);
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    }
  }

  function formSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    proceed();
  }

  function motionToggle(checked: boolean): void {
    setMotion(!checked);
  }

  useEffect(() => {
    cell.destroyed.set(false);
    return () => {
      cell.destroyed.set(true);
      const exit = cell.activeExit.value;
      if (exit) {
        cell.activeExit.set(null);
        exit.handle.cancel();
        exit.cleanup();
      }
    };
  }, [cell]);

  const onSurvey = props.onSurvey;
  useEffect(() => {
    if (notifiedSurvey.value === survey) return;
    notifiedSurvey.set(survey);
    onSurvey?.(survey);
  }, [notifiedSurvey, onSurvey, survey]);

  const baseState = frozenState ?? state;
  const viewState: State = localErrors === null ? baseState : { ...baseState, errors: localErrors };
  useEffect(() => {
    if (frozenState !== null) {
      cell.previousState.set(state);
      return;
    }
    const pendingId = cell.pendingFocusId.value;
    if (pendingId !== null) {
      cell.pendingFocusId.set(null);
      cell.previousState.set(state);
      focusElementByIdAt(cell.root.value, pendingId);
      return;
    }
    const pendingIntent = cell.pendingFocus.value;
    if (pendingIntent !== null) {
      cell.pendingFocus.set(null);
      cell.previousState.set(state);
      focusIntentTargetAt(cell.root.value, pendingIntent);
      return;
    }
    const previous = cell.previousState.value;
    cell.previousState.set(state);
    if (submitting || submitError !== null) return;
    const nextView = localErrors === null ? baseState : { ...baseState, errors: localErrors };
    const intent = focusIntent(previous, nextView);
    if (intent !== null) focusIntentTargetAt(cell.root.value, intent);
  }, [baseState, frozenState, localErrors, state, cell, submitting, submitError]);

  useEffect(() => {
    if (fadeRequest === 0) return;
    return runFadeAt(cell.root.value, unstyled);
  }, [fadeRequest, cell, unstyled]);

  const handlers: SurveyHandlers = {
    setAnswer: (id, value) => applyAnswer(() => survey.setAnswer(id, value)),
    otherInput,
    controlInput,
    controlChange,
    controlKeyUp,
    controlWheel,
    rankMove,
    summaryClick,
    formSubmit,
    goBack,
    retry: () => {
      void submit();
    },
    motionToggle,
  };

  const ctx: RenderContext = {
    renderers: props.renderers,
    types: resolvedTypes,
    input: {
      def: definition,
      state: viewState,
      rankingStatus,
      locale,
      unstyled,
      prefilled: prepared.prefilled,
      rejectedCount: prepared.rejectedCount,
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      submitting,
      submitError,
      exitHook,
      skipAnimations,
      pageKey,
    },
    handlers,
  };

  return createElement(SurveyView, { ctx, attachRoot: setRoot });
}

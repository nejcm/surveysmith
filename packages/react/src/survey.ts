import type {
  HiddenValues,
  Issue,
  QuestionType,
  State,
  StepChangedEvent,
  Submission,
  Survey as CoreSurvey,
  SurveyDefinition,
  SurveyOptions,
} from '@surveysmith/core';
import { createSurvey, hashDefinition, validateSubmission } from '@surveysmith/core';
import type { FormEvent, ReactNode } from 'react';
import { createElement, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { RenderContext, Renderer, SurveyHandlers } from './render/context.js';
import { SurveyView } from './render/SurveyView.js';
import { buildQuestionMaps } from './render/shared.js';
import { readHiddenFields } from './query.js';
import {
  beginTransition,
  createMotionController,
  exitBackAction,
  type ExitContext,
  type TransitionHandle,
} from './exit.js';
import { focusIntent, type FocusIntent } from './focus.js';
import { definitionKey, normalizePrefillFragment } from './definition-key.js';
import {
  prepareSetupKey,
  prepareSnapshot,
  sameAnswers,
  sameHidden,
  type PreparedSnapshot,
  type PreparedState,
} from './setup.js';
import {
  collectBadInputs,
  focusElementByIdAt,
  focusIntentTargetAt,
  leavingScreen,
  prefersReducedMotion,
  runFadeAt,
  startExitUi,
  type ActiveExit,
} from './dom-effects.js';
import { createControlHandlers } from './handlers.js';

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
  const maps = useMemo(() => buildQuestionMaps(definition), [definition]);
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

  function cleanupActiveExit(): void {
    const exit = cell.activeExit.value;
    if (!exit) return;
    cell.activeExit.set(null);
    exit.cleanup();
  }

  function skipActiveExit(): void {
    cell.activeExit.value?.handle.skip();
  }

  function beginStep(commitCore: () => void): TransitionHandle | null {
    let previous = survey.getState();
    return beginTransition({
      onExit:
        props.onExit === undefined
          ? undefined
          : (context) => {
              const element = cell.activeExit.value?.leaving ?? leavingScreen(cell.root.value) ?? cell.root.value;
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
      onExitStart: (context, handle) => startExitUi(cell.root.value, cell.activeExit, context, handle),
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

  function proceed(): void {
    if (cell.destroyed.value) return;
    if (cell.activeExit.value) {
      skipActiveExit();
      return;
    }
    const current = survey.getState();
    if (cell.submitting.value || current.status !== 'in-progress') return;
    const blocked = collectBadInputs(cell.root.value, maps.questionMap);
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
    ...createControlHandlers({
      survey,
      definition,
      locale,
      cell,
      applyAnswer,
      clearDisplayedErrors,
      setRankingStatus,
      requestFocusId,
    }),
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

  return createElement(SurveyView, { ctx, maps, attachRoot: setRoot });
}

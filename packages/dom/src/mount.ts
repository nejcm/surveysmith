import type {
  Answers,
  HiddenValues,
  Issue,
  Question,
  QuestionType,
  StepChangedEvent,
  Submission,
  Survey,
  SurveyDefinition,
} from '@surveysmith/core';
import { createSurvey, hashDefinition, validateSubmission } from '@surveysmith/core';
import { parsePrefill } from '@surveysmith/core/agent';
import { SV_ATTR } from './contract.js';
import type { Renderer, TreeInput } from './render/types.js';
import type { VNode } from './vdom.js';
import { assertRenderable, renderTree } from './render.js';
import { focusIntent, type FocusIntent } from './focus.js';
import { readHiddenFields } from './query.js';
import { createDomNode, patchDomNode } from './vdom-patch.js';
import { createCustomControl } from './custom-control.js';
import {
  clearFade,
  runFade,
  cleanupActiveExit,
  skipActiveExit,
  startExitUi,
  leavingScreen,
  prefersReducedMotion,
  type ExitUi,
} from './exit-ui.js';
import {
  beginTransition,
  createMotionController,
  exitBackAction,
  type ExitContext,
  type RevealMode,
  type TransitionHandle,
} from './exit.js';
import {
  onInput,
  onChange,
  onWheel,
  onSubmitForm,
  createRankingMove,
  onClick,
  onKeyUp,
  createInputSync,
  collectBadInputs,
} from './events.js';

export type { Renderer, RendererContext } from './render/types.js';

export type ExitHandler = (el: HTMLElement, context: ExitContext) => Promise<void>;

export type MountOptions = {
  onSubmit: (submission: Submission) => void | Promise<void>;
  definitionHash?: string;
  types?: readonly QuestionType[];
  renderers?: Readonly<Record<string, Renderer>>;
  locale?: string;
  unstyled?: boolean;
  prefill?: string;
  hidden?: HiddenValues;
  onExit?: ExitHandler;
  exitTimeoutMs?: number;
};

export type MountedSurvey = {
  survey: Survey;
  destroy(): void;
  setMotion(enabled: boolean): void;
};

export function mount(target: HTMLElement, def: SurveyDefinition, options: MountOptions): MountedSurvey {
  const renderers = { ...options.renderers };
  assertRenderable(def, renderers, options.types);
  const doc = target.ownerDocument;
  const fragment = options.prefill ?? (typeof globalThis.location === 'undefined' ? '' : globalThis.location.hash);
  const parsed = parsePrefill(def, fragment, options.types);
  const prefilled: Answers = parsed.answers;
  const rejectedCount = parsed.rejectedCount;
  const hidden = readHiddenFields(
    def,
    typeof globalThis.location === 'undefined' ? '' : globalThis.location.search,
    options.hidden,
  );
  const questionById = new Map<string, Question>();
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (!questionById.has(question.id)) questionById.set(question.id, question);
    }
  }
  const survey = createSurvey(def, {
    prefilled,
    hidden,
    locale: options.locale,
    types: options.types,
  });
  const motion = createMotionController(prefersReducedMotion);
  const exitHook = options.onExit !== undefined;
  let state = survey.getState();
  let acting = false;
  let submitting = false;
  let submitError: string | null = null;
  const rankingStatus: Record<string, string> = Object.create(null);
  function clearRankingStatus(): void {
    for (const key of Object.keys(rankingStatus)) delete rankingStatus[key];
  }
  function pruneRankingStatus(): void {
    for (const key of Object.keys(rankingStatus)) {
      if (!state.page.questions.includes(key)) delete rankingStatus[key];
    }
  }
  let destroyed = false;
  const ui: ExitUi = { active: null, fade: null };
  let localErrors: Record<string, Issue[]> | null = null;
  const controls = new WeakMap<Element, ReturnType<Renderer>>();
  let mounted = false;
  const getState = () => state;
  const customControl = createCustomControl(controls, renderers, doc, applyAnswer, () => mounted, getState);
  const initialTree = renderTree(renderInput());
  const rootNode = createDomNode(doc, initialTree);
  if (!(rootNode instanceof HTMLElement)) throw new Error('surveysmith: invalid root node');
  const root = rootNode;
  let tree: VNode = initialTree;
  target.append(root);
  mounted = true;

  function viewState(): typeof state {
    return localErrors === null ? state : { ...state, errors: localErrors };
  }

  function renderInput(): TreeInput {
    return {
      def,
      state: viewState(),
      customControl,
      rankingStatus,
      locale: options.locale,
      unstyled: options.unstyled,
      prefilled,
      rejectedCount,
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      submitting,
      submitError,
      exitHook,
      skipAnimations: !motion.userMotion(),
    };
  }

  function paint(): void {
    if (destroyed) return;
    const nextTree = renderTree(renderInput());
    patchDomNode(doc, root, tree, nextTree);
    tree = nextTree;
  }

  function focusIntentTarget(intent: FocusIntent): void {
    if (intent === null) return;
    const element =
      intent === 'error-summary'
        ? root.querySelector<HTMLElement>(`[${SV_ATTR.errorSummary}]`)
        : root.querySelector<HTMLElement>(`[${SV_ATTR.pageHeading}]`);
    if (element) element.focus();
  }

  function withActing(action: () => void): void {
    acting = true;
    try {
      action();
    } finally {
      acting = false;
    }
  }

  function applyAnswer(id: string, value: unknown, keepRankingStatus = false): void {
    if (destroyed) return;
    if (!keepRankingStatus) clearRankingStatus();
    withActing(() => survey.setAnswer(id, value));
    state = survey.getState();
    localErrors = null;
    pruneRankingStatus();
    paint();
  }

  function beginStep(commitCore: () => void, onMode: (mode: RevealMode) => void): TransitionHandle | null {
    return beginTransition({
      onExit:
        options.onExit === undefined
          ? undefined
          : (context) => {
              const element = ui.active?.leaving ?? leavingScreen(root) ?? root;
              return options.onExit!(element, context);
            },
      timeoutMs: options.exitTimeoutMs,
      motionEnabled: motion.enabled(),
      commit: () => {
        localErrors = null;
        clearRankingStatus();
        let step: StepChangedEvent | null = null;
        const off = survey.on('step-changed', (event) => {
          if (step === null) step = event;
        });
        try {
          withActing(commitCore);
        } finally {
          off();
        }
        state = survey.getState();
        if (step === null) return null;
        const changed: StepChangedEvent = step;
        return { from: changed.from, to: changed.to, direction: changed.direction };
      },
      onExitStart: (context, handle) => startExitUi(ui, root, doc, context, handle),
      onReveal: (mode) => {
        cleanupActiveExit(ui);
        if (destroyed) return;
        onMode(mode);
      },
    });
  }

  const unsubscribe = survey.subscribe((next) => {
    if (destroyed) return;
    const previous = state;
    state = next;
    if (acting) return;
    localErrors = null;
    clearRankingStatus();
    pruneRankingStatus();
    if (ui.active) {
      ui.active.handle.cancel();
      cleanupActiveExit(ui);
      paint();
      focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
      return;
    }
    const intent = focusIntent(previous, state);
    paint();
    focusIntentTarget(intent);
  });

  function proceed(): void {
    if (destroyed) return;
    if (ui.active) {
      skipActiveExit(ui);
      return;
    }
    if (submitting || state.status !== 'in-progress') return;
    const blocked = collectBadInputs(root, questionById);
    if (Object.keys(blocked).length > 0) {
      const merged: Record<string, Issue[]> = { ...blocked };
      const base = survey.toSubmission(`sha256:${'0'.repeat(64)}`);
      const validation = validateSubmission(def, { ...base, answers: state.answers }, { types: options.types });
      if (!validation.ok) {
        const pageQuestions = new Set(state.page.questions);
        for (const issue of validation.issues) {
          if (!issue.path.startsWith('/answers/')) continue;
          const key = issue.path.slice('/answers/'.length).split('/')[0] ?? '';
          const id = key.split('.')[0] ?? '';
          if (!pageQuestions.has(id) || Object.hasOwn(blocked, id)) continue;
          (merged[id] ??= []).push(issue);
        }
      }
      localErrors = merged;
      paint();
      focusIntentTarget('error-summary');
      return;
    }
    const previous = state;
    const handle = beginStep(
      () => survey.next(),
      (mode) => {
        if (Object.keys(state.errors).length > 0) {
          paint();
          focusIntentTarget('error-summary');
          return;
        }
        if (state.status !== 'in-progress') {
          void submit();
          if (mode === 'fade') runFade(ui, root, options);
          return;
        }
        paint();
        focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
        if (mode === 'fade') runFade(ui, root, options);
      },
    );
    if (handle === null && Object.keys(state.errors).length > 0) {
      paint();
      focusIntentTarget('error-summary');
    }
  }

  function goBack(): void {
    if (destroyed) return;
    const exit = ui.active;
    if (exit) {
      if (exitBackAction(exit.context, state.status) === 'back') {
        exit.handle.cancel();
        cleanupActiveExit(ui);
        localErrors = null;
        clearRankingStatus();
        withActing(() => survey.back());
        state = survey.getState();
        paint();
        focusIntentTarget('page-heading');
        return;
      }
      exit.handle.skip();
      return;
    }
    if (!state.canGoBack || submitting || state.status !== 'in-progress') return;
    const previous = state;
    beginStep(
      () => survey.back(),
      (mode) => {
        paint();
        focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
        if (mode === 'fade') runFade(ui, root, options);
      },
    );
  }

  function setMotion(enabled: boolean): void {
    if (destroyed) return;
    const changed = motion.userMotion() !== enabled;
    motion.setMotion(enabled);
    if (!enabled && ui.active) {
      skipActiveExit(ui);
      return;
    }
    if (changed && ui.active === null) paint();
  }

  async function submit(): Promise<void> {
    if (submitting || destroyed) return;
    submitting = true;
    submitError = null;
    paint();
    focusIntentTarget('page-heading');
    try {
      const hash = options.definitionHash ?? (await hashDefinition(def));
      if (destroyed) return;
      const submission = survey.toSubmission(hash);
      const validation = validateSubmission(def, submission, { types: options.types });
      if (!validation.ok) {
        submitting = false;
        submitError = 'Your answers could not be submitted. Please try again.';
        paint();
        focusIntentTarget('error-summary');
        return;
      }
      await options.onSubmit(submission);
      if (destroyed) return;
      submitting = false;
      submitError = null;
      paint();
      focusIntentTarget('page-heading');
    } catch {
      if (destroyed) return;
      submitting = false;
      submitError = 'Your answers could not be submitted. Please try again.';
      paint();
      focusIntentTarget('error-summary');
    }
  }

  const syncInputAnswer = createInputSync(getState, applyAnswer, () => {
    const displayed = localErrors === null ? state.errors : localErrors;
    if (Object.keys(displayed).length > 0) {
      localErrors = {};
      paint();
    }
  });
  const moveRanking = createRankingMove(questionById, options, rankingStatus, clearRankingStatus, applyAnswer);
  const listeners = new AbortController();
  const { signal } = listeners;
  target.addEventListener('input', onInput(root, applyAnswer, syncInputAnswer), { signal });
  target.addEventListener('change', onChange(root, questionById, survey, applyAnswer, syncInputAnswer, setMotion), {
    signal,
  });
  target.addEventListener('click', onClick(root, controls, goBack, submit, moveRanking), { signal });
  target.addEventListener('submit', onSubmitForm(root, proceed), { signal });
  target.addEventListener('wheel', onWheel(root, doc), { signal, passive: true });
  target.addEventListener('keyup', onKeyUp(root, getState, viewState, syncInputAnswer), { signal });

  return {
    survey,
    setMotion,
    destroy() {
      destroyed = true;
      clearFade(ui, root);
      if (ui.active) {
        ui.active.handle.cancel();
        cleanupActiveExit(ui);
      }
      unsubscribe();
      listeners.abort();
      root.remove();
    },
  };
}

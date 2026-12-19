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
import { SV_ATTR, SV_CLASS } from './contract.js';
import {
  beginTransition,
  createMotionController,
  exitBackAction,
  type ExitContext,
  type RevealMode,
  type TransitionHandle,
} from './exit.js';
import { focusIntent, type FocusIntent } from './focus.js';
import { readHiddenFields } from './query.js';
import { answerAt, assertRenderable, renderTree, resolveLocalizedText, type TreeInput } from './render.js';
import {
  childrenMatchDom,
  matchChildren,
  shouldSkipValuePatch,
  type VNode,
  type VNodeChild,
  type VNodeProps,
} from './vdom.js';

export type ExitHandler = (el: HTMLElement, context: ExitContext) => Promise<void>;

export type RendererContext = {
  question: Omit<Question, 'type'> & { type: string };
  value: unknown;
  setAnswer(value: unknown): void;
  errors: readonly Issue[];
  prefilled: boolean;
};

export type Renderer = (ctx: RendererContext) => {
  el: HTMLElement;
  update(ctx: RendererContext): void;
  focus(): void;
};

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

type ActiveExit = {
  context: ExitContext;
  leaving: HTMLElement | null;
  handle: TransitionHandle;
  cleanup: () => void;
};

function applyAttrs(element: Element, attrs: Record<string, string> | undefined): void {
  if (!attrs) return;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
}

function syncProps(
  element: Element,
  oldProps: VNodeProps | undefined,
  newProps: VNodeProps | undefined,
  skipValue: boolean,
): void {
  const old = oldProps ?? {};
  const next = newProps ?? {};
  const keys = new Set([...Object.keys(old), ...Object.keys(next)]);
  if (keys.has('value') && !skipValue) {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    ) {
      const value = next.value ?? '';
      if (element.value !== value) element.value = value;
    }
  }
  if (keys.has('checked') && element instanceof HTMLInputElement) {
    const checked = next.checked === true;
    if (element.checked !== checked) element.checked = checked;
  }
  if (keys.has('disabled') && 'disabled' in element) {
    const control = element as HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement;
    const disabled = next.disabled === true;
    if (control.disabled !== disabled) control.disabled = disabled;
  }
  if (keys.has('hidden') && element instanceof HTMLElement) {
    const hidden = next.hidden === true;
    if (element.hidden !== hidden) element.hidden = hidden;
  }
}

function createDomNode(doc: Document, child: VNodeChild): Node {
  if (typeof child === 'string') return doc.createTextNode(child);
  const element = doc.createElement(child.tag);
  applyAttrs(element, child.attrs);
  child.bind?.(element);
  for (const grandchild of child.children ?? []) element.appendChild(createDomNode(doc, grandchild));
  syncProps(element, undefined, child.props, false);
  return element;
}

function patchChildren(
  doc: Document,
  parent: Element,
  oldChildren: readonly VNodeChild[],
  newChildren: readonly VNodeChild[],
): void {
  if (!childrenMatchDom(parent.childNodes, oldChildren)) {
    parent.replaceChildren(...newChildren.map((child) => createDomNode(doc, child)));
    return;
  }
  const oldNodes = Array.from(parent.childNodes);
  const matches = matchChildren(oldChildren, newChildren);
  const resultNodes: Node[] = [];
  newChildren.forEach((child, index) => {
    const oldIndex = matches[index] ?? -1;
    const oldChild = oldIndex >= 0 ? oldChildren[oldIndex] : undefined;
    const oldNode = oldIndex >= 0 ? oldNodes[oldIndex] : undefined;
    if (oldChild !== undefined && oldNode !== undefined) {
      resultNodes.push(patchDomNode(doc, oldNode, oldChild, child));
    } else {
      resultNodes.push(createDomNode(doc, child));
    }
  });
  const usedOld = new Set(matches.filter((index) => index >= 0));
  for (let index = 0; index < oldNodes.length; index += 1) {
    if (usedOld.has(index)) continue;
    const oldNode = oldNodes[index];
    if (oldNode?.parentNode === parent) parent.removeChild(oldNode);
  }
  for (let index = 0; index < resultNodes.length; index += 1) {
    const node = resultNodes[index];
    if (node === undefined) continue;
    const current = parent.childNodes[index];
    if (current !== node) parent.insertBefore(node, current ?? null);
  }
}

function hasBadInput(element: Element): boolean {
  return (
    element instanceof HTMLInputElement &&
    (element.type === 'number' || element.type === 'date') &&
    element.validity.badInput
  );
}

function patchElement(doc: Document, element: Element, oldNode: VNode, newNode: VNode): void {
  const isBad = hasBadInput(element);
  const nextValue = newNode.attrs?.value ?? '';
  const skipValue =
    (shouldSkipValuePatch(newNode.tag, element === doc.activeElement) && !(isBad && nextValue !== '')) ||
    (isBad && nextValue === '');
  const oldAttrs = oldNode.attrs ?? {};
  const newAttrs = newNode.attrs ?? {};
  for (const name of Object.keys(oldAttrs)) {
    if (!Object.hasOwn(newAttrs, name)) {
      if (skipValue && name === 'value') continue;
      element.removeAttribute(name);
    }
  }
  for (const [name, value] of Object.entries(newAttrs)) {
    if (skipValue && name === 'value') continue;
    if (!Object.hasOwn(oldAttrs, name) || oldAttrs[name] !== value) element.setAttribute(name, value);
  }
  if (newNode.tag === 'input' && newNode.attrs?.value !== undefined && !skipValue) {
    const input = element as HTMLInputElement;
    if (input.value !== newNode.attrs.value) input.value = newNode.attrs.value;
  }
  syncProps(element, oldNode.props, newNode.props, skipValue);
  if (newNode.bind) newNode.bind(element);
  else patchChildren(doc, element, oldNode.children ?? [], newNode.children ?? []);
}

function patchDomNode(doc: Document, node: Node, oldChild: VNodeChild, newChild: VNodeChild): Node {
  if (typeof oldChild === 'string' && typeof newChild === 'string') {
    if (node.nodeValue !== newChild) node.nodeValue = newChild;
    return node;
  }
  patchElement(doc, node as Element, oldChild as VNode, newChild as VNode);
  return node;
}

function prefersReducedMotion(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function findRankingButton(questionHost: Element, value: string, direction: string): HTMLButtonElement | null {
  const list = questionHost.querySelector(`.${SV_CLASS.ranking}`);
  if (list) {
    for (const item of Array.from(list.children)) {
      if (item.getAttribute(SV_ATTR.value) !== value) continue;
      for (const candidate of Array.from(item.querySelectorAll('button'))) {
        if (candidate.getAttribute(SV_ATTR.rankMove) === direction) return candidate;
      }
    }
  }
  return null;
}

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
  let activeExit: ActiveExit | null = null;
  let localErrors: Record<string, Issue[]> | null = null;
  const controls = new WeakMap<Element, ReturnType<Renderer>>();
  let mounted = false;
  let binding = false;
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

  function collectBadInputs(): Record<string, Issue[]> {
    const blocked: Record<string, Issue[]> = {};
    for (const host of root.querySelectorAll(`[${SV_ATTR.type}]`)) {
      const questionId = host.getAttribute(SV_ATTR.id);
      if (questionId === null) continue;
      const question = questionById.get(questionId);
      if (question?.type !== 'date' && question?.type !== 'number') continue;
      const input = host.querySelector<HTMLInputElement>('input[type="number"], input[type="date"]');
      if (!input || !input.validity.badInput) continue;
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

  function renderInput(): TreeInput {
    return {
      def,
      state: viewState(),
      customControl(question, chrome, id) {
        const ctx: RendererContext = {
          question,
          value: answerAt(state.answers, question.id),
          errors: chrome.errors,
          prefilled: chrome.prefilled,
          setAnswer(value) {
            if (binding) throw new TypeError('Cannot call setAnswer during renderer creation or update');
            applyAnswer(question.id, value);
          },
        };
        return {
          tag: 'div',
          key: 'control',
          bind(host) {
            binding = true;
            try {
              let control = controls.get(host);
              if (control) control.update(ctx);
              else {
                control = renderers[question.type]!(ctx);
                if (
                  !control ||
                  typeof control !== 'object' ||
                  !(control.el instanceof HTMLElement) ||
                  typeof control.update !== 'function' ||
                  typeof control.focus !== 'function'
                ) {
                  throw new TypeError('Expected { el: HTMLElement, update(), focus() }');
                }
                host.replaceChildren(control.el);
                controls.set(host, control);
              }
              const el = control.el;
              el.id = id;
              if (ctx.prefilled) el.setAttribute(SV_ATTR.prefilled, 'true');
              else el.removeAttribute(SV_ATTR.prefilled);
              el.ariaRequired = chrome.required ? 'true' : null;
              el.ariaInvalid = chrome.errors.length ? 'true' : null;
              if (chrome.describedBy) el.setAttribute('aria-describedby', chrome.describedBy);
              else el.removeAttribute('aria-describedby');
            } catch (cause) {
              const message = `Renderer "${question.type}" failed for question "${question.id}"`;
              if (!mounted) throw new TypeError(`${message}: ${String(cause)}`, { cause });
              controls.delete(host);
              const alert = doc.createElement('span');
              alert.id = id;
              alert.tabIndex = -1;
              alert.setAttribute('role', 'alert');
              alert.textContent = message;
              host.replaceChildren(alert);
            } finally {
              binding = false;
            }
          },
        };
      },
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

  function findById(id: string): HTMLElement | null {
    for (const element of root.querySelectorAll<HTMLElement>('[id]')) {
      if (element.id === id) return element;
    }
    return null;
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

  let fadeListener: ((event: Event) => void) | null = null;

  function clearFade(): void {
    if (fadeListener === null) return;
    root.removeEventListener('animationend', fadeListener);
    fadeListener = null;
  }

  function runFade(): void {
    if (options.unstyled === true) return;
    clearFade();
    root.classList.remove(SV_CLASS.fade);
    void root.offsetWidth;
    root.classList.add(SV_CLASS.fade);
    const clear = (event: Event): void => {
      if (event.target !== root) return;
      root.classList.remove(SV_CLASS.fade);
      clearFade();
    };
    fadeListener = clear;
    root.addEventListener('animationend', clear);
  }

  function leavingScreen(): HTMLElement | null {
    return root.querySelector<HTMLElement>(`[${SV_ATTR.page}]`);
  }

  function cleanupActiveExit(): void {
    const exit = activeExit;
    if (!exit) return;
    activeExit = null;
    exit.cleanup();
  }

  function skipActiveExit(): void {
    activeExit?.handle.skip();
  }

  function startExitUi(context: ExitContext, handle: TransitionHandle): void {
    const leaving = leavingScreen();
    if (leaving) {
      const active = doc.activeElement;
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
    const onClickExit = (event: MouseEvent): void => {
      if (activeExit !== exit) return;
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
    const onKeyExit = (event: KeyboardEvent): void => {
      if (activeExit !== exit) return;
      if (event.key === 'Enter' || event.key === ' ') {
        const eventTarget = event.target;
        if (eventTarget instanceof Element && root.contains(eventTarget)) {
          if (eventTarget.closest(`[${SV_ATTR.action}]`) !== null) return;
          if (event.key === ' ' && eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
        }
      }
      skipActiveExit();
    };
    exit.cleanup = () => {
      doc.removeEventListener('click', onClickExit, true);
      doc.removeEventListener('keydown', onKeyExit, true);
      if (leaving?.parentNode) leaving.remove();
    };
    activeExit = exit;
    doc.addEventListener('click', onClickExit, true);
    doc.addEventListener('keydown', onKeyExit, true);
  }

  function beginStep(commitCore: () => void, onMode: (mode: RevealMode) => void): TransitionHandle | null {
    return beginTransition({
      onExit:
        options.onExit === undefined
          ? undefined
          : (context) => {
              const element = activeExit?.leaving ?? leavingScreen() ?? root;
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
      onExitStart: (context, handle) => startExitUi(context, handle),
      onReveal: (mode) => {
        cleanupActiveExit();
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
    if (activeExit) {
      activeExit.handle.cancel();
      cleanupActiveExit();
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
    if (activeExit) {
      skipActiveExit();
      return;
    }
    if (submitting || state.status !== 'in-progress') return;
    const blocked = collectBadInputs();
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
          if (mode === 'fade') runFade();
          return;
        }
        paint();
        focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
        if (mode === 'fade') runFade();
      },
    );
    if (handle === null && Object.keys(state.errors).length > 0) {
      paint();
      focusIntentTarget('error-summary');
    }
  }

  function goBack(): void {
    if (destroyed) return;
    const exit = activeExit;
    if (exit) {
      if (exitBackAction(exit.context, state.status) === 'back') {
        exit.handle.cancel();
        cleanupActiveExit();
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
        if (mode === 'fade') runFade();
      },
    );
  }

  function setMotion(enabled: boolean): void {
    if (destroyed) return;
    const changed = motion.userMotion() !== enabled;
    motion.setMotion(enabled);
    if (!enabled && activeExit) {
      skipActiveExit();
      return;
    }
    if (changed && activeExit === null) paint();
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

  function syncInputAnswer(element: HTMLInputElement | HTMLTextAreaElement, questionId: string, type: string): void {
    const current = answerAt(state.answers, questionId);
    let candidate: unknown;
    if (type === 'text' || type === 'longtext') {
      candidate = element.value;
    } else if (type === 'date' || type === 'number' || type === 'slider') {
      const bad = element instanceof HTMLInputElement && element.validity.badInput;
      if (bad || element.value === '') candidate = undefined;
      else candidate = type === 'date' ? element.value : Number(element.value);
    } else {
      return;
    }
    if (!Object.is(current, candidate)) {
      applyAnswer(questionId, candidate);
      return;
    }
    const displayed = localErrors === null ? state.errors : localErrors;
    if (Object.keys(displayed).length > 0) {
      localErrors = {};
      paint();
    }
  }

  function moveRanking(button: HTMLButtonElement): void {
    if (button.getAttribute('aria-disabled') === 'true') return;
    const direction = button.getAttribute(SV_ATTR.rankMove);
    const item = button.closest('li');
    const host = button.closest(`[${SV_ATTR.type}]`);
    if ((direction !== 'up' && direction !== 'down') || !item || !host) return;
    const questionId = host.getAttribute(SV_ATTR.id);
    const type = host.getAttribute(SV_ATTR.type);
    if (questionId === null || type !== 'ranking') return;
    const question = questionById.get(questionId);
    if (!question || question.type !== 'ranking') return;
    const value = item.getAttribute(SV_ATTR.value);
    if (value === null) return;
    const list = host.querySelector(`.${SV_CLASS.ranking}`);
    if (!list) return;
    const values: string[] = [];
    for (const child of Array.from(list.children)) {
      const childValue = child.getAttribute(SV_ATTR.value);
      if (childValue !== null) values.push(childValue);
    }
    const index = values.indexOf(value);
    if (index === -1) return;
    const nextIndex = direction === 'up' ? index - 1 : index + 1;
    if (nextIndex < 0 || nextIndex >= values.length) return;
    const swapped = values[index]!;
    values[index] = values[nextIndex]!;
    values[nextIndex] = swapped;
    const option = question.options.find((candidate) => candidate.value === value);
    const label = option ? resolveLocalizedText(option.label, options.locale) : value;
    clearRankingStatus();
    rankingStatus[questionId] = `Item "${label}" moved to position ${nextIndex + 1} of ${values.length}`;
    applyAnswer(questionId, values, true);
    const moved = findRankingButton(host, value, direction);
    if (moved) moved.focus();
  }

  function onInput(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
    const otherHost = element.getAttribute(SV_ATTR.otherInput);
    if (otherHost !== null) {
      if (element.disabled) return;
      const value = element.value;
      applyAnswer(`${otherHost}.other`, value);
      return;
    }
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || type === null) return;
    if (element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio')) return;
    syncInputAnswer(element, questionId, type);
  }

  function onChange(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    if (!(element instanceof HTMLInputElement || element instanceof HTMLSelectElement)) return;
    if (element instanceof HTMLInputElement && element.hasAttribute(SV_ATTR.motionToggle)) {
      setMotion(!element.checked);
      return;
    }
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || type === null) return;
    if (element instanceof HTMLSelectElement) {
      if (type !== 'dropdown') return;
      const value = element.value;
      applyAnswer(questionId, value === '' ? undefined : value);
      return;
    }
    if (type === 'number' || type === 'date') {
      syncInputAnswer(element, questionId, type);
      return;
    }
    if (element.type !== 'radio' && element.type !== 'checkbox') return;
    if (type === 'slider' && element.hasAttribute(SV_ATTR.sliderNone)) {
      if (element.checked) {
        applyAnswer(questionId, undefined);
        return;
      }
      const question = questionById.get(questionId);
      const minimum = question?.type === 'slider' ? question.min : 0;
      applyAnswer(questionId, minimum);
      return;
    }
    if (type === 'boolean') {
      applyAnswer(questionId, element.value === 'true');
      return;
    }
    if (type === 'single') {
      const value = element.value;
      applyAnswer(questionId, value);
      return;
    }
    if (type === 'multi') {
      const values = [...questionHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
        .filter((input) => input.checked)
        .map((input) => input.value);
      applyAnswer(questionId, values);
      return;
    }
    if (type === 'agree' || type === 'nps' || type === 'rating') {
      applyAnswer(questionId, type === 'agree' && element.value === 'na' ? 'na' : Number(element.value));
      return;
    }
    if (type === 'grid') {
      const question = questionById.get(questionId);
      if (!question || question.type !== 'grid') return;
      const rowHost = element.closest(`[${SV_ATTR.row}]`);
      const rowValue = rowHost?.getAttribute(SV_ATTR.row);
      if (!rowHost || !rowValue) return;
      const current = survey.getState().answers[questionId];
      const next: Record<string, unknown> = {};
      if (typeof current === 'object' && current !== null && !Array.isArray(current)) {
        for (const key of Object.keys(current)) {
          if (question.rows.some((row) => row.value === key)) {
            next[key] = (current as Record<string, unknown>)[key];
          }
        }
      }
      if (question.mode === 'single') {
        next[rowValue] = element.value;
      } else {
        const values = [...rowHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]:checked')].map(
          (input) => input.value,
        );
        if (values.length > 0) next[rowValue] = values;
        else delete next[rowValue];
      }
      for (const key of Object.keys(next)) {
        const value = next[key];
        if (Array.isArray(value) && value.length === 0) delete next[key];
      }
      applyAnswer(questionId, next);
    }
  }

  function onKeyUp(event: KeyboardEvent): void {
    const element = event.target;
    if (!(element instanceof HTMLInputElement) || !root.contains(element) || element.type !== 'date') return;
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || type !== 'date') return;
    const previous = answerAt(state.answers, questionId);
    const previousValue = typeof previous === 'string' ? previous : '';
    const bad = element.validity.badInput;
    const errors = viewState().errors[questionId] ?? [];
    const hasInvalidDate = errors.some((issue) => issue.code === 'submission/invalid-date');
    if (bad === hasInvalidDate && previousValue === element.value) return;
    syncInputAnswer(element, questionId, type);
  }

  function onWheel(event: WheelEvent): void {
    const element = event.target;
    if (
      element instanceof HTMLInputElement &&
      element.type === 'number' &&
      element === doc.activeElement &&
      root.contains(element)
    ) {
      element.blur();
    }
  }

  function onClick(event: MouseEvent): void {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    const summaryLink = element.closest(`.${SV_CLASS.errorSummaryLink}`);
    if (summaryLink !== null) {
      const href = summaryLink.getAttribute('href');
      if (href !== null && href.startsWith('#')) {
        event.preventDefault();
        const targetElement = findById(href.slice(1));
        if (targetElement) {
          const custom = targetElement.parentElement && controls.get(targetElement.parentElement);
          if (custom) {
            try {
              custom.focus();
            } catch {
              targetElement.focus({ preventScroll: true });
            }
          } else targetElement.focus({ preventScroll: true });
          targetElement.scrollIntoView({ block: 'center' });
        }
        return;
      }
    }
    const moveButton = element.closest(`[${SV_ATTR.rankMove}]`);
    if (moveButton !== null) {
      if (moveButton instanceof HTMLButtonElement) moveRanking(moveButton);
      return;
    }
    const button = element.closest(`[${SV_ATTR.action}]`);
    if (button === null || !(button instanceof HTMLButtonElement)) return;
    const action = button.getAttribute(SV_ATTR.action);
    if (action === 'back') goBack();
    else if (action === 'retry') void submit();
  }

  function onSubmitForm(event: SubmitEvent): void {
    const element = event.target;
    if (!(element instanceof HTMLFormElement) || !root.contains(element)) return;
    event.preventDefault();
    proceed();
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  target.addEventListener('input', onInput, { signal });
  target.addEventListener('change', onChange, { signal });
  target.addEventListener('click', onClick, { signal });
  target.addEventListener('submit', onSubmitForm, { signal });
  target.addEventListener('wheel', onWheel, { signal, passive: true });
  target.addEventListener('keyup', onKeyUp, { signal });

  return {
    survey,
    setMotion,
    destroy() {
      destroyed = true;
      clearFade();
      if (activeExit) {
        activeExit.handle.cancel();
        cleanupActiveExit();
      }
      unsubscribe();
      listeners.abort();
      root.remove();
    },
  };
}

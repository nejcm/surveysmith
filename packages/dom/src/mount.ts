import type {
  Answers,
  HiddenValues,
  Question,
  QuestionType,
  Submission,
  Survey,
  SurveyDefinition,
} from '@surveysmith/core';
import { createSurvey, hashDefinition, validateSubmission } from '@surveysmith/core';
import { parsePrefill } from '@surveysmith/core/agent';
import { SV_ATTR, SV_CLASS } from './contract';
import { focusIntent, type FocusIntent } from './focus';
import { readHiddenFields } from './query';
import { assertRenderable, renderSurvey } from './render';
import { isVNode, matchChildren, shouldSkipValuePatch, type VNode, type VNodeChild, type VNodeProps } from './vdom';

export type MountOptions = {
  onSubmit: (submission: Submission) => void | Promise<void>;
  definitionHash?: string;
  types?: readonly QuestionType[];
  locale?: string;
  unstyled?: boolean;
  prefill?: string;
  hidden?: HiddenValues;
};

export type MountedSurvey = {
  survey: Survey;
  destroy(): void;
};

function applyAttrs(element: Element, attrs: Record<string, string> | undefined): void {
  if (!attrs) return;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
}

function applyProps(element: Element, props: VNodeProps | undefined, skipValue: boolean): void {
  if (!props) return;
  if (props.value !== undefined && !skipValue) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      if (element.value !== props.value) element.value = props.value;
    }
  }
  if (props.checked !== undefined && element instanceof HTMLInputElement) {
    if (element.checked !== props.checked) element.checked = props.checked;
  }
  if (props.disabled !== undefined && 'disabled' in element) {
    const control = element as HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement;
    if (control.disabled !== props.disabled) control.disabled = props.disabled;
  }
  if (props.hidden !== undefined && element instanceof HTMLElement) {
    if (element.hidden !== props.hidden) element.hidden = props.hidden;
  }
}

function createDomNode(doc: Document, child: VNodeChild): Node {
  if (typeof child === 'string') return doc.createTextNode(child);
  const element = doc.createElement(child.tag);
  applyAttrs(element, child.attrs);
  if (child.tag === 'input' && child.attrs?.value !== undefined) {
    (element as HTMLInputElement).value = child.attrs.value;
  }
  applyProps(element, child.props, false);
  for (const grandchild of child.children ?? []) element.appendChild(createDomNode(doc, grandchild));
  return element;
}

function patchProps(element: Element, oldProps: VNodeProps, newProps: VNodeProps, skipValue: boolean): void {
  const keys = new Set([...Object.keys(oldProps), ...Object.keys(newProps)]);
  if (keys.has('value') && !skipValue) {
    if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
      const value = newProps.value ?? '';
      if (element.value !== value) element.value = value;
    }
  }
  if (keys.has('checked') && element instanceof HTMLInputElement) {
    const checked = newProps.checked === true;
    if (element.checked !== checked) element.checked = checked;
  }
  if (keys.has('disabled') && 'disabled' in element) {
    const control = element as HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement;
    const disabled = newProps.disabled === true;
    if (control.disabled !== disabled) control.disabled = disabled;
  }
  if (keys.has('hidden') && element instanceof HTMLElement) {
    const hidden = newProps.hidden === true;
    if (element.hidden !== hidden) element.hidden = hidden;
  }
}

function patchChildren(
  doc: Document,
  parent: Element,
  oldChildren: readonly VNodeChild[],
  newChildren: readonly VNodeChild[],
): void {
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
  while (parent.childNodes.length > resultNodes.length) {
    const last = parent.lastChild;
    if (last === null) break;
    parent.removeChild(last);
  }
}

function patchElement(doc: Document, element: Element, oldNode: VNode, newNode: VNode): void {
  const skipValue = shouldSkipValuePatch(newNode.tag, element === doc.activeElement);
  const oldAttrs = oldNode.attrs ?? {};
  const newAttrs = newNode.attrs ?? {};
  for (const name of Object.keys(oldAttrs)) {
    if (!(name in newAttrs)) {
      if (skipValue && name === 'value') continue;
      element.removeAttribute(name);
    }
  }
  for (const [name, value] of Object.entries(newAttrs)) {
    if (skipValue && name === 'value') continue;
    if (oldAttrs[name] !== value) element.setAttribute(name, value);
  }
  if (newNode.tag === 'input' && newNode.attrs?.value !== undefined && !skipValue) {
    const input = element as HTMLInputElement;
    if (input.value !== newNode.attrs.value) input.value = newNode.attrs.value;
  }
  patchProps(element, oldNode.props ?? {}, newNode.props ?? {}, skipValue);
  patchChildren(doc, element, oldNode.children ?? [], newNode.children ?? []);
}

function patchDomNode(doc: Document, node: Node, oldChild: VNodeChild, newChild: VNodeChild): Node {
  if (typeof oldChild === 'string' && typeof newChild === 'string') {
    if (node.nodeValue !== newChild) node.nodeValue = newChild;
    return node;
  }
  if (
    isVNode(oldChild) &&
    isVNode(newChild) &&
    node instanceof Element &&
    node.tagName.toLowerCase() === newChild.tag
  ) {
    patchElement(doc, node, oldChild, newChild);
    return node;
  }
  return createDomNode(doc, newChild);
}

export function mount(target: HTMLElement, def: SurveyDefinition, options: MountOptions): MountedSurvey {
  assertRenderable(def);
  const doc = target.ownerDocument;
  const fragment = options.prefill ?? (typeof globalThis.location === 'undefined' ? '' : globalThis.location.hash);
  const parsed = parsePrefill(def, fragment);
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
  let state = survey.getState();
  let acting = false;
  let submitting = false;
  let submitError: string | null = null;
  let destroyed = false;
  const initialTree = renderSurvey({
    def,
    state,
    locale: options.locale,
    unstyled: options.unstyled,
    prefilled,
    rejectedCount,
    optionOrder: (questionId) => survey.getOptionOrder(questionId),
    submitting,
    submitError,
  });
  const rootNode = createDomNode(doc, initialTree);
  if (!(rootNode instanceof HTMLElement)) throw new Error('surveysmith: invalid root node');
  const root = rootNode;
  let tree: VNode = initialTree;
  target.append(root);

  function paint(): void {
    if (destroyed) return;
    const nextTree = renderSurvey({
      def,
      state,
      locale: options.locale,
      unstyled: options.unstyled,
      prefilled,
      rejectedCount,
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      submitting,
      submitError,
    });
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

  function applyAnswer(action: () => void): void {
    withActing(action);
    state = survey.getState();
    paint();
  }

  const unsubscribe = survey.subscribe((next) => {
    if (destroyed) return;
    const previous = state;
    state = next;
    if (acting) return;
    const intent = focusIntent(previous, state);
    paint();
    focusIntentTarget(intent);
  });

  function proceed(): void {
    if (submitting || state.status !== 'in-progress') return;
    if (state.isLastPage) {
      withActing(() => survey.next());
      state = survey.getState();
      if (Object.keys(state.errors).length > 0) {
        paint();
        focusIntentTarget('error-summary');
        return;
      }
      if (state.status !== 'in-progress') {
        void submit();
        return;
      }
      return;
    }
    const previous = state;
    withActing(() => survey.next());
    state = survey.getState();
    paint();
    focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
  }

  function goBack(): void {
    if (!state.canGoBack || submitting || state.status !== 'in-progress') return;
    const previous = state;
    withActing(() => survey.back());
    state = survey.getState();
    paint();
    focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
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

  function onInput(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
    const otherHost = element.getAttribute(SV_ATTR.otherInput);
    if (otherHost !== null) {
      if (element.disabled) return;
      const value = element.value;
      applyAnswer(() => survey.setAnswer(`${otherHost}.other`, value));
      return;
    }
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || (type !== 'text' && type !== 'longtext')) return;
    const value = element.value;
    applyAnswer(() => survey.setAnswer(questionId, value));
  }

  function onChange(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    if (!(element instanceof HTMLInputElement)) return;
    if (element.type !== 'radio' && element.type !== 'checkbox') return;
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || type === null) return;
    if (type === 'single') {
      const value = element.value;
      applyAnswer(() => survey.setAnswer(questionId, value));
      return;
    }
    if (type === 'multi') {
      const values = [...questionHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
        .filter((input) => input.checked)
        .map((input) => input.value);
      applyAnswer(() => survey.setAnswer(questionId, values));
      return;
    }
    if (type === 'agree') {
      const value = element.value === 'na' ? 'na' : Number(element.value);
      applyAnswer(() => survey.setAnswer(questionId, value));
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
      applyAnswer(() => survey.setAnswer(questionId, next));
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
          targetElement.focus({ preventScroll: true });
          targetElement.scrollIntoView({ block: 'center' });
        }
        return;
      }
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

  target.addEventListener('input', onInput);
  target.addEventListener('change', onChange);
  target.addEventListener('click', onClick);
  target.addEventListener('submit', onSubmitForm);

  return {
    survey,
    destroy() {
      destroyed = true;
      unsubscribe();
      target.removeEventListener('input', onInput);
      target.removeEventListener('change', onChange);
      target.removeEventListener('click', onClick);
      target.removeEventListener('submit', onSubmitForm);
      root.remove();
    },
  };
}

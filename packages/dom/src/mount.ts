import type {
  Answers,
  HiddenValues,
  Issue,
  Question,
  QuestionType,
  State,
  Submission,
  Survey,
  SurveyDefinition,
} from '@surveysmith/core';
import { createSurvey, hashDefinition, validateSubmission } from '@surveysmith/core';
import { parsePrefill } from '@surveysmith/core/agent';
import { SV_ATTR } from './contract';
import { focusIntent, pageSignature, type FocusIntent } from './focus';
import { readHiddenFields } from './query';
import { progressText, renderSurvey } from './render';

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

function errorSignature(state: State): string {
  return Object.entries(state.errors)
    .map(([id, issues]) => `${id}:${issues.map((issue) => `${issue.code}@${issue.path}`).join(',')}`)
    .join(';');
}

function stateViewKey(state: State): string {
  return `${pageSignature(state)}\u0000${errorSignature(state)}`;
}

function toElement(template: HTMLTemplateElement): HTMLElement {
  const element = template.content.firstElementChild;
  if (!(element instanceof HTMLElement)) throw new Error('surveysmith: empty render');
  return element;
}

export function mount(target: HTMLElement, def: SurveyDefinition, options: MountOptions): MountedSurvey {
  const doc = target.ownerDocument;
  const fragment = options.prefill ?? (typeof globalThis.location === 'undefined' ? '' : globalThis.location.hash);
  const parsed = parsePrefill(def, fragment);
  const parsedRejected: Issue[] = parsed.rejected;
  const prefilled: Answers = parsed.answers;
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
  let root: HTMLElement | null = null;
  let acting = false;
  let submitting = false;
  let submitError: string | null = null;
  let destroyed = false;

  function paint(preserveFocus: boolean): void {
    if (destroyed) return;
    const active = preserveFocus && root !== null ? doc.activeElement : null;
    let activeId = '';
    let selectionStart: number | null = null;
    let selectionEnd: number | null = null;
    if (active instanceof HTMLElement && root !== null && root.contains(active) && active.id !== '') {
      activeId = active.id;
      if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
        try {
          selectionStart = active.selectionStart;
          selectionEnd = active.selectionEnd;
        } catch {
          selectionStart = null;
          selectionEnd = null;
        }
      }
    }
    const template = doc.createElement('template');
    template.innerHTML = renderSurvey({
      def,
      state,
      locale: options.locale,
      unstyled: options.unstyled,
      prefilled,
      rejected: parsedRejected,
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      submitting,
      submitError,
    });
    const nextRoot = toElement(template);
    if (root?.parentNode) root.replaceWith(nextRoot);
    else target.append(nextRoot);
    root = nextRoot;
    if (activeId !== '') {
      const restored = root.querySelector<HTMLElement>(`#${activeId}`);
      if (restored) {
        restored.focus();
        if (
          selectionStart !== null &&
          selectionEnd !== null &&
          (restored instanceof HTMLInputElement || restored instanceof HTMLTextAreaElement)
        ) {
          try {
            restored.setSelectionRange(selectionStart, selectionEnd);
          } catch {
            // Some input types do not expose a text selection.
          }
        }
      }
    }
  }

  function focusIntentTarget(intent: FocusIntent): void {
    if (root === null || intent === null) return;
    const element =
      intent === 'error-summary'
        ? root.querySelector<HTMLElement>(`[${SV_ATTR.errorSummary}]`)
        : root.querySelector<HTMLElement>(`[${SV_ATTR.pageHeading}]`);
    if (element) element.focus();
  }

  function updateDynamic(): void {
    if (root === null) return;
    const progress = root.querySelector<HTMLElement>(`[${SV_ATTR.progress}]`);
    if (progress) progress.textContent = progressText(state.progress);
  }

  function withActing(action: () => void): void {
    acting = true;
    try {
      action();
    } finally {
      acting = false;
    }
  }

  function applyAnswer(action: () => void, forceRender: boolean): void {
    const previous = state;
    withActing(action);
    state = survey.getState();
    if (forceRender || stateViewKey(previous) !== stateViewKey(state)) paint(true);
    else updateDynamic();
  }

  const unsubscribe = survey.subscribe((next) => {
    if (destroyed) return;
    const previous = state;
    state = next;
    if (acting) return;
    const intent = focusIntent(previous, state);
    paint(true);
    focusIntentTarget(intent);
  });

  function proceed(): void {
    if (submitting) return;
    if (state.status !== 'in-progress') {
      void submit();
      return;
    }
    if (state.isLastPage) {
      const previous = state;
      withActing(() => survey.next());
      state = survey.getState();
      if (Object.keys(state.errors).length > 0) {
        paint(false);
        focusIntentTarget('error-summary');
        return;
      }
      if (state.status !== 'in-progress') {
        void submit();
        return;
      }
      paint(false);
      focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
      return;
    }
    const previous = state;
    withActing(() => survey.next());
    state = survey.getState();
    paint(false);
    focusIntentTarget(
      Object.keys(state.errors).length > 0 ? 'error-summary' : (focusIntent(previous, state) ?? 'page-heading'),
    );
  }

  function goBack(): void {
    if (!state.canGoBack || submitting) return;
    const previous = state;
    withActing(() => survey.back());
    state = survey.getState();
    paint(false);
    focusIntentTarget(focusIntent(previous, state) ?? 'page-heading');
  }

  async function submit(): Promise<void> {
    if (submitting) return;
    submitting = true;
    submitError = null;
    paint(false);
    focusIntentTarget('page-heading');
    try {
      const hash = options.definitionHash ?? (await hashDefinition(def));
      const submission = survey.toSubmission(hash);
      const validation = validateSubmission(def, submission, { types: options.types });
      if (!validation.ok) {
        submitting = false;
        submitError = 'Your answers could not be submitted. Please try again.';
        paint(false);
        focusIntentTarget('error-summary');
        return;
      }
      await options.onSubmit(submission);
      submitting = false;
      submitError = null;
      paint(false);
      focusIntentTarget('page-heading');
    } catch {
      submitting = false;
      submitError = 'Your answers could not be submitted. Please try again.';
      paint(false);
      focusIntentTarget('error-summary');
    }
  }

  function onInput(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || root === null || !root.contains(element)) return;
    if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement)) return;
    const otherHost = element.getAttribute(SV_ATTR.otherInput);
    if (otherHost !== null) {
      if (element.disabled) return;
      const value = element.value;
      applyAnswer(() => survey.setAnswer(`${otherHost}.other`, value), false);
      return;
    }
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || (type !== 'text' && type !== 'longtext')) return;
    const value = element.value;
    applyAnswer(() => survey.setAnswer(questionId, value), false);
  }

  function onChange(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || root === null || !root.contains(element)) return;
    if (!(element instanceof HTMLInputElement)) return;
    if (element.type !== 'radio' && element.type !== 'checkbox') return;
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || type === null) return;
    if (type === 'single') {
      const value = element.value;
      applyAnswer(() => survey.setAnswer(questionId, value), true);
      return;
    }
    if (type === 'multi') {
      const values = [...questionHost.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
        .filter((input) => input.checked)
        .map((input) => input.value);
      applyAnswer(() => survey.setAnswer(questionId, values), true);
      return;
    }
    if (type === 'agree') {
      const value = element.value === 'na' ? 'na' : Number(element.value);
      applyAnswer(() => survey.setAnswer(questionId, value), true);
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
      applyAnswer(() => survey.setAnswer(questionId, next), true);
    }
  }

  function onClick(event: Event): void {
    const element = event.target;
    if (!(element instanceof Element) || root === null || !root.contains(element)) return;
    const button = element.closest(`[${SV_ATTR.action}]`);
    if (button === null || !(button instanceof HTMLButtonElement)) return;
    const action = button.getAttribute(SV_ATTR.action);
    if (action === 'back') goBack();
    else if (action === 'retry') void submit();
  }

  function onSubmitForm(event: SubmitEvent): void {
    const element = event.target;
    if (!(element instanceof HTMLFormElement) || root === null || !root.contains(element)) return;
    event.preventDefault();
    proceed();
  }

  target.addEventListener('input', onInput);
  target.addEventListener('change', onChange);
  target.addEventListener('click', onClick);
  target.addEventListener('submit', onSubmitForm);
  paint(false);

  return {
    survey,
    destroy() {
      destroyed = true;
      unsubscribe();
      target.removeEventListener('input', onInput);
      target.removeEventListener('change', onChange);
      target.removeEventListener('click', onClick);
      target.removeEventListener('submit', onSubmitForm);
      if (root) root.remove();
      root = null;
    },
  };
}

import type { Issue, Question, State, Survey } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from './contract.js';
import { focusCustomControl, type Controls } from './custom-control.js';
import { answerAt, resolveLocalizedText } from './render.js';

type ApplyAnswer = (id: string, value: unknown, keepRankingStatus?: boolean) => void;

export function collectBadInputs(root: HTMLElement, questionById: Map<string, Question>): Record<string, Issue[]> {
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

export function onWheel(root: HTMLElement, doc: Document) {
  return (event: WheelEvent): void => {
    const element = event.target;
    if (
      element instanceof HTMLInputElement &&
      element.type === 'number' &&
      element === doc.activeElement &&
      root.contains(element)
    ) {
      element.blur();
    }
  };
}

export function onSubmitForm(root: HTMLElement, proceed: () => void) {
  return (event: SubmitEvent): void => {
    const element = event.target;
    if (!(element instanceof HTMLFormElement) || !root.contains(element)) return;
    event.preventDefault();
    proceed();
  };
}

export function createInputSync(getState: () => State, applyAnswer: ApplyAnswer, clearErrors: () => void) {
  return (element: HTMLInputElement | HTMLTextAreaElement, questionId: string, type: string): void => {
    const current = answerAt(getState().answers, questionId);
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
    clearErrors();
  };
}

export function onInput(
  root: HTMLElement,
  applyAnswer: ApplyAnswer,
  syncInputAnswer: ReturnType<typeof createInputSync>,
) {
  return (event: Event): void => {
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
  };
}

export function onChange(
  root: HTMLElement,
  questionById: Map<string, Question>,
  survey: Survey,
  applyAnswer: ApplyAnswer,
  syncInputAnswer: ReturnType<typeof createInputSync>,
  setMotion: (enabled: boolean) => void,
) {
  return (event: Event): void => {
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
  };
}

export function onKeyUp(
  root: HTMLElement,
  getState: () => State,
  viewState: () => State,
  syncInputAnswer: ReturnType<typeof createInputSync>,
) {
  return (event: KeyboardEvent): void => {
    const element = event.target;
    if (!(element instanceof HTMLInputElement) || !root.contains(element) || element.type !== 'date') return;
    const questionHost = element.closest(`[${SV_ATTR.type}]`);
    if (questionHost === null) return;
    const questionId = questionHost.getAttribute(SV_ATTR.id);
    const type = questionHost.getAttribute(SV_ATTR.type);
    if (questionId === null || type !== 'date') return;
    const previous = answerAt(getState().answers, questionId);
    const previousValue = typeof previous === 'string' ? previous : '';
    const bad = element.validity.badInput;
    const errors = viewState().errors[questionId] ?? [];
    const hasInvalidDate = errors.some((issue) => issue.code === 'submission/invalid-date');
    if (bad === hasInvalidDate && previousValue === element.value) return;
    syncInputAnswer(element, questionId, type);
  };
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

export function createRankingMove(
  questionById: Map<string, Question>,
  options: { locale?: string },
  rankingStatus: Record<string, string>,
  clearRankingStatus: () => void,
  applyAnswer: ApplyAnswer,
) {
  return (button: HTMLButtonElement): void => {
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
  };
}

export function onClick(
  root: HTMLElement,
  controls: Controls,
  goBack: () => void,
  submit: () => Promise<void>,
  moveRanking: (button: HTMLButtonElement) => void,
) {
  function findById(id: string): HTMLElement | null {
    for (const element of root.querySelectorAll<HTMLElement>('[id]')) {
      if (element.id === id) return element;
    }
    return null;
  }

  return (event: MouseEvent): void => {
    const element = event.target;
    if (!(element instanceof Element) || !root.contains(element)) return;
    const summaryLink = element.closest(`.${SV_CLASS.errorSummaryLink}`);
    if (summaryLink !== null) {
      const href = summaryLink.getAttribute('href');
      if (href !== null && href.startsWith('#')) {
        event.preventDefault();
        const targetElement = findById(href.slice(1));
        if (targetElement) {
          focusCustomControl(controls, targetElement);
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
  };
}

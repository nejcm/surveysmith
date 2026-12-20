import type { Issue, Question, QuestionRanking, Survey, SurveyDefinition } from '@surveysmith/core';
import type { MouseEvent } from 'react';
import { SV_ATTR } from './contract.js';
import { findElementById } from './dom-effects.js';
import type { ControlElement, SurveyHandlers } from './render/context.js';
import { mergeGridRowAnswer, moveRankingItem, rankingMoveId } from '@surveysmith/core/adapter';
import { answerAt, authoredOptionIndex, orderedOptions, rankingOrder } from './render/prefill.js';

function controlWheel(question: Question, event: { currentTarget: HTMLInputElement }): void {
  if (question.type !== 'number') return;
  const element = event.currentTarget;
  if (element.ownerDocument.activeElement === element) element.blur();
}

export function createControlHandlers({
  survey,
  definition,
  locale,
  cell,
  applyAnswer,
  clearDisplayedErrors,
  setRankingStatus,
  requestFocusId,
}: {
  survey: Survey;
  definition: SurveyDefinition;
  locale: string | undefined;
  cell: {
    root: { value: HTMLElement | null };
    localErrors: { value: Record<string, Issue[]> | null };
  };
  applyAnswer(action: () => void, keepRankingStatus?: boolean): void;
  clearDisplayedErrors(): void;
  setRankingStatus(status: Record<string, string>): void;
  requestFocusId(id: string): void;
}): Omit<SurveyHandlers, 'formSubmit' | 'goBack' | 'retry' | 'motionToggle'> {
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
      const selected = new Set<unknown>(Array.isArray(current) ? current : []);
      if (selected.has(element.value)) selected.delete(element.value);
      else selected.add(element.value);
      const order = orderedOptions(question, survey.getOptionOrder(question.id)).map((option) => option.value);
      if (question.other === true) order.push('other');
      const values = order.filter((value) => selected.has(value));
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
      const next = mergeGridRowAnswer(question, survey.getState().answers[questionId], rowValue, element.value);
      applyAnswer(() => survey.setAnswer(questionId, next));
    }
  }

  function otherInput(questionId: string, value: string): void {
    applyAnswer(() => survey.setAnswer(`${questionId}.other`, value));
  }

  function rankMove(question: Question, value: string, direction: 'up' | 'down'): void {
    if (question.type !== 'ranking') return;
    const ranking = question as QuestionRanking;
    const values = rankingOrder(ranking, survey.getState().answers).map((option) => option.value);
    const moved = moveRankingItem(ranking, values, value, direction, locale);
    if (moved === null) return;
    setRankingStatus({ [ranking.id]: moved.status });
    applyAnswer(() => survey.setAnswer(ranking.id, moved.values), true);
    requestFocusId(rankingMoveId(definition, ranking.id, authoredOptionIndex(ranking, value), direction));
  }

  function summaryClick(targetId: string, event: MouseEvent<HTMLAnchorElement>): void {
    event.preventDefault();
    const target = findElementById(cell.root.value, targetId);
    if (target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView({ block: 'center' });
    }
  }

  return {
    setAnswer: (id, value) => applyAnswer(() => survey.setAnswer(id, value)),
    otherInput,
    controlInput,
    controlChange,
    controlKeyUp,
    controlWheel,
    rankMove,
    summaryClick,
  };
}

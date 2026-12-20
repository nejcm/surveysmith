import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { QuestionNumber } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { QuestionMeta, RequiredTitle, SyncedInput } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { questionAttrs, questionChrome } from '../errors.js';
import { textInputId } from '@surveysmith/core/adapter';
import { answerAt, prefilledKeyMatches } from '../prefill.js';
import { markAttr } from '../shared.js';

export function NumberRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionNumber;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
  const numeric =
    question.step !== undefined &&
    Number.isInteger(question.step) &&
    question.min !== undefined &&
    question.min >= 0 &&
    Number.isInteger(question.min) &&
    (question.max === undefined || question.max >= 0);
  return createElement(
    'div',
    { className: SV_CLASS.question, ...questionAttrs(question, chrome) },
    createElement(
      'label',
      { className: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, htmlFor: inputId },
      createElement(RequiredTitle, { chrome }),
    ),
    createElement(QuestionMeta, { chrome }),
    createElement(SyncedInput, {
      value,
      className: SV_CLASS.textInput,
      type: 'number',
      id: inputId,
      name: `${chrome.prefix}-${question.id}`,
      min: question.min === undefined ? undefined : String(question.min),
      max: question.max === undefined ? undefined : String(question.max),
      step: question.step === undefined ? 'any' : String(question.step),
      inputMode: numeric ? 'numeric' : 'decimal',
      required: chrome.required,
      'aria-invalid': markAttr(chrome.errors.length > 0),
      [SV_ATTR.prefilled]: markAttr(prefilled),
      'aria-describedby': chrome.describedBy,
      onInput: (event) => ctx.handlers.controlChange(question, event),
      onChange: (event) => ctx.handlers.controlChange(question, event),
      onWheel: (event) => ctx.handlers.controlWheel(question, event),
    }),
  );
}

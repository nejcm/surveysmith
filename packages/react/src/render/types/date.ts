import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { QuestionDate } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { QuestionMeta, RequiredTitle, SyncedInput } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { questionAttrs, questionChrome } from '../errors.js';
import { textInputId } from '@surveysmith/core/adapter';
import { answerAt, prefilledKeyMatches } from '../prefill.js';
import { markAttr } from '../shared.js';

export function DateRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionDate;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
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
      type: 'date',
      id: inputId,
      name: `${chrome.prefix}-${question.id}`,
      placeholder: 'YYYY-MM-DD',
      required: chrome.required,
      'aria-invalid': markAttr(chrome.errors.length > 0),
      [SV_ATTR.prefilled]: markAttr(prefilled),
      'aria-describedby': chrome.describedBy,
      onInput: (event) => ctx.handlers.controlChange(question, event),
      onChange: (event) => ctx.handlers.controlChange(question, event),
      onKeyUp: (event) => ctx.handlers.controlKeyUp(question, event),
    }),
  );
}

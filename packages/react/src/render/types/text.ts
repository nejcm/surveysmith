import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { Question } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { QuestionMeta, RequiredTitle } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { questionAttrs, questionChrome } from '../errors.js';
import { textInputId } from '@surveysmith/core/adapter';
import { answerAt, prefilledKeyMatches } from '../prefill.js';
import { markAttr } from '../shared.js';

type QuestionText = Extract<Question, { type: 'text' }>;

export function TextRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionText;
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
    createElement('input', {
      className: SV_CLASS.textInput,
      type: question.format === 'email' ? 'email' : 'text',
      id: inputId,
      name: `${chrome.prefix}-${question.id}`,
      value,
      'aria-required': chrome.required ? 'true' : undefined,
      'aria-invalid': markAttr(chrome.errors.length > 0),
      [SV_ATTR.prefilled]: markAttr(prefilled),
      'aria-describedby': chrome.describedBy,
      onChange: (event: { currentTarget: HTMLInputElement }) => ctx.handlers.controlInput(question, event),
    }),
  );
}

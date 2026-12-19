import { createElement } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import type { QuestionRating } from '@surveysmith/core';
import { SV_CLASS } from '../../contract.js';
import { ChoiceQuestion } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { answerAt, markAttr, optionInputId, prefilledKeyMatches, questionChrome } from '../shared.js';

type ControlProps = InputHTMLAttributes<HTMLInputElement> & { 'data-sv-prefilled'?: string | undefined };

export function RatingRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionRating;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const invalid = chrome.errors.length > 0;
  const max = question.max ?? 5;
  const optionNodes: ReactNode[] = [];
  for (let value = 1; value <= max; value += 1) {
    const controlProps: ControlProps = {
      className: SV_CLASS.optionInput,
      type: 'radio',
      id: optionInputId(input.def, question.id, value - 1),
      name: `${chrome.prefix}-${question.id}`,
      value: String(value),
      required: chrome.required,
      'aria-invalid': markAttr(invalid),
      'aria-label': `${value} of ${max}`,
      'data-sv-prefilled': markAttr(prefilledBase && prefilledValue === value),
      'aria-describedby': chrome.describedBy,
      checked: selected === value,
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    optionNodes.push(
      createElement(
        'label',
        { className: SV_CLASS.option, 'data-sv-value': String(value), key: `option-${value}` },
        createElement('input', controlProps),
        createElement('span', { className: SV_CLASS.agreeValue }, String(value)),
      ),
    );
  }
  return createElement(ChoiceQuestion, { question, chrome, optionsClass: SV_CLASS.scale }, optionNodes);
}

import { createElement } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import type { QuestionBoolean } from '@surveysmith/core';
import { SV_CLASS } from '../../contract.js';
import { ChoiceQuestion } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { answerAt, markAttr, optionInputId, prefilledKeyMatches, questionChrome } from '../shared.js';

type ControlProps = InputHTMLAttributes<HTMLInputElement> & { 'data-sv-prefilled'?: string | undefined };

const CHOICES: Array<{ value: boolean; label: string }> = [
  { value: true, label: 'Yes' },
  { value: false, label: 'No' },
];

export function BooleanRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionBoolean;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const invalid = chrome.errors.length > 0;
  const optionNodes: ReactNode[] = CHOICES.map((choice, index) => {
    const controlProps: ControlProps = {
      className: SV_CLASS.optionInput,
      type: 'radio',
      id: optionInputId(input.def, question.id, index),
      name: `${chrome.prefix}-${question.id}`,
      value: String(choice.value),
      required: chrome.required,
      'aria-invalid': markAttr(invalid),
      'data-sv-prefilled': markAttr(prefilledValue === choice.value),
      'aria-describedby': chrome.describedBy,
      checked: selected === choice.value,
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    return createElement(
      'label',
      { className: SV_CLASS.option, 'data-sv-value': String(choice.value), key: `option-${choice.value}` },
      createElement('input', controlProps),
      createElement('span', { className: SV_CLASS.optionLabel }, choice.label),
    );
  });
  return createElement(ChoiceQuestion, { question, chrome, optionsClass: '' }, optionNodes);
}

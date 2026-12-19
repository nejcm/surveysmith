import { createElement } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import type { QuestionAgree } from '@surveysmith/core';
import { SV_CLASS } from '../../contract.js';
import { ChoiceQuestion } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import {
  AGREE_LABELS,
  agreeInputId,
  answerAt,
  markAttr,
  prefilledKeyMatches,
  questionChrome,
  resolveLocalizedText,
} from '../shared.js';

type ControlProps = InputHTMLAttributes<HTMLInputElement> & { 'data-sv-prefilled'?: string | undefined };

export function AgreeRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionAgree;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const invalid = chrome.errors.length > 0;
  const optionNodes: ReactNode[] = AGREE_LABELS.map((label, index) => {
    const value = index + 1;
    const controlProps: ControlProps = {
      className: SV_CLASS.optionInput,
      type: 'radio',
      id: agreeInputId(input.def, question.id, value),
      name: `${chrome.prefix}-${question.id}`,
      value: String(value),
      required: chrome.required,
      'aria-invalid': markAttr(invalid),
      'data-sv-prefilled': markAttr(prefilledBase && prefilledValue === value),
      'aria-describedby': chrome.describedBy,
      checked: selected === value,
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    return createElement(
      'label',
      { className: SV_CLASS.option, 'data-sv-value': String(value), key: `option-${value}` },
      createElement('input', controlProps),
      createElement('span', { className: SV_CLASS.agreeValue, 'aria-hidden': 'true' }, String(value)),
      createElement('span', { className: SV_CLASS.optionLabel }, label),
    );
  });
  if (question.naOption !== undefined) {
    const controlProps: ControlProps = {
      className: SV_CLASS.optionInput,
      type: 'radio',
      id: agreeInputId(input.def, question.id, 'na'),
      name: `${chrome.prefix}-${question.id}`,
      value: 'na',
      required: chrome.required,
      'aria-invalid': markAttr(invalid),
      'data-sv-prefilled': markAttr(prefilledBase && prefilledValue === 'na'),
      'aria-describedby': chrome.describedBy,
      checked: selected === 'na',
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    optionNodes.push(
      createElement(
        'label',
        { className: SV_CLASS.option, 'data-sv-value': 'na', key: 'option-na' },
        createElement('input', controlProps),
        createElement(
          'span',
          { className: SV_CLASS.optionLabel },
          resolveLocalizedText(question.naOption.label, input.locale),
        ),
      ),
    );
  }
  return createElement(ChoiceQuestion, { question, chrome, optionsClass: SV_CLASS.agree }, optionNodes);
}

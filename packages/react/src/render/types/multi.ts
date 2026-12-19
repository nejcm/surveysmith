import { createElement } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';
import type { QuestionMulti } from '@surveysmith/core';
import { SV_CLASS } from '../../contract.js';
import { ChoiceQuestion, OtherField } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import {
  answerAt,
  arrayContains,
  authoredOptionIndex,
  baseErrorKeys,
  markAttr,
  optionInputId,
  orderedOptions,
  prefilledKeyMatches,
  questionChrome,
  resolveLocalizedText,
} from '../shared.js';

type ControlProps = InputHTMLAttributes<HTMLInputElement> & { 'data-sv-prefilled'?: string | undefined };

export function MultiRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionMulti;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const selectedOther = arrayContains(selected, 'other');
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const errors = baseErrorKeys(question.id, chrome.errors);
  const optionNodes: ReactNode[] = orderedOptions(question, input.optionOrder).map((option) => {
    const optionIndex = authoredOptionIndex(question, option.value);
    const inputId = optionInputId(input.def, question.id, optionIndex);
    const controlProps: ControlProps = {
      className: SV_CLASS.optionInput,
      type: 'checkbox',
      id: inputId,
      name: `${chrome.prefix}-${question.id}`,
      value: option.value,
      'aria-invalid': markAttr(errors.base),
      'data-sv-prefilled': markAttr(prefilledBase && arrayContains(prefilledValue, option.value)),
      'aria-describedby': chrome.describedBy,
      checked: arrayContains(selected, option.value),
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    return createElement(
      'label',
      { className: SV_CLASS.option, 'data-sv-value': option.value, key: `option-${optionIndex}` },
      createElement('input', controlProps),
      createElement('span', { className: SV_CLASS.optionLabel }, resolveLocalizedText(option.label, input.locale)),
    );
  });
  if (question.other === true) {
    const otherProps: ControlProps = {
      className: SV_CLASS.optionInput,
      type: 'checkbox',
      id: `${chrome.prefix}-${question.id}-other-option`,
      name: `${chrome.prefix}-${question.id}`,
      value: 'other',
      'aria-invalid': markAttr(errors.base),
      'data-sv-prefilled': markAttr(prefilledBase && arrayContains(prefilledValue, 'other')),
      'aria-describedby': chrome.describedBy,
      checked: selectedOther,
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    optionNodes.push(
      createElement(
        'label',
        { className: SV_CLASS.option, 'data-sv-value': 'other', key: 'option-other' },
        createElement('input', otherProps),
        createElement('span', { className: SV_CLASS.optionLabel }, 'Other'),
      ),
      createElement(OtherField, {
        key: 'other-field',
        question,
        chrome,
        selectedOther,
        otherInvalid: errors.other,
        ctx,
      }),
    );
  }
  return createElement(ChoiceQuestion, { question, chrome, optionsClass: '' }, optionNodes);
}

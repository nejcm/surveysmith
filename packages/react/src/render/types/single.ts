import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { QuestionSingle } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { ChoiceQuestion, OtherField, type OptionControlProps } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { baseErrorKeys, questionChrome } from '../errors.js';
import { optionInputId, otherOptionId } from '@surveysmith/core/adapter';
import { answerAt, authoredOptionIndex, orderedOptions, prefilledKeyMatches } from '../prefill.js';
import { markAttr, resolveLocalizedText } from '../shared.js';

export function SingleRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionSingle;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const selectedOther = selected === 'other';
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const errors = baseErrorKeys(question.id, chrome.errors);
  const optionNodes: ReactNode[] = orderedOptions(question, input.optionOrder?.(question.id)).map((option) => {
    const optionIndex = authoredOptionIndex(question, option.value);
    const inputId = optionInputId(input.def, question.id, optionIndex);
    const controlProps: OptionControlProps = {
      className: SV_CLASS.optionInput,
      type: 'radio',
      id: inputId,
      name: `${chrome.prefix}-${question.id}`,
      value: option.value,
      required: chrome.required,
      'aria-invalid': markAttr(errors.base),
      [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === option.value),
      'aria-describedby': chrome.describedBy,
      checked: selected === option.value,
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    return createElement(
      'label',
      { className: SV_CLASS.option, [SV_ATTR.value]: option.value, key: `option-${optionIndex}` },
      createElement('input', controlProps),
      createElement('span', { className: SV_CLASS.optionLabel }, resolveLocalizedText(option.label, input.locale)),
    );
  });
  if (question.other === true) {
    const otherProps: OptionControlProps = {
      className: SV_CLASS.optionInput,
      type: 'radio',
      id: otherOptionId(input.def, question.id),
      name: `${chrome.prefix}-${question.id}`,
      value: 'other',
      required: chrome.required,
      'aria-invalid': markAttr(errors.base),
      [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === 'other'),
      'aria-describedby': chrome.describedBy,
      checked: selectedOther,
      onChange: (event) => ctx.handlers.controlChange(question, event),
    };
    optionNodes.push(
      createElement(
        'label',
        { className: SV_CLASS.option, [SV_ATTR.value]: 'other', key: 'option-other' },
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

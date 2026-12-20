import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { QuestionSlider } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { QuestionMeta, RequiredTitle } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { questionAttrs, questionChrome } from '../errors.js';
import { sliderNoneId, textInputId } from '@surveysmith/core/adapter';
import { answerAt, prefilledKeyMatches } from '../prefill.js';
import { markAttr } from '../shared.js';

export function SliderRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionSlider;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const hasAnswer = typeof raw === 'number' && Number.isFinite(raw);
  const rangeValue = hasAnswer ? raw : question.min;
  const display = hasAnswer ? String(raw) : 'No answer';
  const inputId = textInputId(input.def, question.id);
  const outputId = `${chrome.prefix}-${question.id}-value`;
  const noneId = sliderNoneId(input.def, question.id);
  const labelId = `${chrome.prefix}-${question.id}-label`;
  const noneLabelId = `${chrome.prefix}-${question.id}-none-label`;
  const prefilled = prefilledKeyMatches(input, question, question.id);
  return createElement(
    'div',
    { className: SV_CLASS.question, ...questionAttrs(question, chrome) },
    createElement(
      'label',
      { className: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, htmlFor: inputId, id: labelId },
      createElement(RequiredTitle, { chrome }),
    ),
    createElement(QuestionMeta, { chrome }),
    createElement(
      'div',
      { className: SV_CLASS.slider },
      createElement('input', {
        id: inputId,
        name: `${chrome.prefix}-${question.id}`,
        type: 'range',
        min: String(question.min),
        max: String(question.max),
        step: String(question.step ?? 1),
        value: String(rangeValue),
        'aria-valuetext': display,
        'aria-invalid': markAttr(chrome.errors.length > 0),
        [SV_ATTR.prefilled]: markAttr(prefilled),
        'aria-describedby': chrome.describedBy,
        onChange: (event) => ctx.handlers.controlChange(question, event),
      }),
      createElement('output', { className: SV_CLASS.sliderValue, id: outputId, htmlFor: inputId }, display),
    ),
    createElement(
      'label',
      { className: SV_CLASS.option },
      createElement('input', {
        className: SV_CLASS.optionInput,
        type: 'checkbox',
        id: noneId,
        [SV_ATTR.sliderNone]: question.id,
        'aria-labelledby': `${noneLabelId} ${labelId}`,
        'aria-describedby': chrome.describedBy,
        checked: !hasAnswer,
        onChange: (event) => ctx.handlers.controlChange(question, event),
      }),
      createElement('span', { className: SV_CLASS.optionLabel, id: noneLabelId }, 'No answer'),
    ),
  );
}

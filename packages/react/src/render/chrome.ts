import { createElement, useCallback, useEffect, useState } from 'react';
import type { InputHTMLAttributes, MouseEvent, ReactNode } from 'react';
import type { Question } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../contract.js';
import type { RenderContext } from './context.js';
import { errorGroups, questionAttrs, type QuestionChrome } from './errors.js';
import { otherInputId, surveyPrefix } from '@surveysmith/core/adapter';
import { answerAt, prefilledKeyMatches } from './prefill.js';
import type { RenderInput, RenderableQuestion } from './shared.js';

const h = createElement;

export type SyncedInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue'> & {
  value: string;
  [SV_ATTR.prefilled]?: string | undefined;
};

export type OptionControlProps = InputHTMLAttributes<HTMLInputElement> & {
  [SV_ATTR.prefilled]?: string | undefined;
};

class InputElementRef {
  private element: HTMLInputElement | null = null;
  get(): HTMLInputElement | null {
    return this.element;
  }
  set(element: HTMLInputElement | null): void {
    this.element = element;
  }
}

export function SyncedInput({ value, ...props }: SyncedInputProps): ReactNode {
  const [initial] = useState(value);
  const [elementRef] = useState(() => new InputElementRef());
  const attachRef = useCallback(
    (element: HTMLInputElement | null) => {
      elementRef.set(element);
    },
    [elementRef],
  );
  useEffect(() => {
    const input = elementRef.get();
    if (input === null) return;
    const active = input.ownerDocument.activeElement === input;
    const isBad = input.validity.badInput;
    const skip = active && !(isBad && value !== '');
    if (!skip && input.value !== value) input.value = value;
  });
  return h('input', { ...props, defaultValue: initial, ref: attachRef });
}

export function RequiredTitle({ chrome }: { chrome: QuestionChrome }): ReactNode {
  if (!chrome.required) return chrome.titleText;
  return [
    chrome.titleText,
    h('span', { className: SV_CLASS.required, 'aria-hidden': 'true', key: 'required-mark' }, ' *'),
    h('span', { className: SV_CLASS.visuallyHidden, key: 'required-sr' }, ' (required)'),
  ];
}

export function QuestionMeta({ chrome }: { chrome: QuestionChrome }): ReactNode {
  const nodes: ReactNode[] = [];
  if (chrome.descriptionText !== '') {
    nodes.push(
      h(
        'p',
        { className: SV_CLASS.questionDescription, id: chrome.descriptionId, key: 'description' },
        chrome.descriptionText,
      ),
    );
  }
  if (chrome.prefilled) {
    nodes.push(
      h(
        'p',
        { className: SV_CLASS.prefilledNote, id: chrome.prefilledId, key: 'prefilled-note' },
        'Prefilled — please review',
      ),
    );
  }
  if (chrome.messages.length > 0) {
    nodes.push(h('p', { className: SV_CLASS.error, id: chrome.errorId, key: 'error' }, chrome.messages.join(' ')));
  }
  return nodes;
}

export function ChoiceQuestion({
  question,
  chrome,
  optionsClass,
  children,
}: {
  question: Question;
  chrome: QuestionChrome;
  optionsClass: string;
  children?: ReactNode;
}) {
  const className = optionsClass === '' ? SV_CLASS.options : `${SV_CLASS.options} ${optionsClass}`;
  return h(
    'div',
    { className: SV_CLASS.question, ...questionAttrs(question, chrome) },
    h(
      'fieldset',
      { className: SV_CLASS.fieldset },
      h('legend', { className: `${SV_CLASS.questionTitle} ${SV_CLASS.label}` }, h(RequiredTitle, { chrome })),
      h(QuestionMeta, { chrome }),
      h('div', { className }, children),
    ),
  );
}

export function OtherField({
  question,
  chrome,
  selectedOther,
  otherInvalid,
  ctx,
}: {
  question: Extract<Question, { type: 'single' | 'multi' }>;
  chrome: QuestionChrome;
  selectedOther: boolean;
  otherInvalid: boolean;
  ctx: RenderContext;
}) {
  const otherId = otherInputId(ctx.input.def, question.id);
  const raw = answerAt(ctx.input.state.answers, `${question.id}.other`);
  const text = typeof raw === 'string' ? raw : '';
  const prefilledOther = prefilledKeyMatches(ctx.input, question, `${question.id}.other`);
  const [field, setField] = useState({ synced: text, draft: text });
  let currentField = field;
  if (!selectedOther) {
    if (field.synced !== text || field.draft !== text) {
      currentField = { synced: text, draft: text };
      setField(currentField);
    }
  } else if (field.synced !== text) {
    currentField = { synced: text, draft: text };
    setField(currentField);
  }
  const draft = currentField.draft;
  return h(
    'div',
    {
      className: SV_CLASS.other,
      [SV_ATTR.otherFor]: question.id,
      hidden: !selectedOther,
    },
    h('label', { className: SV_CLASS.label, htmlFor: otherId }, 'Other (please specify)'),
    h('input', {
      className: `${SV_CLASS.textInput} ${SV_CLASS.otherInput}`,
      type: 'text',
      id: otherId,
      [SV_ATTR.otherInput]: question.id,
      value: draft,
      'aria-invalid': otherInvalid ? 'true' : undefined,
      [SV_ATTR.prefilled]: prefilledOther ? 'true' : undefined,
      'aria-describedby': chrome.describedBy,
      disabled: !selectedOther,
      onChange: (event: { currentTarget: HTMLInputElement }) => {
        const value = event.currentTarget.value;
        setField({ synced: value.trim(), draft: value });
        ctx.handlers.otherInput(question.id, value);
      },
    }),
  );
}

export function ErrorSummary({
  input,
  questionMap,
  ctx,
}: {
  input: RenderInput;
  questionMap: Map<string, RenderableQuestion>;
  ctx: RenderContext;
}): ReactNode {
  const groups = errorGroups(input, questionMap);
  if (groups.length === 0) return null;
  const titleId = `${surveyPrefix(input.def)}-error-summary-title`;
  return h(
    'div',
    {
      className: SV_CLASS.errorSummary,
      role: 'alert',
      tabIndex: -1,
      [SV_ATTR.errorSummary]: '',
      'aria-labelledby': titleId,
    },
    h('h2', { className: SV_CLASS.errorSummaryTitle, id: titleId }, 'There is a problem'),
    h(
      'ul',
      { className: SV_CLASS.errorSummaryList },
      groups.map((group) =>
        h(
          'li',
          { key: `summary-${group.targetId}` },
          h(
            'a',
            {
              className: SV_CLASS.errorSummaryLink,
              href: `#${group.targetId}`,
              onClick: (event: MouseEvent<HTMLAnchorElement>) => ctx.handlers.summaryClick(group.targetId, event),
            },
            `${group.title}: ${group.messages.join(' ')}`,
          ),
        ),
      ),
    ),
  );
}

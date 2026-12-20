import type { Question, QuestionMulti, QuestionSingle } from '@surveysmith/core';
import { otherInputId, surveyPrefix } from '@surveysmith/core/adapter';
import { SV_ATTR, SV_CLASS } from '../contract.js';
import type { VNode, VNodeChild, VNodeProps } from '../vdom.js';
import type { QuestionChrome, RenderInput } from './types.js';
import {
  answerAt,
  markAttr,
  prefilledKeyMatches,
  questionErrors,
  questionMessage,
  questionPrefilled,
  resolveLocalizedText,
} from './helpers.js';

type HOptions = {
  key?: string;
  attrs?: Record<string, string | undefined>;
  props?: VNodeProps;
  children?: VNodeChild[];
};

export function h(tag: string, options: HOptions = {}): VNode {
  const attrs: Record<string, string> = {};
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) {
      if (value !== undefined) attrs[name] = value;
    }
  }
  const result: VNode = { tag };
  if (options.key !== undefined) result.key = options.key;
  if (Object.keys(attrs).length > 0) result.attrs = attrs;
  if (options.props) result.props = options.props;
  if (options.children && options.children.length > 0) result.children = options.children;
  return result;
}

export function questionChrome(input: RenderInput, question: Question): QuestionChrome {
  const prefix = surveyPrefix(input.def);
  const id = question.id;
  const errors = questionErrors(input, question);
  const prefilled = questionPrefilled(input, question);
  const descriptionText =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  const descriptionId = `${prefix}-${id}-description`;
  const prefilledId = `${prefix}-${id}-prefilled`;
  const errorId = `${prefix}-${id}-error`;
  const messages = [...new Set(errors.map(questionMessage))];
  const required = question.required === true && question.type !== 'info';
  const titleText = resolveLocalizedText(question.title, input.locale);
  const titleChildren: VNodeChild[] = [titleText];
  if (required) {
    titleChildren.push(
      h('span', {
        key: 'required-mark',
        attrs: { class: SV_CLASS.required, 'aria-hidden': 'true' },
        children: [' *'],
      }),
      h('span', {
        key: 'required-sr',
        attrs: { class: SV_CLASS.visuallyHidden },
        children: [' (required)'],
      }),
    );
  }
  const descriptionNode =
    descriptionText === ''
      ? null
      : h('p', {
          key: 'description',
          attrs: { class: SV_CLASS.questionDescription, id: descriptionId },
          children: [descriptionText],
        });
  const prefilledNode = prefilled
    ? h('p', {
        key: 'prefilled-note',
        attrs: { class: SV_CLASS.prefilledNote, id: prefilledId },
        children: ['Prefilled — please review'],
      })
    : null;
  const errorNode =
    messages.length === 0
      ? null
      : h('p', {
          key: 'error',
          attrs: { class: SV_CLASS.error, id: errorId },
          children: [messages.join(' ')],
        });
  return {
    id,
    prefix,
    errors,
    prefilled,
    titleChildren,
    descriptionNode,
    prefilledNode,
    errorNode,
    describedBy:
      [
        descriptionText === '' ? null : descriptionId,
        prefilled ? prefilledId : null,
        errors.length === 0 ? null : errorId,
      ]
        .filter(Boolean)
        .join(' ') || undefined,
    required,
  };
}

export function questionAttrs(question: Question, chrome: QuestionChrome): Record<string, string | undefined> {
  return {
    [SV_ATTR.id]: chrome.id,
    [SV_ATTR.type]: question.type,
    [SV_ATTR.state]: chrome.errors.length > 0 ? 'error' : 'normal',
    [SV_ATTR.prefilled]: markAttr(chrome.prefilled),
  };
}

export function nonNullChildren(children: Array<VNode | null>): VNode[] {
  return children.filter((child): child is VNode => child !== null);
}

export function renderOtherField(
  input: RenderInput,
  question: QuestionSingle | QuestionMulti,
  chrome: QuestionChrome,
  selectedOther: boolean,
  otherInvalid: boolean,
): VNode {
  const otherId = otherInputId(input.def, question.id);
  const raw = answerAt(input.state.answers, `${question.id}.other`);
  const text = typeof raw === 'string' ? raw : '';
  const prefilledOther = prefilledKeyMatches(input, question, `${question.id}.other`);
  return h('div', {
    key: 'other-field',
    attrs: {
      class: SV_CLASS.other,
      [SV_ATTR.otherFor]: question.id,
    },
    props: { hidden: !selectedOther },
    children: [
      h('label', {
        key: 'other-label',
        attrs: { class: SV_CLASS.label, for: otherId },
        children: ['Other (please specify)'],
      }),
      h('input', {
        key: 'other-input',
        attrs: {
          class: `${SV_CLASS.textInput} ${SV_CLASS.otherInput}`,
          type: 'text',
          id: otherId,
          [SV_ATTR.otherInput]: question.id,
          value: text,
          'aria-invalid': markAttr(otherInvalid),
          [SV_ATTR.prefilled]: markAttr(prefilledOther),
          'aria-describedby': chrome.describedBy,
        },
        props: { disabled: !selectedOther },
      }),
    ],
  });
}

export function optionControl(attrs: Record<string, string | undefined>, checked: boolean): VNode {
  return h('input', {
    key: 'input',
    attrs,
    props: { checked },
  });
}

export function choiceQuestion(
  question: Question,
  chrome: QuestionChrome,
  optionsClass: string,
  optionsNodes: VNode[],
): VNode {
  const className = optionsClass === '' ? SV_CLASS.options : `${SV_CLASS.options} ${optionsClass}`;
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: [
      h('fieldset', {
        key: 'fieldset',
        attrs: { class: SV_CLASS.fieldset },
        children: nonNullChildren([
          h('legend', {
            key: 'legend',
            attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}` },
            children: chrome.titleChildren,
          }),
          chrome.descriptionNode,
          chrome.prefilledNode,
          chrome.errorNode,
          h('div', {
            key: 'options',
            attrs: { class: className },
            children: optionsNodes,
          }),
        ]),
      }),
    ],
  });
}

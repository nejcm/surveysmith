import type {
  Question,
  QuestionAgree,
  QuestionBoolean,
  QuestionGrid,
  QuestionMulti,
  QuestionNps,
  QuestionRanking,
  QuestionRating,
  QuestionSingle,
  QuestionSlider,
} from '@surveysmith/core';
import {
  agreeInputId,
  gridInputId,
  optionInputId,
  otherOptionId,
  rankingMoveId,
  sliderNoneId,
  textInputId,
} from '@surveysmith/core/adapter';
import { SV_ATTR, SV_CLASS } from '../contract.js';
import type { VNode } from '../vdom.js';
import type { HeadingTag, RenderInput, RenderableQuestion, TreeInput } from './types.js';
import {
  AGREE_LABELS,
  answerAt,
  arrayContains,
  authoredOptionIndex,
  baseErrorKeys,
  gridRowAnswer,
  gridRowInvalid,
  isRecord,
  markAttr,
  orderedOptions,
  prefilledKeyMatches,
  rankingOrder,
  resolveLocalizedText,
} from './helpers.js';
import {
  choiceQuestion,
  h,
  nonNullChildren,
  optionControl,
  questionAttrs,
  questionChrome,
  renderOtherField,
} from './chrome.js';

function renderChoices(
  input: RenderInput,
  question: QuestionSingle | QuestionMulti | QuestionAgree | QuestionBoolean | QuestionRating | QuestionNps,
): VNode {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id) ? input.prefilled?.[question.id] : undefined;
  const errors = baseErrorKeys(question.id, chrome.errors);
  const multi = question.type === 'multi';
  const matches = (answer: unknown, value: string | number | boolean) =>
    multi && typeof value === 'string' ? arrayContains(answer, value) : answer === value;
  const nodes: VNode[] = [];
  function option(
    value: string | number | boolean,
    key: string | number,
    id: string,
    label?: string,
    ariaLabel?: string,
  ) {
    const text = String(value);
    nodes.push(
      h('label', {
        key: `option-${key}`,
        attrs: { class: SV_CLASS.option, [SV_ATTR.value]: text },
        children: nonNullChildren([
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: multi ? 'checkbox' : 'radio',
              id,
              name: `${chrome.prefix}-${question.id}`,
              value: text,
              required: !multi && chrome.required ? '' : undefined,
              'aria-invalid': markAttr(errors.base),
              'aria-label': ariaLabel,
              [SV_ATTR.prefilled]: markAttr(matches(prefilled, value)),
              'aria-describedby': chrome.describedBy,
            },
            matches(selected, value),
          ),
          typeof value === 'number'
            ? h('span', {
                key: 'value',
                attrs: { class: SV_CLASS.agreeValue, 'aria-hidden': markAttr(label !== undefined) },
                children: [text],
              })
            : null,
          label === undefined
            ? null
            : h('span', { key: 'label', attrs: { class: SV_CLASS.optionLabel }, children: [label] }),
        ]),
      }),
    );
  }
  const id = (index: number) => optionInputId(input.def, question.id, index);
  switch (question.type) {
    case 'multi':
    case 'single':
      for (const item of orderedOptions(question, input.optionOrder?.(question.id))) {
        const index = authoredOptionIndex(question, item.value);
        option(item.value, index, id(index), resolveLocalizedText(item.label, input.locale));
      }
      if (question.other === true) {
        option('other', 'other', otherOptionId(input.def, question.id), 'Other');
        nodes.push(renderOtherField(input, question, chrome, matches(selected, 'other'), errors.other));
      }
      break;
    case 'boolean':
      option(true, 'true', id(0), 'Yes');
      option(false, 'false', id(1), 'No');
      break;
    case 'agree':
      AGREE_LABELS.forEach((label, index) =>
        option(index + 1, index + 1, agreeInputId(input.def, question.id, index + 1), label),
      );
      if (question.naOption)
        option(
          'na',
          'na',
          agreeInputId(input.def, question.id, 'na'),
          resolveLocalizedText(question.naOption.label, input.locale),
        );
      return choiceQuestion(question, chrome, SV_CLASS.agree, nodes);
    default: {
      const rating = question.type === 'rating';
      const min = rating ? 1 : 0;
      const max = rating ? (question.max ?? 5) : 10;
      for (let value = min; value <= max; value += 1)
        option(value, value, id(value - min), undefined, rating ? `${value} of ${max}` : undefined);
      return choiceQuestion(question, chrome, SV_CLASS.scale, nodes);
    }
  }
  return choiceQuestion(question, chrome, '', nodes);
}

function renderRanking(input: RenderInput, question: QuestionRanking): VNode {
  const chrome = questionChrome(input, question);
  const prefilled = chrome.prefilled;
  const order = rankingOrder(question, input.state.answers);
  const status =
    input.rankingStatus !== undefined && Object.hasOwn(input.rankingStatus, question.id)
      ? (input.rankingStatus[question.id] ?? '')
      : '';
  const count = order.length;
  const itemNodes: VNode[] = order.map((option, position) => {
    const index = authoredOptionIndex(question, option.value);
    const label = resolveLocalizedText(option.label, input.locale);
    const directionButton = (direction: 'up' | 'down', unavailable: boolean): VNode =>
      h('button', {
        key: direction,
        attrs: {
          type: 'button',
          class: `${SV_CLASS.button} ${SV_CLASS.rankingMove}`,
          id: rankingMoveId(input.def, question.id, index, direction),
          [SV_ATTR.rankMove]: direction,
          'aria-label': direction === 'up' ? `Move up ${label}` : `Move down ${label}`,
          'aria-disabled': unavailable ? 'true' : undefined,
          'aria-describedby': chrome.describedBy,
        },
        children: [direction === 'up' ? 'Move up' : 'Move down'],
      });
    return h('li', {
      key: `item-${option.value}`,
      attrs: { class: SV_CLASS.rankingItem, [SV_ATTR.value]: option.value },
      children: [
        h('span', {
          key: 'label',
          attrs: { class: SV_CLASS.rankingLabel },
          children: [label],
        }),
        directionButton('up', position === 0),
        directionButton('down', position === count - 1),
      ],
    });
  });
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
          h('ol', {
            key: 'ranking',
            attrs: { class: SV_CLASS.ranking, [SV_ATTR.prefilled]: markAttr(prefilled) },
            children: itemNodes,
          }),
          h('p', {
            key: 'status',
            attrs: { class: `${SV_CLASS.rankingStatus} ${SV_CLASS.visuallyHidden}`, role: 'status' },
            children: [status],
          }),
        ]),
      }),
    ],
  });
}

function renderField(input: TreeInput, question: Question): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const attrs = {
    class: SV_CLASS.textInput,
    id: inputId,
    name: `${chrome.prefix}-${question.id}`,
    'aria-invalid': markAttr(chrome.errors.length > 0),
    [SV_ATTR.prefilled]: markAttr(chrome.prefilled),
    'aria-describedby': chrome.describedBy,
  };
  const required = chrome.required ? '' : undefined;
  let control: VNode;
  switch (question.type) {
    case 'text':
      control = h('input', {
        key: 'control',
        attrs: {
          ...attrs,
          type: question.format === 'email' ? 'email' : 'text',
          value,
          'aria-required': markAttr(chrome.required),
        },
      });
      break;
    case 'longtext':
      control = h('textarea', {
        key: 'control',
        attrs: { ...attrs, class: SV_CLASS.textarea, rows: '4', 'aria-required': markAttr(chrome.required) },
        props: { value },
      });
      break;
    case 'dropdown': {
      const options: VNode[] = [
        h('option', { key: 'placeholder', attrs: { value: '' }, children: ['Select an option'] }),
        ...question.options.map((option, index) =>
          h('option', {
            key: `option-${index}`,
            attrs: { value: option.value },
            children: [resolveLocalizedText(option.label, input.locale)],
          }),
        ),
      ];
      control = h('select', { key: 'control', attrs: { ...attrs, required }, props: { value }, children: options });
      break;
    }
    case 'number':
      control = h('input', {
        key: 'control',
        attrs: {
          ...attrs,
          type: 'number',
          required,
          value: typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '',
          min: question.min === undefined ? undefined : String(question.min),
          max: question.max === undefined ? undefined : String(question.max),
          step: question.step === undefined ? 'any' : String(question.step),
          inputmode:
            question.step !== undefined &&
            Number.isInteger(question.step) &&
            question.min !== undefined &&
            question.min >= 0 &&
            Number.isInteger(question.min) &&
            (question.max === undefined || question.max >= 0)
              ? 'numeric'
              : 'decimal',
        },
      });
      break;
    case 'date':
      control = h('input', {
        key: 'control',
        attrs: { ...attrs, type: 'date', value, placeholder: 'YYYY-MM-DD', required },
      });
      break;
    default:
      control = input.customControl!(question, chrome, inputId);
  }
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      control,
    ]),
  });
}

function renderSlider(input: RenderInput, question: QuestionSlider): VNode {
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
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId, id: labelId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('div', {
        key: 'slider-field',
        attrs: { class: SV_CLASS.slider },
        children: [
          h('input', {
            key: 'control',
            attrs: {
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
            },
            props: { value: String(rangeValue) },
          }),
          h('output', {
            key: 'value',
            attrs: { class: SV_CLASS.sliderValue, id: outputId, for: inputId },
            children: [display],
          }),
        ],
      }),
      h('label', {
        key: 'none-label',
        attrs: { class: SV_CLASS.option },
        children: [
          h('input', {
            key: 'input',
            attrs: {
              class: SV_CLASS.optionInput,
              type: 'checkbox',
              id: noneId,
              [SV_ATTR.sliderNone]: question.id,
              'aria-labelledby': `${noneLabelId} ${labelId}`,
              'aria-describedby': chrome.describedBy,
            },
            props: { checked: !hasAnswer },
          }),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel, id: noneLabelId },
            children: ['No answer'],
          }),
        ],
      }),
    ]),
  });
}

function renderInfo(input: RenderInput, question: Extract<Question, { type: 'info' }>, headingTag: HeadingTag): VNode {
  const title = resolveLocalizedText(question.title, input.locale);
  const description =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  const descriptionNode =
    description === ''
      ? null
      : h('p', {
          key: 'description',
          attrs: { class: SV_CLASS.questionDescription },
          children: [description],
        });
  return h('div', {
    key: `question-${question.id}`,
    attrs: {
      class: `${SV_CLASS.question} ${SV_CLASS.info}`,
      [SV_ATTR.id]: question.id,
      [SV_ATTR.type]: 'info',
      [SV_ATTR.state]: 'normal',
    },
    children: nonNullChildren([
      h(headingTag, {
        key: 'title',
        attrs: { class: `${SV_CLASS.infoTitle} ${SV_CLASS.questionTitle}` },
        children: [title],
      }),
      descriptionNode,
    ]),
  });
}

function renderGrid(input: RenderInput, question: QuestionGrid, headingTag: HeadingTag): VNode {
  const chrome = questionChrome(input, question);
  const titleId = `${chrome.prefix}-${question.id}-title`;
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledGrid = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const prefilledRows = isRecord(prefilledGrid) ? prefilledGrid : null;
  const rowNodes: VNode[] = question.rows.map((row, rowIndex) => {
    const rowLabel = resolveLocalizedText(row.label, input.locale);
    const rowAnswer = gridRowAnswer(input.state.answers, question.id, row.value);
    const prefilledRow =
      prefilledRows !== null && Object.hasOwn(prefilledRows, row.value) ? prefilledRows[row.value] : undefined;
    const rowInvalid = gridRowInvalid(question.id, row.value, chrome.errors);
    const optionNodes: VNode[] = question.columns.map((column, columnIndex) => {
      const inputId = gridInputId(input.def, question.id, row.value, columnIndex);
      const checked = question.mode === 'single' ? rowAnswer === column.value : arrayContains(rowAnswer, column.value);
      const prefilledMark =
        question.mode === 'single' ? prefilledRow === column.value : arrayContains(prefilledRow, column.value);
      const inputType = question.mode === 'single' ? 'radio' : 'checkbox';
      const name = `${chrome.prefix}-${question.id}-${row.value}`;
      return h('label', {
        key: `col-${columnIndex}`,
        attrs: { class: `${SV_CLASS.option} ${SV_CLASS.gridOption}`, [SV_ATTR.value]: column.value },
        children: [
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: inputType,
              id: inputId,
              name,
              value: column.value,
              required: question.mode === 'single' && chrome.required ? '' : undefined,
              'aria-invalid': markAttr(rowInvalid),
              [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledMark),
              'aria-describedby': chrome.describedBy,
            },
            checked,
          ),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel },
            children: [resolveLocalizedText(column.label, input.locale)],
          }),
        ],
      });
    });
    return h('fieldset', {
      key: `row-${rowIndex}-${row.value}`,
      attrs: { class: SV_CLASS.gridRow, [SV_ATTR.row]: row.value },
      children: [
        h('legend', {
          key: 'legend',
          attrs: { class: SV_CLASS.gridRowLabel },
          children: [rowLabel],
        }),
        h('div', {
          key: 'row-options',
          attrs: { class: SV_CLASS.gridOptions },
          children: optionNodes,
        }),
      ],
    });
  });
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h(headingTag, {
        key: 'title',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.gridTitle}`, id: titleId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('div', {
        key: 'grid',
        attrs: {
          class: SV_CLASS.grid,
          role: 'group',
          'aria-labelledby': titleId,
        },
        children: rowNodes,
      }),
    ]),
  });
}

export function renderQuestion(input: TreeInput, question: RenderableQuestion, headingTag: HeadingTag): VNode {
  switch (question.type) {
    case 'single':
    case 'multi':
    case 'agree':
    case 'boolean':
    case 'nps':
    case 'rating':
      return renderChoices(input, question);
    case 'info':
      return renderInfo(input, question, headingTag);
    case 'grid':
      return renderGrid(input, question, headingTag);
    case 'slider':
      return renderSlider(input, question);
    case 'ranking':
      return renderRanking(input, question);
    default:
      return renderField(input, question);
  }
}

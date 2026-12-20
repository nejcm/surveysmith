import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { QuestionGrid } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { QuestionMeta, RequiredTitle } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { gridRowInvalid, questionAttrs, questionChrome } from '../errors.js';
import { gridInputId, surveyPrefix } from '@surveysmith/core/adapter';
import { arrayContains, gridRowAnswer, isRecord, prefilledKeyMatches } from '../prefill.js';
import { markAttr, resolveLocalizedText } from '../shared.js';

export function GridRenderer({ question: rawQuestion, headingTag, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionGrid;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const titleId = `${surveyPrefix(input.def)}-${question.id}-title`;
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledGrid = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const prefilledRows = isRecord(prefilledGrid) ? prefilledGrid : null;
  const rowNodes: ReactNode[] = question.rows.map((row, rowIndex) => {
    const rowLabel = resolveLocalizedText(row.label, input.locale);
    const rowAnswer = gridRowAnswer(input.state.answers, question.id, row.value);
    const prefilledRow =
      prefilledRows !== null && Object.hasOwn(prefilledRows, row.value) ? prefilledRows[row.value] : undefined;
    const rowInvalid = gridRowInvalid(question.id, row.value, chrome.errors);
    const columnNodes: ReactNode[] = question.columns.map((column, columnIndex) => {
      const inputId = gridInputId(input.def, question.id, row.value, columnIndex);
      const checked = question.mode === 'single' ? rowAnswer === column.value : arrayContains(rowAnswer, column.value);
      const prefilledMark =
        question.mode === 'single' ? prefilledRow === column.value : arrayContains(prefilledRow, column.value);
      return createElement(
        'label',
        {
          className: `${SV_CLASS.option} ${SV_CLASS.gridOption}`,
          [SV_ATTR.value]: column.value,
          key: `col-${columnIndex}`,
        },
        createElement('input', {
          className: SV_CLASS.optionInput,
          type: question.mode === 'single' ? 'radio' : 'checkbox',
          id: inputId,
          name: `${chrome.prefix}-${question.id}-${row.value}`,
          value: column.value,
          required: question.mode === 'single' && chrome.required,
          'aria-invalid': markAttr(rowInvalid),
          [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledMark),
          'aria-describedby': chrome.describedBy,
          checked,
          onChange: (event: { currentTarget: HTMLInputElement }) => ctx.handlers.controlChange(question, event),
        }),
        createElement('span', { className: SV_CLASS.optionLabel }, resolveLocalizedText(column.label, input.locale)),
      );
    });
    return createElement(
      'fieldset',
      { className: SV_CLASS.gridRow, [SV_ATTR.row]: row.value, key: `row-${rowIndex}-${row.value}` },
      createElement('legend', { className: SV_CLASS.gridRowLabel }, rowLabel),
      createElement('div', { className: SV_CLASS.gridOptions }, columnNodes),
    );
  });
  return createElement(
    'div',
    { className: SV_CLASS.question, ...questionAttrs(question, chrome) },
    createElement(
      headingTag,
      { className: `${SV_CLASS.questionTitle} ${SV_CLASS.gridTitle}`, id: titleId },
      createElement(RequiredTitle, { chrome }),
    ),
    createElement(QuestionMeta, { chrome }),
    createElement('div', { className: SV_CLASS.grid, role: 'group', 'aria-labelledby': titleId }, rowNodes),
  );
}

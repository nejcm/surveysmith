import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { QuestionRanking } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../../contract.js';
import { QuestionMeta, RequiredTitle } from '../chrome.js';
import type { QuestionRendererProps } from '../context.js';
import { questionAttrs, questionChrome } from '../errors.js';
import { rankingMoveId } from '@surveysmith/core/adapter';
import { authoredOptionIndex, rankingOrder } from '../prefill.js';
import { markAttr, resolveLocalizedText } from '../shared.js';

export function RankingRenderer({ question: rawQuestion, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionRanking;
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const order = rankingOrder(question, input.state.answers);
  const status =
    input.rankingStatus !== undefined && Object.hasOwn(input.rankingStatus, question.id)
      ? (input.rankingStatus[question.id] ?? '')
      : '';
  const count = order.length;
  const itemNodes: ReactNode[] = order.map((option, position) => {
    const index = authoredOptionIndex(question, option.value);
    const label = resolveLocalizedText(option.label, input.locale);
    const directionButton = (direction: 'up' | 'down', unavailable: boolean): ReactNode =>
      createElement(
        'button',
        {
          type: 'button',
          className: `${SV_CLASS.button} ${SV_CLASS.rankingMove}`,
          id: rankingMoveId(input.def, question.id, index, direction),
          [SV_ATTR.rankMove]: direction,
          'aria-label': direction === 'up' ? `Move up ${label}` : `Move down ${label}`,
          'aria-disabled': unavailable ? 'true' : undefined,
          'aria-describedby': chrome.describedBy,
          key: direction,
          onClick: () => ctx.handlers.rankMove(question, option.value, direction),
        },
        direction === 'up' ? 'Move up' : 'Move down',
      );
    return createElement(
      'li',
      { className: SV_CLASS.rankingItem, [SV_ATTR.value]: option.value, key: `item-${option.value}` },
      createElement('span', { className: SV_CLASS.rankingLabel, key: 'label' }, label),
      directionButton('up', position === 0),
      directionButton('down', position === count - 1),
    );
  });
  return createElement(
    'div',
    { className: SV_CLASS.question, ...questionAttrs(question, chrome) },
    createElement(
      'fieldset',
      { className: SV_CLASS.fieldset },
      createElement(
        'legend',
        { className: `${SV_CLASS.questionTitle} ${SV_CLASS.label}` },
        createElement(RequiredTitle, { chrome }),
      ),
      createElement(QuestionMeta, { chrome }),
      createElement('ol', { className: SV_CLASS.ranking, [SV_ATTR.prefilled]: markAttr(chrome.prefilled) }, itemNodes),
      createElement('p', { className: `${SV_CLASS.rankingStatus} ${SV_CLASS.visuallyHidden}`, role: 'status' }, status),
    ),
  );
}

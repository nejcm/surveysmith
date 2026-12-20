import { createElement } from 'react';
import type { ReactNode } from 'react';
import type { Question } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '@surveysmith/core/adapter';
import type { QuestionRendererProps } from '../context.js';
import { resolveLocalizedText } from '../shared.js';

type QuestionInfo = Extract<Question, { type: 'info' }>;

export function InfoRenderer({ question: rawQuestion, headingTag, ctx }: QuestionRendererProps): ReactNode {
  const question = rawQuestion as QuestionInfo;
  const { input } = ctx;
  const title = resolveLocalizedText(question.title, input.locale);
  const description =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  return createElement(
    'div',
    {
      className: `${SV_CLASS.question} ${SV_CLASS.info}`,
      [SV_ATTR.id]: question.id,
      [SV_ATTR.type]: 'info',
      [SV_ATTR.state]: 'normal',
    },
    createElement(headingTag, { className: `${SV_CLASS.infoTitle} ${SV_CLASS.questionTitle}` }, title),
    description === '' ? null : createElement('p', { className: SV_CLASS.questionDescription }, description),
  );
}

import { createElement, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { Section } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../contract.js';
import { ErrorSummary, RequiredTitle, QuestionMeta } from './chrome.js';
import type { RenderContext } from './context.js';
import { assertRenderable, rendererFor } from './registry.js';
import { questionAttrs, questionChrome } from './errors.js';
import { surveyPrefix, textInputId } from '@surveysmith/core/adapter';
import { answerAt } from './prefill.js';
import {
  buildQuestionMaps,
  type QuestionMaps,
  markAttr,
  progressText,
  resolveLocalizedText,
  type HeadingTag,
  type RenderInput,
  type RenderableQuestion,
} from './shared.js';

const h = createElement;

function QuestionNode({
  question,
  headingTag,
  ctx,
}: {
  question: RenderableQuestion;
  headingTag: HeadingTag;
  ctx: RenderContext;
}): ReactNode {
  const renderer = rendererFor(question.type);
  if (renderer) return h(renderer, { question, headingTag, ctx });
  const { input } = ctx;
  const chrome = questionChrome(input, question);
  const id = textInputId(input.def, question.id);
  const custom = ctx.renderers![question.type]!;
  return h(
    'div',
    { className: SV_CLASS.question, ...questionAttrs(question, chrome) },
    h('label', { className: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, htmlFor: id }, h(RequiredTitle, { chrome })),
    h(QuestionMeta, { chrome }),
    h(
      'div',
      null,
      h(custom, {
        question,
        value: answerAt(input.state.answers, question.id),
        setAnswer: (value: unknown) => ctx.handlers.setAnswer(question.id, value),
        errors: chrome.errors,
        prefilled: chrome.prefilled,
        controlProps: {
          id,
          [SV_ATTR.prefilled]: markAttr(chrome.prefilled),
          'aria-required': markAttr(chrome.required),
          'aria-invalid': markAttr(chrome.errors.length > 0),
          'aria-describedby': chrome.describedBy,
        },
      }),
    ),
  );
}

function PageView({
  input,
  questionMap,
  sectionMap,
  sectionByQuestion,
  ctx,
}: {
  input: RenderInput;
  questionMap: Map<string, RenderableQuestion>;
  sectionMap: Map<string, Section>;
  sectionByQuestion: Map<string, string>;
  ctx: RenderContext;
}): ReactNode {
  const state = input.state;
  const multipleSections = state.page.sections.length > 1;
  const firstSection = state.page.sections[0] === undefined ? undefined : sectionMap.get(state.page.sections[0]);
  const firstTitle =
    !multipleSections && firstSection?.title !== undefined
      ? resolveLocalizedText(firstSection.title, input.locale)
      : '';
  const headingText = firstTitle !== '' ? firstTitle : resolveLocalizedText(input.def.title, input.locale);
  const headingId = `${surveyPrefix(input.def)}-page-heading`;
  const sectionNodes: ReactNode[] = state.page.sections.map((sectionId) => {
    const section = sectionMap.get(sectionId);
    const description =
      section?.description === undefined ? '' : resolveLocalizedText(section.description, input.locale);
    const sectionTitle =
      multipleSections && section?.title !== undefined ? resolveLocalizedText(section.title, input.locale) : '';
    const headingTag: HeadingTag = multipleSections && sectionTitle !== '' ? 'h4' : 'h3';
    const questionNodes: ReactNode[] = state.page.questions
      .filter((questionId) => sectionByQuestion.get(questionId) === sectionId)
      .map((questionId) => {
        const question = questionMap.get(questionId);
        if (!question) return null;
        return h(QuestionNode, { key: questionId, question, headingTag, ctx });
      });
    return h(
      'section',
      {
        className: SV_CLASS.section,
        [SV_ATTR.section]: sectionId,
        key: `section-${sectionId}`,
      },
      sectionTitle === '' ? null : h('h3', { className: SV_CLASS.sectionTitle }, sectionTitle),
      description === '' ? null : h('p', { className: SV_CLASS.sectionDescription }, description),
      ...questionNodes,
    );
  });
  const actions = h(
    'div',
    { className: SV_CLASS.actions },
    state.canGoBack
      ? h(
          'button',
          {
            type: 'button',
            className: `${SV_CLASS.button} ${SV_CLASS.buttonBack}`,
            [SV_ATTR.action]: 'back',
            onClick: ctx.handlers.goBack,
          },
          'Back',
        )
      : null,
    h(
      'button',
      {
        type: 'submit',
        className: `${SV_CLASS.button} ${state.isLastPage ? SV_CLASS.buttonSubmit : SV_CLASS.buttonNext}`,
        [SV_ATTR.action]: state.isLastPage ? 'submit' : 'next',
      },
      state.isLastPage ? 'Submit' : 'Next',
    ),
  );
  const splitActions = input.exitHook === true;
  const page = h(
    'section',
    { className: SV_CLASS.page, [SV_ATTR.page]: String(state.progress.currentPage), key: `page-${input.pageKey ?? 0}` },
    h(ErrorSummary, { input, questionMap, ctx }),
    h(
      'h2',
      {
        className: SV_CLASS.pageHeading,
        id: headingId,
        [SV_ATTR.pageHeading]: '',
        tabIndex: -1,
      },
      headingText,
    ),
    ...sectionNodes,
    splitActions ? null : actions,
  );
  if (splitActions) {
    return h('form', { className: SV_CLASS.form, noValidate: true, onSubmit: ctx.handlers.formSubmit }, page, actions);
  }
  return h('form', { className: SV_CLASS.form, noValidate: true, onSubmit: ctx.handlers.formSubmit }, page);
}

function EndingView({ input, ctx }: { input: RenderInput; ctx: RenderContext }): ReactNode {
  const state = input.state;
  const outcome = state.status === 'screen-out' ? 'screen-out' : 'complete';
  const screen = input.def.endings?.[outcome];
  const title =
    screen?.title === undefined
      ? outcome === 'screen-out'
        ? 'Survey ended'
        : 'Thank you'
      : resolveLocalizedText(screen.title, input.locale);
  const description = screen?.description === undefined ? '' : resolveLocalizedText(screen.description, input.locale);
  const submitting = input.submitting === true;
  const submitError = input.submitError;
  return h(
    'div',
    {
      className: SV_CLASS.ending,
      'aria-busy': submitting ? 'true' : undefined,
    },
    h(
      'h2',
      {
        className: `${SV_CLASS.pageHeading} ${SV_CLASS.endingTitle}`,
        [SV_ATTR.pageHeading]: '',
        tabIndex: -1,
      },
      title,
    ),
    description === '' ? null : h('p', { className: SV_CLASS.endingDescription }, description),
    submitting ? h('p', { className: SV_CLASS.status, role: 'status' }, 'Submitting…') : null,
    submitError !== undefined && submitError !== null && submitError !== ''
      ? h(
          'div',
          {
            className: `${SV_CLASS.errorSummary} ${SV_CLASS.submitError}`,
            role: 'alert',
            tabIndex: -1,
            [SV_ATTR.errorSummary]: '',
          },
          h('p', { className: SV_CLASS.errorMessage }, submitError),
          h(
            'button',
            {
              type: 'button',
              className: `${SV_CLASS.button} ${SV_CLASS.buttonSubmit}`,
              [SV_ATTR.action]: 'retry',
              onClick: ctx.handlers.retry,
            },
            'Try again',
          ),
        )
      : null,
  );
}

export function SurveyView({
  ctx,
  maps,
  attachRoot,
}: {
  ctx: RenderContext;
  maps?: QuestionMaps;
  attachRoot?: (element: HTMLDivElement | null) => void;
}): ReactNode {
  const input = ctx.input;
  const state = input.state;
  const { questionMap, sectionMap, sectionByQuestion } = useMemo(() => {
    assertRenderable(input.def, ctx.renderers, ctx.types);
    return maps ?? buildQuestionMaps(input.def);
  }, [input.def, ctx.renderers, ctx.types, maps]);
  const prefilledCount = Object.keys(input.prefilled ?? {}).length;
  const rejectedCount = input.rejectedCount ?? 0;
  const title = resolveLocalizedText(input.def.title, input.locale);
  const description =
    input.def.description === undefined ? '' : resolveLocalizedText(input.def.description, input.locale);
  const progress =
    state.status === 'in-progress' && state.progress.totalPages > 0
      ? h('p', { className: SV_CLASS.progress, role: 'status', [SV_ATTR.progress]: '' }, progressText(state.progress))
      : null;
  const className = input.unstyled === true ? `${SV_CLASS.root} ${SV_CLASS.unstyled}` : SV_CLASS.root;
  return h(
    'div',
    {
      ref: attachRoot,
      className,
      [SV_ATTR.id]: input.def.id,
      [SV_ATTR.state]: state.status,
    },
    h(
      'header',
      { className: SV_CLASS.header },
      h('h1', { className: SV_CLASS.title }, title),
      description === '' ? null : h('p', { className: SV_CLASS.description }, description),
      input.exitHook === true
        ? h(
            'label',
            { className: SV_CLASS.motionToggle },
            h('input', {
              type: 'checkbox',
              [SV_ATTR.motionToggle]: '',
              checked: input.skipAnimations === true,
              onChange: (event: { currentTarget: HTMLInputElement }) =>
                ctx.handlers.motionToggle(event.currentTarget.checked),
            }),
            h('span', null, 'Skip animations'),
          )
        : null,
    ),
    prefilledCount > 0
      ? h(
          'p',
          {
            className: `${SV_CLASS.notice} ${SV_CLASS.prefillNotice}`,
            role: 'status',
            [SV_ATTR.notice]: 'prefilled',
          },
          `${prefilledCount} answers were prefilled, please review`,
        )
      : null,
    rejectedCount > 0
      ? h(
          'p',
          {
            className: `${SV_CLASS.notice} ${SV_CLASS.prefillRejected}`,
            role: 'status',
            [SV_ATTR.notice]: 'prefill-rejected',
          },
          `${rejectedCount} prefilled ${rejectedCount === 1 ? 'answer was' : 'answers were'} invalid and ignored.`,
        )
      : null,
    progress,
    state.status === 'in-progress'
      ? h(PageView, { input, questionMap, sectionMap, sectionByQuestion, ctx })
      : h(EndingView, { input, ctx }),
  );
}

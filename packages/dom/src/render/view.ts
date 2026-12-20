import type { Section } from '@surveysmith/core';
import {
  buildQuestionMaps,
  errorGroups,
  markAttr,
  progressText,
  resolveLocalizedText,
  surveyPrefix,
  type HeadingTag,
  type RenderableQuestion,
} from '@surveysmith/core/adapter';
import { SV_ATTR, SV_CLASS } from '../contract.js';
import type { VNode } from '../vdom.js';
import type { RenderInput, TreeInput } from './types.js';
import { assertRenderable } from './helpers.js';
import { h, nonNullChildren } from './chrome.js';
import { renderQuestion } from './questions.js';

function renderErrorSummary(input: RenderInput, questionMap: Map<string, RenderableQuestion>): VNode | null {
  const groups = errorGroups(input, questionMap);
  if (groups.length === 0) return null;
  const titleId = `${surveyPrefix(input.def)}-error-summary-title`;
  const items: VNode[] = groups.map((group) =>
    h('li', {
      key: `summary-${group.targetId}`,
      children: [
        h('a', {
          key: 'link',
          attrs: {
            class: SV_CLASS.errorSummaryLink,
            href: `#${group.targetId}`,
          },
          children: [`${group.title}: ${group.messages.join(' ')}`],
        }),
      ],
    }),
  );
  return h('div', {
    key: 'error-summary',
    attrs: {
      class: SV_CLASS.errorSummary,
      role: 'alert',
      tabindex: '-1',
      [SV_ATTR.errorSummary]: '',
      'aria-labelledby': titleId,
    },
    children: [
      h('h2', {
        key: 'title',
        attrs: { class: SV_CLASS.errorSummaryTitle, id: titleId },
        children: ['There is a problem'],
      }),
      h('ul', {
        key: 'list',
        attrs: { class: SV_CLASS.errorSummaryList },
        children: items,
      }),
    ],
  });
}

function renderPage(
  input: TreeInput,
  questionMap: Map<string, RenderableQuestion>,
  sectionMap: Map<string, Section>,
  sectionByQuestion: Map<string, string>,
): VNode {
  const state = input.state;
  const multipleSections = state.page.sections.length > 1;
  const firstSection = state.page.sections[0] === undefined ? undefined : sectionMap.get(state.page.sections[0]);
  const firstTitle = multipleSections ? '' : resolveLocalizedText(firstSection?.title, input.locale);
  const headingText = firstTitle !== '' ? firstTitle : resolveLocalizedText(input.def.title, input.locale);
  const headingId = `${surveyPrefix(input.def)}-page-heading`;
  const summary = renderErrorSummary(input, questionMap);
  const sectionNodes: VNode[] = state.page.sections.map((sectionId) => {
    const section = sectionMap.get(sectionId);
    const description = resolveLocalizedText(section?.description, input.locale);
    const sectionTitle = multipleSections ? resolveLocalizedText(section?.title, input.locale) : '';
    const headingTag: HeadingTag = multipleSections && sectionTitle !== '' ? 'h4' : 'h3';
    const questionNodes = state.page.questions
      .filter((questionId) => sectionByQuestion.get(questionId) === sectionId)
      .map((questionId) => {
        const question = questionMap.get(questionId);
        return question ? renderQuestion(input, question, headingTag) : null;
      })
      .filter((node): node is VNode => node !== null);
    return h('section', {
      key: `section-${sectionId}`,
      attrs: { class: SV_CLASS.section, [SV_ATTR.section]: sectionId },
      children: nonNullChildren([
        sectionTitle === ''
          ? null
          : h('h3', {
              key: 'section-heading',
              attrs: { class: SV_CLASS.sectionTitle },
              children: [sectionTitle],
            }),
        description === ''
          ? null
          : h('p', {
              key: 'description',
              attrs: { class: SV_CLASS.sectionDescription },
              children: [description],
            }),
        ...questionNodes,
      ]),
    });
  });
  const actionChildren: VNode[] = [];
  if (state.canGoBack) {
    actionChildren.push(
      h('button', {
        key: 'back',
        attrs: {
          type: 'button',
          class: `${SV_CLASS.button} ${SV_CLASS.buttonBack}`,
          [SV_ATTR.action]: 'back',
        },
        children: ['Back'],
      }),
    );
  }
  actionChildren.push(
    h('button', {
      key: 'primary',
      attrs: {
        type: 'submit',
        class: `${SV_CLASS.button} ${state.isLastPage ? SV_CLASS.buttonSubmit : SV_CLASS.buttonNext}`,
        [SV_ATTR.action]: state.isLastPage ? 'submit' : 'next',
      },
      children: [state.isLastPage ? 'Submit' : 'Next'],
    }),
  );
  const actions = h('div', {
    key: 'actions',
    attrs: { class: SV_CLASS.actions },
    children: actionChildren,
  });
  const pageChildren = nonNullChildren([
    summary,
    h('h2', {
      key: 'page-heading',
      attrs: {
        class: SV_CLASS.pageHeading,
        id: headingId,
        [SV_ATTR.pageHeading]: '',
        tabindex: '-1',
      },
      children: [headingText],
    }),
    ...sectionNodes,
  ]);
  const splitActions = input.exitHook === true;
  const page = h('section', {
    key: 'page',
    attrs: { class: SV_CLASS.page, [SV_ATTR.page]: String(state.progress.currentPage) },
    children: splitActions ? pageChildren : [...pageChildren, actions],
  });
  return h('form', {
    key: 'form',
    attrs: { class: SV_CLASS.form, novalidate: '' },
    children: splitActions ? [page, actions] : [page],
  });
}

function renderEnding(input: RenderInput): VNode {
  const state = input.state;
  const outcome = state.status === 'screen-out' ? 'screen-out' : 'complete';
  const screen = input.def.endings?.[outcome];
  const title =
    resolveLocalizedText(screen?.title, input.locale) || (outcome === 'screen-out' ? 'Survey ended' : 'Thank you');
  const description = resolveLocalizedText(screen?.description, input.locale);
  const children: VNode[] = [
    h('h2', {
      key: 'ending-heading',
      attrs: {
        class: `${SV_CLASS.pageHeading} ${SV_CLASS.endingTitle}`,
        [SV_ATTR.pageHeading]: '',
        tabindex: '-1',
      },
      children: [title],
    }),
  ];
  if (description !== '') {
    children.push(
      h('p', {
        key: 'ending-description',
        attrs: { class: SV_CLASS.endingDescription },
        children: [description],
      }),
    );
  }
  if (input.submitting === true) {
    children.push(
      h('p', {
        key: 'status',
        attrs: { class: SV_CLASS.status, role: 'status' },
        children: ['Submitting…'],
      }),
    );
  }
  if (input.submitError) {
    children.push(
      h('div', {
        key: 'submit-error',
        attrs: {
          class: `${SV_CLASS.errorSummary} ${SV_CLASS.submitError}`,
          role: 'alert',
          tabindex: '-1',
          [SV_ATTR.errorSummary]: '',
        },
        children: [
          h('p', {
            key: 'message',
            attrs: { class: SV_CLASS.errorMessage },
            children: [input.submitError],
          }),
          h('button', {
            key: 'retry',
            attrs: {
              type: 'button',
              class: `${SV_CLASS.button} ${SV_CLASS.buttonSubmit}`,
              [SV_ATTR.action]: 'retry',
            },
            children: ['Try again'],
          }),
        ],
      }),
    );
  }
  return h('div', {
    key: 'ending',
    attrs: {
      class: SV_CLASS.ending,
      'aria-busy': markAttr(input.submitting === true),
    },
    children,
  });
}

export function renderSurvey(input: RenderInput): VNode {
  assertRenderable(input.def);
  return renderTree(input);
}

export function renderTree(input: TreeInput): VNode {
  const state = input.state;
  const { questionMap, sectionMap, sectionByQuestion } = buildQuestionMaps(input.def);
  const prefilledCount = Object.keys(input.prefilled ?? {}).length;
  const rejectedCount = input.rejectedCount ?? 0;
  const title = resolveLocalizedText(input.def.title, input.locale);
  const description = resolveLocalizedText(input.def.description, input.locale);
  const headerChildren: VNode[] = [h('h1', { key: 'title', attrs: { class: SV_CLASS.title }, children: [title] })];
  if (description !== '') {
    headerChildren.push(
      h('p', {
        key: 'description',
        attrs: { class: SV_CLASS.description },
        children: [description],
      }),
    );
  }
  if (input.exitHook === true) {
    headerChildren.push(
      h('label', {
        key: 'motion-toggle',
        attrs: { class: SV_CLASS.motionToggle },
        children: [
          h('input', {
            key: 'input',
            attrs: { type: 'checkbox', [SV_ATTR.motionToggle]: '' },
            props: { checked: input.skipAnimations === true },
          }),
          h('span', { key: 'label', children: ['Skip animations'] }),
        ],
      }),
    );
  }
  const header = h('header', {
    key: 'header',
    attrs: { class: SV_CLASS.header },
    children: headerChildren,
  });
  const notices: VNode[] = [];
  if (prefilledCount > 0) {
    notices.push(
      h('p', {
        key: 'prefill-notice',
        attrs: {
          class: `${SV_CLASS.notice} ${SV_CLASS.prefillNotice}`,
          role: 'status',
          [SV_ATTR.notice]: 'prefilled',
        },
        children: [`${prefilledCount} answers were prefilled, please review`],
      }),
    );
  }
  if (rejectedCount > 0) {
    notices.push(
      h('p', {
        key: 'prefill-rejected',
        attrs: {
          class: `${SV_CLASS.notice} ${SV_CLASS.prefillRejected}`,
          role: 'status',
          [SV_ATTR.notice]: 'prefill-rejected',
        },
        children: [
          `${rejectedCount} prefilled ${rejectedCount === 1 ? 'answer was' : 'answers were'} invalid and ignored.`,
        ],
      }),
    );
  }
  const progress =
    state.status === 'in-progress' && state.progress.totalPages > 0
      ? h('p', {
          key: 'progress',
          attrs: {
            class: SV_CLASS.progress,
            role: 'status',
            [SV_ATTR.progress]: '',
          },
          children: [progressText(state.progress)],
        })
      : null;
  const body =
    state.status === 'in-progress'
      ? renderPage(input, questionMap, sectionMap, sectionByQuestion)
      : renderEnding(input);
  const className = input.unstyled === true ? `${SV_CLASS.root} ${SV_CLASS.unstyled}` : SV_CLASS.root;
  return h('div', {
    key: 'root',
    attrs: {
      class: className,
      [SV_ATTR.id]: input.def.id,
      [SV_ATTR.state]: state.status,
    },
    children: nonNullChildren([header, ...notices, progress, body]),
  });
}

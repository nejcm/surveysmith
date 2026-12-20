import type { Answers, Issue, Question, Section, SurveyDefinition } from '@surveysmith/core';
import {
  agreeInputId,
  gridInputId,
  optionInputId,
  otherInputId,
  otherOptionId,
  rankingMoveId,
  surveyPrefix,
  textInputId,
} from '@surveysmith/core/adapter';
import { SV_ATTR, SV_CLASS } from '../contract.js';
import type { VNode } from '../vdom.js';
import type { HeadingTag, RenderInput, RenderableQuestion, TreeInput } from './types.js';
import {
  answerAt,
  assertRenderable,
  authoredOptionIndex,
  isOtherEnabled,
  orderedOptions,
  progressText,
  questionErrors,
  questionMessage,
  rankingOrder,
  resolveLocalizedText,
  selectsOther,
} from './helpers.js';
import { h, nonNullChildren } from './chrome.js';
import { renderQuestion } from './questions.js';

function primaryControlId(
  def: SurveyDefinition,
  question: Question,
  answers: Answers,
  optionOrder?: (questionId: string) => string[],
): string | null {
  switch (question.type) {
    case 'single':
    case 'multi': {
      const first = orderedOptions(question, optionOrder?.(question.id))[0];
      if (first) return optionInputId(def, question.id, authoredOptionIndex(question, first.value));
      return question.other === true ? otherOptionId(def, question.id) : null;
    }
    case 'agree':
      return agreeInputId(def, question.id, 1);
    case 'nps':
    case 'rating':
      return optionInputId(def, question.id, 0);
    case 'ranking': {
      const first = rankingOrder(question, answers)[0];
      if (!first) return null;
      const index = authoredOptionIndex(question, first.value);
      return rankingMoveId(def, question.id, index, question.options.length > 1 ? 'down' : 'up');
    }
    case 'boolean':
      return optionInputId(def, question.id, 0);
    case 'grid': {
      const row = question.rows[0];
      if (!row) return null;
      return gridInputId(def, question.id, row.value, 0);
    }
    case 'info':
      return null;
    default:
      return textInputId(def, question.id);
  }
}

function errorTargetId(input: RenderInput, question: Question, issue: Issue): string | null {
  if (issue.path.endsWith('.other')) {
    const base = answerAt(input.state.answers, question.id);
    if (isOtherEnabled(question) && selectsOther(question, base)) {
      return otherInputId(input.def, question.id);
    }
    return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
  }
  if (question.type === 'grid') {
    const prefix = `/answers/${question.id}/`;
    if (issue.path.startsWith(prefix)) {
      const remainder = issue.path.slice(prefix.length);
      const slash = remainder.indexOf('/');
      const rowKey = slash === -1 ? remainder : remainder.slice(0, slash);
      if (question.rows.some((row) => row.value === rowKey)) {
        return gridInputId(input.def, question.id, rowKey, 0);
      }
    }
  }
  return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
}

type ErrorGroup = { targetId: string; title: string; messages: string[] };

function errorGroups(input: RenderInput, questionMap: Map<string, RenderableQuestion>): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const questionId of input.state.page.questions) {
    const question = questionMap.get(questionId);
    if (!question) continue;
    const issues = questionErrors(input, question);
    if (issues.length === 0) continue;
    const title = resolveLocalizedText(question.title, input.locale);
    for (const issue of issues) {
      const targetId = errorTargetId(input, question, issue);
      if (targetId === null) continue;
      const message = questionMessage(issue);
      const existing = groups.get(targetId);
      if (existing) {
        if (!existing.messages.includes(message)) existing.messages.push(message);
      } else {
        groups.set(targetId, { targetId, title, messages: [message] });
      }
    }
  }
  return [...groups.values()];
}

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
  const firstTitle =
    !multipleSections && firstSection?.title !== undefined
      ? resolveLocalizedText(firstSection.title, input.locale)
      : '';
  const headingText = firstTitle !== '' ? firstTitle : resolveLocalizedText(input.def.title, input.locale);
  const headingId = `${surveyPrefix(input.def)}-page-heading`;
  const summary = renderErrorSummary(input, questionMap);
  const sectionNodes: VNode[] = state.page.sections.map((sectionId) => {
    const section = sectionMap.get(sectionId);
    const description =
      section?.description === undefined ? '' : resolveLocalizedText(section.description, input.locale);
    const sectionTitle =
      multipleSections && section?.title !== undefined ? resolveLocalizedText(section.title, input.locale) : '';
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
    screen?.title === undefined
      ? outcome === 'screen-out'
        ? 'Survey ended'
        : 'Thank you'
      : resolveLocalizedText(screen.title, input.locale);
  const description = screen?.description === undefined ? '' : resolveLocalizedText(screen.description, input.locale);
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
  if (input.submitError !== undefined && input.submitError !== null && input.submitError !== '') {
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
      'aria-busy': input.submitting === true ? 'true' : undefined,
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
  const questionMap = new Map<string, RenderableQuestion>();
  const sectionMap = new Map<string, Section>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of input.def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id)) {
        questionMap.set(question.id, question);
      }
      if (!sectionByQuestion.has(question.id)) sectionByQuestion.set(question.id, section.id);
    }
  }
  const prefilledCount = Object.keys(input.prefilled ?? {}).length;
  const rejectedCount = input.rejectedCount ?? 0;
  const title = resolveLocalizedText(input.def.title, input.locale);
  const description =
    input.def.description === undefined ? '' : resolveLocalizedText(input.def.description, input.locale);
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

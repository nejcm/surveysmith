import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, State, SurveyDefinition } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../src/contract';
import { focusIntent } from '../src/focus';
import {
  RENDERABLE_TYPES,
  assertRenderable,
  errorMessage,
  progressText,
  renderSurvey,
  resolveLocalizedText,
} from '../src/render';
import { matchChildren } from '../src/vdom';
import type { VNode } from '../src/vdom';
import {
  attr,
  byClass,
  byId,
  byKey,
  byTag,
  elementChildren,
  findAll,
  find,
  hasAttr,
  hasClass,
  props,
  textOf,
} from './tree';

function fullDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'dom-test',
    title: 'DOM Test',
    description: 'Test survey',
    pagination: 'section',
    sections: [
      {
        id: 's1',
        title: 'Section One',
        description: 'Section notes',
        questions: [
          {
            id: 'role',
            type: 'single',
            title: 'Role',
            description: 'Pick a role',
            required: true,
            other: true,
            options: [
              { value: 'a', label: 'Alpha' },
              { value: 'b', label: 'Beta' },
            ],
          },
          {
            id: 'tools',
            type: 'multi',
            title: 'Tools',
            required: true,
            shuffle: true,
            other: true,
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
              { value: 'none', label: 'None', exclusive: true },
            ],
          },
          { id: 'email', type: 'text', title: 'Email', format: 'email', required: true },
          { id: 'note', type: 'longtext', title: 'Note', description: 'Long text' },
          {
            id: 'scale',
            type: 'agree',
            title: 'Scale',
            required: true,
            naOption: { label: 'Not sure' },
          },
          {
            id: 'matrix',
            type: 'grid',
            title: 'Matrix',
            description: 'Grid help',
            mode: 'single',
            required: true,
            rows: [
              { value: 'r1', label: 'Row one' },
              { value: 'r2', label: 'Row two' },
            ],
            columns: [
              { value: 'c1', label: 'Low' },
              { value: 'c2', label: 'High' },
            ],
          },
          { id: 'intro', type: 'info', title: 'Intro', description: 'Info text' },
        ],
      },
    ],
  };
}

function stateFor(questions: string[], overrides: Partial<State> = {}): State {
  return {
    status: 'in-progress',
    page: { sections: ['s1'], questions },
    answers: {},
    hidden: {},
    errors: {},
    progress: {
      currentPage: 1,
      totalPages: 1,
      answered: 0,
      total: questions.filter((id) => id !== 'intro').length,
    },
    canGoBack: false,
    isLastPage: true,
    ...overrides,
  };
}

const order = (id: string): string[] => {
  if (id === 'role') return ['b', 'a'];
  if (id === 'tools') return ['y', 'x', 'none'];
  return [];
};

function render(overrides: Partial<Parameters<typeof renderSurvey>[0]> = {}): VNode {
  const def = overrides.def ?? fullDef();
  return renderSurvey({
    def,
    state: overrides.state ?? stateFor(['role']),
    optionOrder: order,
    ...overrides,
  });
}

function questionNode(tree: VNode, id: string): VNode {
  const node = find(tree, (candidate) => attr(candidate, SV_ATTR.id) === id && hasAttr(candidate, SV_ATTR.type));
  if (!node) throw new Error(`missing question ${id}`);
  return node;
}

function labelsIn(node: VNode): VNode[] {
  return findAll(node, (candidate) => candidate.tag === 'label' && hasAttr(candidate, SV_ATTR.value));
}

describe('markup contract snapshot', () => {
  test('class names and data attributes are stable', () => {
    expect(SV_CLASS).toEqual({
      root: 'sv-root',
      unstyled: 'sv-unstyled',
      header: 'sv-header',
      title: 'sv-title',
      description: 'sv-description',
      notice: 'sv-notice',
      prefillNotice: 'sv-prefill-notice',
      prefillRejected: 'sv-prefill-rejected',
      progress: 'sv-progress',
      form: 'sv-form',
      page: 'sv-page',
      pageHeading: 'sv-page-heading',
      section: 'sv-section',
      sectionTitle: 'sv-section-title',
      sectionDescription: 'sv-section-description',
      question: 'sv-question',
      questionTitle: 'sv-question-title',
      questionDescription: 'sv-question-description',
      fieldset: 'sv-fieldset',
      label: 'sv-label',
      options: 'sv-options',
      option: 'sv-option',
      optionInput: 'sv-option-input',
      optionLabel: 'sv-option-label',
      other: 'sv-other-field',
      otherInput: 'sv-other-input',
      textInput: 'sv-text-input',
      textarea: 'sv-textarea',
      grid: 'sv-grid',
      gridRow: 'sv-grid-row',
      gridRowLabel: 'sv-grid-row-label',
      gridOptions: 'sv-grid-options',
      gridOption: 'sv-grid-option',
      gridTitle: 'sv-grid-title',
      agree: 'sv-agree',
      agreeValue: 'sv-agree-value',
      slider: 'sv-slider',
      sliderValue: 'sv-slider-value',
      scale: 'sv-scale',
      ranking: 'sv-ranking',
      rankingItem: 'sv-ranking-item',
      rankingLabel: 'sv-ranking-label',
      rankingStatus: 'sv-ranking-status',
      rankingMove: 'sv-ranking-move',
      info: 'sv-info',
      infoTitle: 'sv-info-title',
      required: 'sv-required',
      errorSummary: 'sv-error-summary',
      errorSummaryTitle: 'sv-error-summary-title',
      errorSummaryList: 'sv-error-summary-list',
      errorSummaryLink: 'sv-error-summary-link',
      error: 'sv-error',
      errorMessage: 'sv-error-message',
      prefilledNote: 'sv-prefilled-note',
      actions: 'sv-actions',
      button: 'sv-button',
      buttonNext: 'sv-button-next',
      buttonBack: 'sv-button-back',
      buttonSubmit: 'sv-button-submit',
      ending: 'sv-ending',
      endingTitle: 'sv-ending-title',
      endingDescription: 'sv-ending-description',
      status: 'sv-status',
      submitError: 'sv-submit-error',
      motionToggle: 'sv-motion-toggle',
      fade: 'sv-fade',
      visuallyHidden: 'sv-visually-hidden',
    });
    expect(SV_ATTR).toEqual({
      id: 'data-sv-id',
      type: 'data-sv-type',
      state: 'data-sv-state',
      prefilled: 'data-sv-prefilled',
      page: 'data-sv-page',
      section: 'data-sv-section',
      value: 'data-sv-value',
      row: 'data-sv-row',
      notice: 'data-sv-notice',
      progress: 'data-sv-progress',
      pageHeading: 'data-sv-page-heading',
      errorSummary: 'data-sv-error-summary',
      otherFor: 'data-sv-other-for',
      otherInput: 'data-sv-other-input',
      action: 'data-sv-action',
      motionToggle: 'data-sv-motion-toggle',
      sliderNone: 'data-sv-slider-none',
      rankMove: 'data-sv-rank-move',
    });
    for (const key of Object.keys(SV_CLASS)) {
      const className = SV_CLASS[key as keyof typeof SV_CLASS];
      expect(className.startsWith('sv-')).toBe(true);
    }
  });

  test('root, header, progress, form and actions markup', () => {
    const tree = render({
      state: stateFor(['role'], {
        progress: { currentPage: 1, totalPages: 2, answered: 1, total: 3 },
        canGoBack: true,
        isLastPage: false,
        answers: { role: 'a' },
      }),
    });
    expect(attr(tree, 'class')).toBe('sv-root');
    expect(attr(tree, SV_ATTR.id)).toBe('dom-test');
    expect(attr(tree, SV_ATTR.state)).toBe('in-progress');
    expect(attr(tree, 'lang')).toBeUndefined();
    expect(textOf(byKey(tree, 'title') ?? tree)).toBe('DOM Test');
    expect(textOf(byKey(tree, 'description') ?? tree)).toBe('Test survey');
    const progress = byKey(tree, 'progress');
    expect(progress).toBeDefined();
    expect(attr(progress ?? tree, 'role')).toBe('status');
    expect(attr(progress ?? tree, SV_ATTR.progress)).toBe('');
    expect(textOf(progress ?? tree)).toBe('Page 1 of 2 · 1 of 3 answered');
    const form = byTag(tree, 'form')[0] ?? tree;
    expect(attr(form, 'class')).toBe('sv-form');
    expect(hasAttr(form, 'novalidate')).toBe(true);
    expect(attr(byKey(tree, 'page') ?? tree, SV_ATTR.page)).toBe('1');
    const section = byKey(tree, 'section-s1') ?? tree;
    expect(attr(section, SV_ATTR.section)).toBe('s1');
    expect(textOf(byKey(section, 'description') ?? section)).toBe('Section notes');
    const heading = byKey(tree, 'page-heading');
    expect(heading).toBeDefined();
    expect(heading?.tag).toBe('h2');
    expect(attr(heading ?? tree, 'id')).toBe('sv-dom-test-page-heading');
    expect(attr(heading ?? tree, SV_ATTR.pageHeading)).toBe('');
    expect(attr(heading ?? tree, 'tabindex')).toBe('-1');
    expect(textOf(heading ?? tree)).toBe('Section One');
    const back = byKey(tree, 'back');
    expect(back?.tag).toBe('button');
    expect(attr(back ?? tree, SV_ATTR.action)).toBe('back');
    expect(textOf(back ?? tree)).toBe('Back');
    const primary = byKey(tree, 'primary');
    expect(primary?.tag).toBe('button');
    expect(attr(primary ?? tree, 'type')).toBe('submit');
    expect(hasClass(primary ?? tree, SV_CLASS.buttonNext)).toBe(true);
    expect(attr(primary ?? tree, SV_ATTR.action)).toBe('next');
    expect(textOf(primary ?? tree)).toBe('Next');
    expect(byKey(tree, 'error-summary')).toBeUndefined();
  });

  test('last page has a submit button and no back button when canGoBack is false', () => {
    const tree = render({ state: stateFor(['role'], { isLastPage: true, canGoBack: false }) });
    const primary = byKey(tree, 'primary');
    expect(hasClass(primary ?? tree, SV_CLASS.buttonSubmit)).toBe(true);
    expect(attr(primary ?? tree, SV_ATTR.action)).toBe('submit');
    expect(textOf(primary ?? tree)).toBe('Submit');
    expect(byKey(tree, 'back')).toBeUndefined();
  });

  test('exit hook markup adds the skip animations toggle and keeps actions outside the leaving page', () => {
    const tree = render({
      state: stateFor(['role'], {
        answers: { role: 'a' },
        progress: { currentPage: 1, totalPages: 2, answered: 1, total: 2 },
        canGoBack: true,
        isLastPage: false,
      }),
      exitHook: true,
      skipAnimations: true,
    });
    const toggle = find(tree, (node) => node.tag === 'input' && attr(node, SV_ATTR.motionToggle) === '');
    expect(toggle).toBeDefined();
    expect(props(toggle ?? tree).checked).toBe(true);
    const toggleLabel = find(tree, (node) => node.tag === 'label' && hasClass(node, SV_CLASS.motionToggle));
    expect(toggleLabel).toBeDefined();
    expect(textOf(toggleLabel ?? tree)).toBe('Skip animations');
    const form = byTag(tree, 'form')[0] ?? tree;
    const page = byKey(tree, 'page') ?? tree;
    expect(elementChildren(form).map((node) => node.key)).toEqual(['page', 'actions']);
    expect(elementChildren(page).map((node) => node.key)).not.toContain('actions');

    const plain = render({ state: stateFor(['role']) });
    expect(find(plain, (node) => node.key === 'motion-toggle')).toBeUndefined();
    expect(elementChildren(byKey(plain, 'page') ?? plain).map((node) => node.key)).toContain('actions');
  });
});

describe('question renderers', () => {
  test('single renders radios in option order, required semantics, description and Other', () => {
    const tree = render({
      state: stateFor(['role'], {
        answers: { role: 'other', 'role.other': 'Designer' },
      }),
    });
    const question = questionNode(tree, 'role');
    expect(attr(question, 'class')).toBe('sv-question');
    expect(attr(question, SV_ATTR.type)).toBe('single');
    expect(attr(question, SV_ATTR.state)).toBe('normal');
    const fieldset = byKey(question, 'fieldset') ?? question;
    expect(attr(fieldset, 'aria-describedby')).toBeUndefined();
    const legend = byKey(fieldset, 'legend') ?? question;
    expect(textOf(legend)).toBe('Role * (required)');
    expect(textOf(byId(question, 'sv-dom-test-role-description') ?? question)).toBe('Pick a role');
    const labels = labelsIn(byKey(fieldset, 'options') ?? fieldset);
    expect(labels.map((label) => attr(label, SV_ATTR.value))).toEqual(['b', 'a', 'other']);
    expect(labels.map(textOf)).toEqual(['Beta', 'Alpha', 'Other']);
    const inputB = byId(question, 'sv-dom-test-role-opt-1');
    const inputA = byId(question, 'sv-dom-test-role-opt-0');
    const otherOption = byId(question, 'sv-dom-test-role-other-option');
    expect(inputB?.tag).toBe('input');
    expect(attr(inputB ?? question, 'type')).toBe('radio');
    expect(attr(inputB ?? question, 'name')).toBe('sv-dom-test-role');
    expect(attr(inputB ?? question, 'value')).toBe('b');
    expect(hasAttr(inputB ?? question, 'required')).toBe(true);
    expect(attr(inputB ?? question, 'aria-required')).toBeUndefined();
    expect(attr(inputB ?? question, 'aria-describedby')).toBe('sv-dom-test-role-description');
    expect(props(inputB ?? question).checked).toBe(false);
    expect(attr(inputA ?? question, 'value')).toBe('a');
    expect(props(otherOption ?? question).checked).toBe(true);
    expect(attr(otherOption ?? question, SV_ATTR.prefilled)).toBeUndefined();
    const otherInput = byId(question, 'sv-dom-test-role-other');
    expect(attr(otherInput ?? question, SV_ATTR.otherInput)).toBe('role');
    expect(attr(otherInput ?? question, 'value')).toBe('Designer');
    expect(props(otherInput ?? question).disabled).toBe(false);
    expect(props(byKey(question, 'other-field') ?? question).hidden).toBe(false);
  });

  test('single hides and disables Other text until Other is selected', () => {
    const tree = render({ state: stateFor(['role'], { answers: { role: 'a' } }) });
    const question = questionNode(tree, 'role');
    expect(props(byKey(question, 'other-field') ?? question).hidden).toBe(true);
    expect(props(byId(question, 'sv-dom-test-role-other') ?? question).disabled).toBe(true);
    expect(props(byId(question, 'sv-dom-test-role-opt-0') ?? question).checked).toBe(true);
  });

  test('multi renders checkboxes in option order with exclusive option and Other', () => {
    const tree = render({
      state: stateFor(['tools'], {
        answers: { tools: ['y', 'other'], 'tools.other': 'Custom' },
      }),
    });
    const question = questionNode(tree, 'tools');
    const labels = labelsIn(byKey(question, 'options') ?? question);
    expect(labels.map((label) => attr(label, SV_ATTR.value))).toEqual(['y', 'x', 'none', 'other']);
    expect(labels.map(textOf)).toEqual(['Y', 'X', 'None', 'Other']);
    const checkboxY = byId(question, 'sv-dom-test-tools-opt-1');
    const checkboxX = byId(question, 'sv-dom-test-tools-opt-0');
    const checkboxNone = byId(question, 'sv-dom-test-tools-opt-2');
    expect(attr(checkboxY ?? question, 'type')).toBe('checkbox');
    expect(attr(checkboxY ?? question, 'name')).toBe('sv-dom-test-tools');
    expect(hasAttr(checkboxY ?? question, 'required')).toBe(false);
    expect(attr(checkboxY ?? question, 'aria-required')).toBeUndefined();
    expect(props(checkboxY ?? question).checked).toBe(true);
    expect(props(checkboxX ?? question).checked).toBe(false);
    expect(attr(checkboxNone ?? question, 'value')).toBe('none');
    expect(props(byId(question, 'sv-dom-test-tools-other-option') ?? question).checked).toBe(true);
    expect(attr(byId(question, 'sv-dom-test-tools-other') ?? question, 'value')).toBe('Custom');
    expect(textOf(byKey(question, 'legend') ?? question)).toBe('Tools * (required)');
  });

  test('text and longtext render labeled native controls with raw tree values', () => {
    const tree = render({
      state: stateFor(['email', 'note'], {
        answers: { email: 'a@b.co', note: 'Line <b>& "quote"' },
      }),
    });
    const email = questionNode(tree, 'email');
    expect(attr(byKey(email, 'label') ?? email, 'for')).toBe('sv-dom-test-email-input');
    expect(textOf(byKey(email, 'label') ?? email)).toBe('Email * (required)');
    const emailInput = byId(email, 'sv-dom-test-email-input');
    expect(emailInput?.tag).toBe('input');
    expect(attr(emailInput ?? email, 'type')).toBe('email');
    expect(attr(emailInput ?? email, 'name')).toBe('sv-dom-test-email');
    expect(attr(emailInput ?? email, 'value')).toBe('a@b.co');
    expect(attr(emailInput ?? email, 'aria-required')).toBe('true');
    expect(hasAttr(emailInput ?? email, 'required')).toBe(false);

    const note = questionNode(tree, 'note');
    expect(textOf(byKey(note, 'label') ?? note)).toBe('Note');
    const textarea = byId(note, 'sv-dom-test-note-input');
    expect(textarea?.tag).toBe('textarea');
    expect(attr(textarea ?? note, 'aria-describedby')).toBe('sv-dom-test-note-description');
    expect(props(textarea ?? note).value).toBe('Line <b>& "quote"');
    expect(attr(textarea ?? note, 'value')).toBeUndefined();
  });

  test('textarea preserves a leading newline in its value property', () => {
    const tree = render({
      state: stateFor(['note'], { answers: { note: '\nhello' } }),
    });
    const textarea = byId(questionNode(tree, 'note'), 'sv-dom-test-note-input');
    expect(props(textarea ?? tree).value).toBe('\nhello');
  });

  test('info renders title and description without form controls', () => {
    const tree = render({ state: stateFor(['intro']) });
    const question = questionNode(tree, 'intro');
    expect(attr(question, 'class')).toBe('sv-question sv-info');
    expect(attr(question, SV_ATTR.type)).toBe('info');
    expect(question.tag).toBe('div');
    expect(textOf(byKey(question, 'title') ?? question)).toBe('Intro');
    expect(textOf(byKey(question, 'description') ?? question)).toBe('Info text');
    expect(byTag(question, 'input')).toEqual([]);
    expect(byTag(question, 'textarea')).toEqual([]);
  });

  test('agree renders a five-point native radio scale plus naOption', () => {
    const tree = render({ state: stateFor(['scale'], { answers: { scale: 3 } }) });
    const question = questionNode(tree, 'scale');
    expect(hasClass(byKey(question, 'options') ?? question, SV_CLASS.agree)).toBe(true);
    const labels = labelsIn(byKey(question, 'options') ?? question);
    expect(labels.map((label) => attr(label, SV_ATTR.value))).toEqual(['1', '2', '3', '4', '5', 'na']);
    expect(labels.map(textOf)).toEqual([
      '1Strongly disagree',
      '2Disagree',
      '3Neutral',
      '4Agree',
      '5Strongly agree',
      'Not sure',
    ]);
    const radio3 = byId(question, 'sv-dom-test-scale-3');
    expect(props(radio3 ?? question).checked).toBe(true);
    expect(hasAttr(radio3 ?? question, 'required')).toBe(true);
    expect(attr(radio3 ?? question, 'aria-required')).toBeUndefined();
    expect(attr(byId(question, 'sv-dom-test-scale-na') ?? question, 'value')).toBe('na');

    const withoutNa = render({
      def: {
        ...fullDef(),
        sections: [{ id: 's1', questions: [{ id: 'scale', type: 'agree', title: 'Scale' }] }],
      },
      state: stateFor(['scale']),
    });
    expect(byId(withoutNa, 'sv-dom-test-scale-na')).toBeUndefined();
  });

  test('grid renders one fieldset per row with legends, native inputs and no table roles', () => {
    const tree = render({
      state: stateFor(['matrix'], {
        answers: { matrix: { r1: 'c2' } },
        errors: {
          matrix: [
            {
              code: 'submission/unknown-row-key',
              severity: 'error',
              path: '/answers/matrix/r2',
              message: 'Rows',
            },
          ],
        },
      }),
    });
    const question = questionNode(tree, 'matrix');
    expect(attr(question, 'class')).toBe('sv-question');
    const titleId = 'sv-dom-test-matrix-title';
    const title = byId(question, titleId);
    expect(title?.tag).toBe('h3');
    expect(textOf(title ?? question)).toBe('Matrix * (required)');
    expect(textOf(byId(question, 'sv-dom-test-matrix-description') ?? question)).toBe('Grid help');
    const rows = byClass(question, SV_CLASS.gridRow);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => attr(row, SV_ATTR.row))).toEqual(['r1', 'r2']);
    expect(rows.map((row) => textOf(byKey(row, 'legend') ?? row))).toEqual(['Row one', 'Row two']);
    expect(hasAttr(rows[0] ?? question, 'role')).toBe(false);
    const grid = byKey(question, 'grid');
    expect(grid?.tag).toBe('div');
    expect(hasClass(grid ?? question, SV_CLASS.grid)).toBe(true);
    expect(hasClass(question, SV_CLASS.grid)).toBe(false);
    expect(attr(grid ?? question, 'role')).toBe('group');
    expect(attr(grid ?? question, 'aria-labelledby')).toBe(titleId);
    const radioC2 = byId(question, 'sv-dom-test-matrix-r1-col-1');
    expect(attr(radioC2 ?? question, 'type')).toBe('radio');
    expect(attr(radioC2 ?? question, 'name')).toBe('sv-dom-test-matrix-r1');
    expect(hasAttr(radioC2 ?? question, 'required')).toBe(true);
    expect(props(radioC2 ?? question).checked).toBe(true);
    expect(props(byId(question, 'sv-dom-test-matrix-r1-col-0') ?? question).checked).toBe(false);
    expect(attr(byId(question, 'sv-dom-test-matrix-r1-col-0') ?? question, 'aria-invalid')).toBeUndefined();
    expect(attr(byId(question, 'sv-dom-test-matrix-r2-col-0') ?? question, 'aria-invalid')).toBe('true');
    expect(byTag(question, 'table')).toEqual([]);
    for (const node of findAll(question, () => true)) {
      expect(['table', 'grid', 'row', 'cell', 'columnheader']).not.toContain(attr(node, 'role'));
    }
    expect(findAll(question, (node) => attr(node, 'aria-rowcount') !== undefined)).toEqual([]);
  });

  test('multi grid uses native checkboxes and checked row arrays', () => {
    const def = fullDef();
    const grid = def.sections[0]?.questions.find((question) => question.id === 'matrix');
    if (!grid || grid.type !== 'grid') throw new Error('missing grid');
    grid.mode = 'multi';
    const tree = render({
      def,
      state: stateFor(['matrix'], { answers: { matrix: { r1: ['c1', 'c2'] } } }),
    });
    const question = questionNode(tree, 'matrix');
    const checkboxC1 = byId(question, 'sv-dom-test-matrix-r1-col-0');
    const checkboxC2 = byId(question, 'sv-dom-test-matrix-r1-col-1');
    expect(attr(checkboxC1 ?? question, 'type')).toBe('checkbox');
    expect(hasAttr(checkboxC1 ?? question, 'required')).toBe(false);
    expect(attr(checkboxC1 ?? question, 'aria-required')).toBeUndefined();
    expect(props(checkboxC1 ?? question).checked).toBe(true);
    expect(props(checkboxC2 ?? question).checked).toBe(true);
    expect(byTag(question, 'input').every((node) => attr(node, 'type') === 'checkbox')).toBe(true);
  });

  test('renderers are local, require matching validators and cannot replace built-ins', () => {
    const def = fullDef();
    def.sections[0]!.questions.push({ id: 'custom', type: 'tag', title: 'Tag' } as unknown as Question);
    const types = [{ type: 'tag', validate: () => null }];
    const renderers = {
      tag: () => {
        throw Error('unexpected mount');
      },
    };
    expect(() => assertRenderable(def, renderers, types)).not.toThrow();
    expect(() => assertRenderable(def, undefined, types)).toThrow('unsupported question type "tag"');
    expect(() => assertRenderable(def, Object.create(renderers), types)).toThrow('unsupported question type "tag"');
    expect(() => assertRenderable(def, renderers)).toThrow('missing validator for "tag"');
    expect(() => assertRenderable(def, { ...renderers, text: renderers.tag }, types)).toThrow(
      'cannot override built-in renderer "text"',
    );
  });

  test('a definition with an unsupported question type fails loudly', () => {
    const def = fullDef();
    const question = { id: 'pick_future', type: 'future', title: 'Pick from future' } as unknown as Question;
    def.sections[0]?.questions.push(question);
    expect(() => assertRenderable(def)).toThrow(
      'surveysmith: unsupported question type "future" for question "pick_future"',
    );
    expect(() => render({ def, state: stateFor(['pick_future']) })).toThrow(
      'surveysmith: unsupported question type "future" for question "pick_future"',
    );
  });
});

describe('prefill marks and notices', () => {
  test('marks only live prefilled values and shows accepted and rejected notices', () => {
    const tree = render({
      state: stateFor(['role', 'email'], {
        answers: { role: 'other', 'role.other': 'Designer', email: 'a@b.co' },
      }),
      prefilled: { role: 'other', 'role.other': 'Designer', email: 'a@b.co' },
      rejectedCount: 2,
    });
    expect(textOf(byKey(tree, 'prefill-notice') ?? tree)).toBe('3 answers were prefilled, please review');
    expect(textOf(byKey(tree, 'prefill-rejected') ?? tree)).toBe('2 prefilled answers were invalid and ignored.');
    const role = questionNode(tree, 'role');
    expect(attr(role, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(questionNode(tree, 'role'), 'sv-dom-test-role-other-option') ?? tree, SV_ATTR.prefilled)).toBe(
      'true',
    );
    expect(attr(byId(role, 'sv-dom-test-role-opt-0') ?? tree, SV_ATTR.prefilled)).toBeUndefined();
    expect(attr(byId(role, 'sv-dom-test-role-opt-1') ?? tree, SV_ATTR.prefilled)).toBeUndefined();
    const otherInput = byId(role, 'sv-dom-test-role-other');
    expect(attr(otherInput ?? tree, SV_ATTR.prefilled)).toBe('true');
    expect(attr(otherInput ?? tree, 'aria-describedby')).toContain('sv-dom-test-role-prefilled');
    expect(textOf(byId(role, 'sv-dom-test-role-prefilled') ?? role)).toBe('Prefilled — please review');
    const email = questionNode(tree, 'email');
    expect(attr(email, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(email, 'sv-dom-test-email-input') ?? tree, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(email, 'sv-dom-test-email-input') ?? tree, 'aria-describedby')).toBe(
      'sv-dom-test-email-prefilled',
    );
  });

  test('clears a prefilled mark once the respondent changes that answer', () => {
    const tree = render({
      state: stateFor(['role', 'email'], {
        answers: { role: 'b', email: 'a@b.co' },
      }),
      prefilled: { role: 'other', 'role.other': 'Designer', email: 'a@b.co' },
    });
    const role = questionNode(tree, 'role');
    expect(attr(role, SV_ATTR.prefilled)).toBeUndefined();
    expect(attr(byId(role, 'sv-dom-test-role-other-option') ?? tree, SV_ATTR.prefilled)).toBeUndefined();
    expect(attr(byId(role, 'sv-dom-test-role-opt-0') ?? tree, SV_ATTR.prefilled)).toBeUndefined();
    expect(byId(role, 'sv-dom-test-role-prefilled')).toBeUndefined();
    const otherInput = byId(role, 'sv-dom-test-role-other');
    expect(attr(otherInput ?? role, SV_ATTR.prefilled)).toBeUndefined();
    expect(props(otherInput ?? role).disabled).toBe(true);
    const email = questionNode(tree, 'email');
    expect(attr(email, SV_ATTR.prefilled)).toBe('true');
    expect(textOf(byKey(tree, 'prefill-notice') ?? tree)).toBe('3 answers were prefilled, please review');
  });

  test('live prefill marks handle multi and grid values and clear on edits', () => {
    const multiSame = render({
      state: stateFor(['tools'], { answers: { tools: ['y', 'x'] } }),
      prefilled: { tools: ['x', 'y'] },
    });
    const tools = questionNode(multiSame, 'tools');
    expect(attr(tools, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(tools, 'sv-dom-test-tools-opt-0') ?? tools, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(tools, 'sv-dom-test-tools-opt-1') ?? tools, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(tools, 'sv-dom-test-tools-opt-2') ?? tools, SV_ATTR.prefilled)).toBeUndefined();
    expect(textOf(byKey(tools, 'prefilled-note') ?? tools)).toBe('Prefilled — please review');
    const multiChanged = render({
      state: stateFor(['tools'], { answers: { tools: ['y'] } }),
      prefilled: { tools: ['x', 'y'] },
    });
    const changedTools = questionNode(multiChanged, 'tools');
    expect(attr(changedTools, SV_ATTR.prefilled)).toBeUndefined();
    expect(byKey(changedTools, 'prefilled-note')).toBeUndefined();
    expect(findAll(changedTools, (node) => hasAttr(node, SV_ATTR.prefilled))).toEqual([]);
    const multiAdded = render({
      state: stateFor(['tools'], { answers: { tools: ['x', 'y', 'none'] } }),
      prefilled: { tools: ['x', 'y'] },
    });
    expect(attr(questionNode(multiAdded, 'tools'), SV_ATTR.prefilled)).toBeUndefined();

    const gridSame = render({
      state: stateFor(['matrix'], { answers: { matrix: { r2: 'c1', r1: 'c2' } } }),
      prefilled: { matrix: { r1: 'c2', r2: 'c1' } },
    });
    const matrix = questionNode(gridSame, 'matrix');
    expect(attr(matrix, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(matrix, 'sv-dom-test-matrix-r1-col-1') ?? matrix, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(matrix, 'sv-dom-test-matrix-r2-col-0') ?? matrix, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(matrix, 'sv-dom-test-matrix-r1-col-0') ?? matrix, SV_ATTR.prefilled)).toBeUndefined();
    const gridChanged = render({
      state: stateFor(['matrix'], { answers: { matrix: { r1: 'c2', r2: 'c2' } } }),
      prefilled: { matrix: { r1: 'c2', r2: 'c1' } },
    });
    const changedMatrix = questionNode(gridChanged, 'matrix');
    expect(attr(changedMatrix, SV_ATTR.prefilled)).toBeUndefined();
    expect(byKey(changedMatrix, 'prefilled-note')).toBeUndefined();
    expect(findAll(changedMatrix, (node) => hasAttr(node, SV_ATTR.prefilled))).toEqual([]);
    const gridWrongRows = render({
      state: stateFor(['matrix'], { answers: { matrix: { r1: 'c2' } } }),
      prefilled: { matrix: { r2: 'c1' } },
    });
    expect(attr(questionNode(gridWrongRows, 'matrix'), SV_ATTR.prefilled)).toBeUndefined();

    const multiDef = fullDef();
    const multiGrid = multiDef.sections[0]?.questions.find((question) => question.id === 'matrix');
    if (!multiGrid || multiGrid.type !== 'grid') throw new Error('missing grid');
    multiGrid.mode = 'multi';
    const gridMultiSame = render({
      def: multiDef,
      state: stateFor(['matrix'], { answers: { matrix: { r1: ['c2', 'c1'] } } }),
      prefilled: { matrix: { r1: ['c1', 'c2'] } },
    });
    const matrixMulti = questionNode(gridMultiSame, 'matrix');
    expect(attr(matrixMulti, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(matrixMulti, 'sv-dom-test-matrix-r1-col-0') ?? matrixMulti, SV_ATTR.prefilled)).toBe('true');
    expect(attr(byId(matrixMulti, 'sv-dom-test-matrix-r1-col-1') ?? matrixMulti, SV_ATTR.prefilled)).toBe('true');
    const gridMultiChanged = render({
      def: multiDef,
      state: stateFor(['matrix'], { answers: { matrix: { r1: ['c1'] } } }),
      prefilled: { matrix: { r1: ['c1', 'c2'] } },
    });
    const changedMulti = questionNode(gridMultiChanged, 'matrix');
    expect(attr(changedMulti, SV_ATTR.prefilled)).toBeUndefined();
    expect(findAll(changedMulti, (node) => hasAttr(node, SV_ATTR.prefilled))).toEqual([]);
    const gridMultiExtraRow = render({
      def: multiDef,
      state: stateFor(['matrix'], { answers: { matrix: { r1: ['c1', 'c2'], r2: ['c1'] } } }),
      prefilled: { matrix: { r1: ['c1', 'c2'] } },
    });
    expect(attr(questionNode(gridMultiExtraRow, 'matrix'), SV_ATTR.prefilled)).toBeUndefined();
  });

  test('uses singular wording for one rejected prefill answer and omits empty notices', () => {
    const one = render({
      state: stateFor(['role']),
      prefilled: {},
      rejectedCount: 1,
    });
    expect(textOf(byKey(one, 'prefill-rejected') ?? one)).toBe('1 prefilled answer was invalid and ignored.');
    expect(byKey(one, 'prefill-notice')).toBeUndefined();
    const none = render({ state: stateFor(['role']) });
    expect(byKey(none, 'prefill-notice')).toBeUndefined();
    expect(byKey(none, 'prefill-rejected')).toBeUndefined();
    expect(findAll(none, (node) => hasAttr(node, SV_ATTR.prefilled))).toEqual([]);
  });
});

describe('errors', () => {
  test('renders an error summary at the top linking to each field with readable messages', () => {
    const tree = render({
      state: stateFor(['role', 'email'], {
        errors: {
          role: [
            {
              code: 'submission/missing-required',
              severity: 'error',
              path: '/answers/role',
              message: 'Answer role',
            },
          ],
          email: [
            {
              code: 'submission/invalid-format',
              severity: 'error',
              path: '/answers/email',
              message: 'Email',
            },
          ],
        },
        progress: { currentPage: 1, totalPages: 1, answered: 0, total: 2 },
      }),
    });
    const page = byKey(tree, 'page') ?? tree;
    const pageKeys = elementChildren(page).map((node) => node.key);
    expect(pageKeys.slice(0, 2)).toEqual(['error-summary', 'page-heading']);
    const summary = byKey(tree, 'error-summary');
    expect(summary?.tag).toBe('div');
    expect(attr(summary ?? tree, 'role')).toBe('alert');
    expect(attr(summary ?? tree, 'tabindex')).toBe('-1');
    expect(attr(summary ?? tree, SV_ATTR.errorSummary)).toBe('');
    expect(attr(summary ?? tree, 'aria-labelledby')).toBe('sv-dom-test-error-summary-title');
    expect(textOf(byKey(summary ?? tree, 'title') ?? tree)).toBe('There is a problem');
    const links = findAll(summary ?? tree, (node) => node.tag === 'a');
    expect(links.map((link) => attr(link, 'href'))).toEqual(['#sv-dom-test-role-opt-1', '#sv-dom-test-email-input']);
    expect(links.map(textOf)).toEqual(['Role: Answer this question.', 'Email: Enter a valid email address.']);
    const role = questionNode(tree, 'role');
    expect(textOf(byId(role, 'sv-dom-test-role-error') ?? role)).toBe('Answer this question.');
    const optionB = byId(role, 'sv-dom-test-role-opt-1');
    expect(attr(optionB ?? role, 'aria-invalid')).toBe('true');
    expect(attr(optionB ?? role, 'aria-describedby')).toBe('sv-dom-test-role-description sv-dom-test-role-error');
    expect(attr(byKey(role, 'fieldset') ?? role, 'aria-describedby')).toBeUndefined();
    expect(attr(byKey(role, 'legend') ?? role, 'aria-describedby')).toBeUndefined();
    const emailInput = byId(questionNode(tree, 'email'), 'sv-dom-test-email-input');
    expect(attr(emailInput ?? tree, 'aria-invalid')).toBe('true');
    expect(attr(emailInput ?? tree, 'aria-describedby')).toBe('sv-dom-test-email-error');
    expect(attr(emailInput ?? tree, 'aria-required')).toBe('true');
  });

  test('error summary targets Other text only when Other is selected, and grid rows specifically', () => {
    const selected = render({
      state: stateFor(['role', 'matrix'], {
        answers: { role: 'other', matrix: { r1: 'c1' } },
        errors: {
          role: [
            {
              code: 'submission/missing-other',
              severity: 'error',
              path: '/answers/role.other',
              message: 'Add role',
            },
          ],
          matrix: [
            {
              code: 'submission/option-not-in-list',
              severity: 'error',
              path: '/answers/matrix/r2/1',
              message: 'Options',
            },
          ],
        },
      }),
    });
    const links = findAll(selected, (node) => node.tag === 'a' && hasClass(node, SV_CLASS.errorSummaryLink));
    expect(links.map((link) => attr(link, 'href'))).toEqual([
      '#sv-dom-test-role-other',
      '#sv-dom-test-matrix-r2-col-0',
    ]);
    expect(links.map(textOf)).toEqual(['Role: Enter text for Other.', 'Matrix: Choose one of the available options.']);
    const matrix = questionNode(selected, 'matrix');
    expect(attr(byId(matrix, 'sv-dom-test-matrix-r1-col-0') ?? matrix, 'aria-invalid')).toBeUndefined();
    expect(attr(byId(matrix, 'sv-dom-test-matrix-r2-col-0') ?? matrix, 'aria-invalid')).toBe('true');
    expect(attr(byId(matrix, 'sv-dom-test-matrix-r2-col-1') ?? matrix, 'aria-invalid')).toBe('true');
    expect(attr(byId(questionNode(selected, 'role'), 'sv-dom-test-role-other') ?? selected, 'aria-invalid')).toBe(
      'true',
    );
    expect(
      attr(byId(questionNode(selected, 'role'), 'sv-dom-test-role-opt-0') ?? selected, 'aria-invalid'),
    ).toBeUndefined();

    const orphan = render({
      state: stateFor(['role'], {
        answers: { role: 'a' },
        errors: {
          role: [
            {
              code: 'submission/other-not-selected',
              severity: 'error',
              path: '/answers/role.other',
              message: 'Clear role',
            },
          ],
        },
      }),
    });
    const orphanLink = find(orphan, (node) => node.tag === 'a' && hasClass(node, SV_CLASS.errorSummaryLink));
    expect(attr(orphanLink ?? orphan, 'href')).toBe('#sv-dom-test-role-opt-1');
    expect(attr(orphanLink ?? orphan, 'href')).not.toContain('other');
  });

  test('error messages fall back to issue text and no summary renders without errors', () => {
    expect(errorMessage({ code: 'custom/code', severity: 'error', path: '/x', message: 'Custom issue' })).toBe(
      'Custom issue',
    );
    expect(errorMessage({ code: 'custom/code', severity: 'error', path: '/x', message: '' })).toBe(
      'Check this answer.',
    );
    const tree = render({ state: stateFor(['role']) });
    expect(byKey(tree, 'error-summary')).toBeUndefined();
    expect(byClass(tree, SV_CLASS.error)).toEqual([]);
  });
});

describe('focus target logic', () => {
  test('selects error summary, page turn heading or nothing', () => {
    const first = stateFor(['role']);
    expect(focusIntent(null, first)).toBeNull();
    expect(focusIntent(first, stateFor(['role'], { errors: { role: [] } }))).toBe('error-summary');
    expect(focusIntent(first, stateFor(['role'], { answers: { role: 'a' } }))).toBeNull();
    expect(focusIntent(first, stateFor(['role', 'email']))).toBeNull();
    expect(
      focusIntent(first, stateFor(['role'], { progress: { currentPage: 2, totalPages: 2, answered: 0, total: 2 } })),
    ).toBe('page-heading');
    expect(focusIntent(first, stateFor(['role'], { status: 'complete' }))).toBe('page-heading');
  });
});

describe('localization, markup safety, progress and endings', () => {
  test('resolves localized text by locale, then en, then first key', () => {
    expect(resolveLocalizedText('Plain')).toBe('Plain');
    expect(resolveLocalizedText({ en: 'English', de: 'Deutsch' }, 'de')).toBe('Deutsch');
    expect(resolveLocalizedText({ de: 'Deutsch', fr: 'Français' }, 'es')).toBe('Deutsch');
    expect(resolveLocalizedText({ en: 'English', de: 'Deutsch' }, 'fr')).toBe('English');
    expect(resolveLocalizedText(undefined)).toBe('');
  });

  test('uses locale map on page output and keeps root lang to the host page', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'i18n',
      title: { en: 'English title', de: 'Deutscher Titel' },
      sections: [
        {
          id: 's',
          title: { en: 'English section', de: 'Deutscher Abschnitt' },
          questions: [
            {
              id: 'pick',
              type: 'single',
              title: { en: 'English question', de: 'Deutsche Frage' },
              options: [{ value: 'yes', label: { en: 'Yes', de: 'Ja' } }],
            },
          ],
        },
      ],
    };
    const tree = render({
      def,
      locale: 'de',
      state: stateFor(['pick'], { page: { sections: ['s'], questions: ['pick'] } }),
    });
    expect(attr(tree, 'lang')).toBeUndefined();
    expect(textOf(byKey(tree, 'title') ?? tree)).toBe('Deutscher Titel');
    expect(textOf(byKey(tree, 'page-heading') ?? tree)).toBe('Deutscher Abschnitt');
    expect(textOf(questionNode(tree, 'pick'))).toContain('Deutsche Frage');
    expect(textOf(questionNode(tree, 'pick'))).toContain('Ja');
  });

  test('multi-section pages use per-section headings with sectionTitle', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'multi-section',
      title: 'Multi',
      pagination: 'single-page',
      sections: [
        {
          id: 'one',
          title: 'First section',
          description: 'First description',
          questions: [
            { id: 'info_one', type: 'info', title: 'Info one' },
            { id: 'q_one', type: 'text', title: 'Question one' },
          ],
        },
        {
          id: 'two',
          title: 'Second section',
          description: 'Second description',
          questions: [{ id: 'q_two', type: 'text', title: 'Question two' }],
        },
      ],
    };
    const tree = render({
      def,
      state: stateFor(['info_one', 'q_one', 'q_two'], {
        page: { sections: ['one', 'two'], questions: ['info_one', 'q_one', 'q_two'] },
        progress: { currentPage: 1, totalPages: 1, answered: 0, total: 2 },
      }),
    });
    expect(textOf(byKey(tree, 'page-heading') ?? tree)).toBe('Multi');
    const sectionHeadings = findAll(tree, (node) => hasClass(node, SV_CLASS.sectionTitle));
    expect(sectionHeadings.map((node) => [node.tag, textOf(node)])).toEqual([
      ['h3', 'First section'],
      ['h3', 'Second section'],
    ]);
    for (const [sectionKey, description] of [
      ['section-one', 'First description'],
      ['section-two', 'Second description'],
    ] as const) {
      const children = elementChildren(byKey(tree, sectionKey) ?? tree);
      expect(children.slice(0, 2).map((node) => node.key)).toEqual(['section-heading', 'description']);
      expect(textOf(children[1] ?? tree)).toBe(description);
    }
    expect(elementChildren(questionNode(tree, 'info_one'))[0]?.tag).toBe('h4');
    expect(elementChildren(questionNode(tree, 'q_two'))[0]?.tag).toBe('label');
  });

  test('untitled sections keep question headings at h3 without skipping levels', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'untitled-section',
      title: 'Multi',
      pagination: 'single-page',
      sections: [
        {
          id: 'bare',
          description: 'No section title here',
          questions: [
            { id: 'info_bare', type: 'info', title: 'Bare info' },
            {
              id: 'grid_bare',
              type: 'grid',
              title: 'Bare grid',
              mode: 'single',
              rows: [{ value: 'r', label: 'Row' }],
              columns: [{ value: 'c', label: 'Column' }],
            },
          ],
        },
        {
          id: 'titled',
          title: 'Titled section',
          questions: [{ id: 'info_titled', type: 'info', title: 'Titled info' }],
        },
      ],
    };
    const tree = render({
      def,
      state: stateFor(['info_bare', 'grid_bare', 'info_titled'], {
        page: { sections: ['bare', 'titled'], questions: ['info_bare', 'grid_bare', 'info_titled'] },
        progress: { currentPage: 1, totalPages: 1, answered: 0, total: 0 },
      }),
    });
    const sectionHeadings = findAll(tree, (node) => hasClass(node, SV_CLASS.sectionTitle));
    expect(sectionHeadings.map((node) => [node.tag, textOf(node)])).toEqual([['h3', 'Titled section']]);
    expect(byClass(tree, SV_CLASS.section).map((section) => attr(section, SV_ATTR.section))).toEqual([
      'bare',
      'titled',
    ]);
    expect(byKey(questionNode(tree, 'info_bare'), 'title')?.tag).toBe('h3');
    expect(byKey(questionNode(tree, 'grid_bare'), 'title')?.tag).toBe('h3');
    expect(byKey(questionNode(tree, 'info_titled'), 'title')?.tag).toBe('h4');
  });

  test('hostile strings stay as data in tree text and attributes without injection', () => {
    const hostileId = 'x"><img src=x onerror="window.__xss=true"><span x="';
    const hostileSection = 's"><script>alert(1)</script>';
    const hostileRow = 'r"><img src=x onerror=alert(1)>';
    const hostileOption = 'v"<x>';
    const hostileLabel = '<img onerror=alert(2)>';
    const hostileText = '</textarea><script>alert(3)</script>';
    const hostileError = '<b>bad</b>';
    const hostileEnding = '<script>alert(4)</script>';
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: hostileId,
      title: { en: '<script>title</script>' },
      description: { en: 'A & B "quoted"' },
      endings: { complete: { title: hostileEnding, description: hostileText } },
      sections: [
        {
          id: hostileSection,
          questions: [
            {
              id: 'pick',
              type: 'single',
              title: hostileLabel,
              description: hostileText,
              options: [{ value: hostileOption, label: hostileLabel }],
            },
            {
              id: 'scale',
              type: 'agree',
              title: 'Scale',
              naOption: { label: hostileLabel },
            },
            {
              id: 'grid',
              type: 'grid',
              title: 'Grid',
              mode: 'single',
              rows: [{ value: hostileRow, label: hostileLabel }],
              columns: [{ value: hostileOption, label: hostileLabel }],
            },
            { id: 'note', type: 'longtext', title: 'Note' },
          ],
        },
      ],
    };
    const tree = render({
      def,
      locale: 'en',
      state: stateFor(['pick', 'scale', 'grid', 'note'], {
        page: { sections: [hostileSection], questions: ['pick', 'scale', 'grid', 'note'] },
        answers: {
          pick: hostileOption,
          grid: { [hostileRow]: hostileOption },
          note: hostileText,
        },
        errors: {
          pick: [
            {
              code: 'custom/code',
              severity: 'error',
              path: '/answers/pick',
              message: hostileError,
            },
          ],
        },
      }),
      prefilled: { note: hostileText },
    });
    expect(findAll(tree, (node) => node.tag === 'img' || node.tag === 'script')).toEqual([]);
    expect(attr(tree, SV_ATTR.id)).toBe(hostileId);
    expect(textOf(byKey(tree, 'title') ?? tree)).toBe('<script>title</script>');
    const pick = questionNode(tree, 'pick');
    expect(attr(pick, SV_ATTR.id)).toBe('pick');
    expect(textOf(byKey(pick, 'legend') ?? pick)).toContain(hostileLabel);
    expect(textOf(byId(pick, `sv-${hostileId}-pick-description`) ?? pick)).toBe(hostileText);
    const pickInput = find(pick, (node) => node.tag === 'input');
    expect(attr(pickInput ?? pick, 'id')).toBe(`sv-${hostileId}-pick-opt-0`);
    expect(attr(pickInput ?? pick, 'name')).toBe(`sv-${hostileId}-pick`);
    expect(attr(pickInput ?? pick, 'value')).toBe(hostileOption);
    expect(textOf(byId(pick, `sv-${hostileId}-pick-error`) ?? pick)).toBe(hostileError);
    const grid = questionNode(tree, 'grid');
    expect(attr(byClass(grid, SV_CLASS.gridRow)[0] ?? grid, SV_ATTR.row)).toBe(hostileRow);
    const gridInput = find(grid, (node) => node.tag === 'input');
    expect(attr(gridInput ?? grid, 'id')).toBe(`sv-${hostileId}-grid-${hostileRow}-col-0`);
    expect(attr(gridInput ?? grid, 'name')).toBe(`sv-${hostileId}-grid-${hostileRow}`);
    expect(attr(gridInput ?? grid, 'value')).toBe(hostileOption);
    expect(textOf(byClass(grid, SV_CLASS.gridRowLabel)[0] ?? grid)).toBe(hostileLabel);
    expect(textOf(byClass(grid, SV_CLASS.optionLabel)[0] ?? grid)).toBe(hostileLabel);
    expect(textOf(questionNode(tree, 'scale'))).toContain(hostileLabel);
    const note = questionNode(tree, 'note');
    expect(props(byId(note, `sv-${hostileId}-note-input`) ?? note).value).toBe(hostileText);

    const ending = render({
      def,
      state: stateFor([], { status: 'complete' }),
      submitError: hostileError,
    });
    expect(textOf(byKey(ending, 'ending-heading') ?? ending)).toBe(hostileEnding);
    expect(textOf(byKey(ending, 'ending-description') ?? ending)).toBe(hostileText);
    expect(textOf(byKey(ending, 'submit-error') ?? ending)).toContain(hostileError);
    expect(findAll(ending, (node) => node.tag === 'img' || node.tag === 'script')).toEqual([]);
  });

  test('unstyled mode adds a hook class and progress is a polite status region', () => {
    const tree = render({ unstyled: true, state: stateFor(['role']) });
    expect(attr(tree, 'class')).toBe('sv-root sv-unstyled');
    expect(progressText({ currentPage: 2, totalPages: 3, answered: 4, total: 10 })).toBe(
      'Page 2 of 3 · 4 of 10 answered',
    );
    expect(attr(byKey(tree, 'progress') ?? tree, 'role')).toBe('status');
    const noPages = render({
      state: stateFor(['role'], {
        progress: { currentPage: 0, totalPages: 0, answered: 0, total: 0 },
      }),
    });
    expect(byKey(noPages, 'progress')).toBeUndefined();
  });

  test('ending screens use configured endings and fallback headings', () => {
    const def = fullDef();
    def.endings = {
      complete: { title: 'All done', description: 'Saved.' },
      'screen-out': { title: 'Not eligible' },
    };
    const complete = render({ def, state: stateFor([], { status: 'complete' }) });
    expect(attr(complete, SV_ATTR.state)).toBe('complete');
    expect(byKey(complete, 'ending-heading')?.tag).toBe('h2');
    expect(textOf(byKey(complete, 'ending-heading') ?? complete)).toBe('All done');
    expect(textOf(byKey(complete, 'ending-description') ?? complete)).toBe('Saved.');
    expect(byTag(complete, 'form')).toEqual([]);
    const screenOut = render({ def, state: stateFor([], { status: 'screen-out' }) });
    expect(textOf(byKey(screenOut, 'ending-heading') ?? screenOut)).toBe('Not eligible');

    const fallbackDef = fullDef();
    delete fallbackDef.endings;
    const fallbackComplete = render({ def: fallbackDef, state: stateFor([], { status: 'complete' }) });
    const fallbackScreenOut = render({ def: fallbackDef, state: stateFor([], { status: 'screen-out' }) });
    expect(textOf(byKey(fallbackComplete, 'ending-heading') ?? fallbackComplete)).toBe('Thank you');
    expect(textOf(byKey(fallbackScreenOut, 'ending-heading') ?? fallbackScreenOut)).toBe('Survey ended');
  });

  test('ending handles submitting, submit errors and retry', () => {
    const submitting = render({
      state: stateFor([], { status: 'complete' }),
      submitting: true,
    });
    expect(attr(byKey(submitting, 'ending') ?? submitting, 'aria-busy')).toBe('true');
    expect(textOf(byKey(submitting, 'status') ?? submitting)).toBe('Submitting…');
    const failed = render({
      state: stateFor([], { status: 'complete' }),
      submitError: 'Your answers could not be submitted. Please try again.',
    });
    const errorBox = byKey(failed, 'submit-error');
    expect(attr(errorBox ?? failed, 'role')).toBe('alert');
    expect(attr(errorBox ?? failed, 'tabindex')).toBe('-1');
    expect(attr(errorBox ?? failed, SV_ATTR.errorSummary)).toBe('');
    const retry = byKey(errorBox ?? failed, 'retry');
    expect(retry?.tag).toBe('button');
    expect(attr(retry ?? failed, SV_ATTR.action)).toBe('retry');
    expect(textOf(retry ?? failed)).toBe('Try again');
  });

  test('question and action keys are stable across answer, error and page-state changes', () => {
    const before = render({ state: stateFor(['role', 'email']) });
    const after = render({
      state: stateFor(['role', 'email'], {
        answers: { role: 'a', email: 'a@b.co' },
        errors: {
          role: [{ code: 'submission/missing-required', severity: 'error', path: '/answers/role', message: 'x' }],
        },
        isLastPage: false,
        progress: { currentPage: 1, totalPages: 2, answered: 1, total: 2 },
      }),
    });
    const beforePage = byKey(before, 'page') ?? before;
    const afterPage = byKey(after, 'page') ?? after;
    expect(matchChildren(beforePage.children ?? [], afterPage.children ?? [])).toEqual([-1, 0, 1, 2]);
    const beforeRole = questionNode(before, 'role');
    const afterRole = questionNode(after, 'role');
    expect(byKey(beforeRole, 'fieldset')?.key).toBe('fieldset');
    expect(byKey(afterRole, 'fieldset')?.key).toBe('fieldset');
    const beforeInput = find(beforeRole, (node) => node.tag === 'input');
    const afterInput = find(afterRole, (node) => node.tag === 'input');
    expect(beforeInput?.key).toBe(afterInput?.key);
    expect(byKey(before, 'primary')?.tag).toBe(byKey(after, 'primary')?.tag);
    expect(byKey(before, 'primary')?.key).toBe('primary');
  });

  test('styles.css exposes layers, variables, grid flow layout and media preferences', () => {
    const css = readFileSync(join(import.meta.dir, '../src/styles.css'), 'utf8');
    expect(css).toContain('@layer sv.base, sv.theme;');
    expect(css).toContain('--sv-color-bg:');
    expect(css).toContain('--sv-space-4:');
    expect(css).toContain('--sv-font-family:');
    expect(css).toContain('--sv-radius:');
    expect(css).toContain('prefers-color-scheme: dark');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('forced-colors: active');
    expect(css).toContain('@container sv (max-width: 44rem)');
    expect(css).toContain('.sv-root [hidden]');
    expect(css).toContain('box-sizing: border-box');
    expect(css).toContain('min-block-size: var(--sv-touch-target)');
    expect(css).toContain('min-inline-size: var(--sv-control-size)');
    expect(css).toContain('display: flow-root');
    expect(css).toContain('float: inline-start');
    expect(css).toContain('@keyframes sv-fade');
    expect(css).toContain('.sv-root.sv-fade');
    expect(css).toContain('.sv-motion-toggle');
    expect(css).not.toContain('inset-inline-start');
    expect(css).not.toContain('color: Mark');
    expect(css).not.toContain('.sv-button:disabled');
    expect(css).not.toContain('.sv-page-heading:focus');
    expect(css).not.toContain('@import');
    expect((css.match(/\{/g) ?? []).length).toBe((css.match(/\}/g) ?? []).length);
  });

  test('assertRenderable guards stay intact if RENDERABLE_TYPES is mutated at runtime', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'isolated-set',
      title: 'Isolated Set',
      sections: [{ id: 's1', questions: [{ id: 'q1', type: 'text', title: 'Q1' }] }],
    };
    const mutable = RENDERABLE_TYPES as Set<string>;
    const originalOrder = [...RENDERABLE_TYPES];
    mutable.delete('text');
    try {
      expect(() => assertRenderable(def)).not.toThrow();
      expect(() => assertRenderable(def, { text: () => ({ el: {} as HTMLElement, update() {}, focus() {} }) })).toThrow(
        TypeError,
      );
    } finally {
      mutable.clear();
      for (const entry of originalOrder) mutable.add(entry);
    }
    expect([...RENDERABLE_TYPES]).toEqual(originalOrder);
  });
});

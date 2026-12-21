import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Answers, Issue, Question, State, SurveyDefinition } from '@nejcm/surveysmith-core';
import { createSurvey } from '@nejcm/surveysmith-core';
import { parsePrefill } from '@nejcm/surveysmith-core/agent';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { SV_ATTR as DOM_ATTR, SV_CLASS as DOM_CLASS, renderSurvey } from '../../dom/src/index';
import type { VNode, VNodeChild } from '../../dom/src/vdom';
import { SV_ATTR, SV_CLASS, Survey } from '../src/index';
import { SurveyView } from '../src/render/SurveyView';
import type { RenderContext, SurveyHandlers } from '../src/render/context';
import type { RenderInput } from '../src/render/shared';

const root = join(import.meta.dir, '../../..');
const seed = 'markup-compare';

type CanonNode = {
  tag: string;
  attrs: Record<string, string>;
  checked: boolean;
  disabled: boolean;
  hidden: boolean;
  value?: string;
  children: Array<CanonNode | string>;
};

const voidTags = new Set([
  'input',
  'br',
  'hr',
  'img',
  'meta',
  'link',
  'area',
  'base',
  'col',
  'embed',
  'source',
  'track',
  'wbr',
]);

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos|#x27|#39);/g, (match, entity: string) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x')) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
    return match;
  });
}

function parseHtml(html: string): CanonNode {
  const rootNode: CanonNode = { tag: '#root', attrs: {}, checked: false, disabled: false, hidden: false, children: [] };
  const stack: CanonNode[] = [rootNode];
  const token = /<(\/?)([a-zA-Z0-9-]+)([^>]*)>|([^<]+)/g;
  let match: RegExpExecArray | null;
  while ((match = token.exec(html)) !== null) {
    const [, closing, rawTag, rawAttrs, rawText] = match;
    const parent = stack[stack.length - 1]!;
    if (rawText !== undefined) {
      if (rawText !== '') parent.children.push(decodeEntities(rawText));
      continue;
    }
    const tag = (rawTag ?? '').toLowerCase();
    if (closing === '/') {
      stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    const attrPattern = /([^\s=/>]+)(?:="([^"]*)")?/g;
    let attrMatch: RegExpExecArray | null;
    while ((attrMatch = attrPattern.exec(rawAttrs ?? '')) !== null) {
      const name = (attrMatch[1] ?? '').toLowerCase();
      const value = decodeEntities(attrMatch[2] ?? '');
      attrs[name] = value;
    }
    const node: CanonNode = { tag, attrs, checked: false, disabled: false, hidden: false, children: [] };
    parent.children.push(node);
    if (!voidTags.has(tag)) stack.push(node);
  }
  return rootNode;
}

function mergeText(children: Array<CanonNode | string>): Array<CanonNode | string> {
  const out: Array<CanonNode | string> = [];
  for (const child of children) {
    if (typeof child === 'string') {
      if (child === '') continue;
      const last = out[out.length - 1];
      if (typeof last === 'string') out[out.length - 1] = last + child;
      else out.push(child);
    } else {
      out.push(child);
    }
  }
  return out;
}

function extractInputValue(attrs: Record<string, string>, fallback: string | undefined): string | undefined {
  if (!Object.hasOwn(attrs, 'value')) return fallback;
  const value = attrs.value;
  delete attrs.value;
  return value;
}

function normalizeSelect(children: Array<CanonNode | string>): string | undefined {
  let selected: string | undefined;
  for (const child of children) {
    if (typeof child === 'string' || child.tag !== 'option') continue;
    if (!Object.hasOwn(child.attrs, 'selected')) continue;
    selected = child.attrs.value ?? '';
    delete child.attrs.selected;
  }
  return selected;
}

function normalizeParsed(node: CanonNode): CanonNode {
  const attrs = { ...node.attrs };
  const checked = Object.hasOwn(attrs, 'checked');
  delete attrs.checked;
  const disabled = Object.hasOwn(attrs, 'disabled');
  delete attrs.disabled;
  const hidden = Object.hasOwn(attrs, 'hidden');
  delete attrs.hidden;
  let value = node.value;
  let children = node.children.map((child) => (typeof child === 'string' ? child : normalizeParsed(child)));
  if (node.tag === 'input') value = extractInputValue(attrs, value);
  if (node.tag === 'select') value = normalizeSelect(children);
  if (node.tag === 'textarea') {
    value = children.filter((child): child is string => typeof child === 'string').join('');
    children = [];
  }
  return { tag: node.tag, attrs, checked, disabled, hidden, value, children: mergeText(children) };
}

function normalizeVNode(child: VNodeChild): CanonNode | string {
  if (typeof child === 'string') return child;
  const attrs: Record<string, string> = {};
  for (const [name, value] of Object.entries(child.attrs ?? {})) {
    attrs[name.toLowerCase()] = value;
  }
  const checked = child.props?.checked === true;
  const disabled = child.props?.disabled === true;
  const hidden = child.props?.hidden === true;
  let value = child.props?.value;
  let children = (child.children ?? []).map(normalizeVNode);
  if (child.tag === 'input') value = extractInputValue(attrs, value);
  if (child.tag === 'select') value = normalizeSelect(children) ?? value;
  if (child.tag === 'textarea') {
    value = child.props?.value ?? '';
    children = [];
  }
  return {
    tag: child.tag,
    attrs,
    checked,
    disabled,
    hidden,
    value,
    children: mergeText(children),
  };
}

function normalizeReact(html: string): CanonNode {
  const parsed = parseHtml(html);
  const rootNode = parsed.children[0];
  if (rootNode === undefined || typeof rootNode === 'string') {
    throw new Error('renderToString produced no root element');
  }
  return normalizeParsed(rootNode);
}

function normalizeDom(tree: VNode): CanonNode {
  const node = normalizeVNode(tree);
  if (typeof node === 'string') throw new Error('renderSurvey produced text root');
  return node;
}

function loadFixture(path: string): SurveyDefinition {
  const text = readFileSync(join(root, path), 'utf8');
  return (path.endsWith('.json') ? JSON.parse(text) : Bun.YAML.parse(text)) as SurveyDefinition;
}

function fixturePaths(): string[] {
  const valid = readdirSync(join(root, 'fixtures/valid'))
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.json'))
    .map((name) => `fixtures/valid/${name}`);
  const schemaOnly = readdirSync(join(root, 'fixtures/schema-only'))
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.json'))
    .map((name) => `fixtures/schema-only/${name}`);
  return [...valid, ...schemaOnly, 'examples/sample-survey/survey.yaml'].toSorted();
}

function questionList(def: SurveyDefinition): Question[] {
  const out: Question[] = [];
  for (const section of def.sections) {
    for (const question of section.questions) out.push(question);
  }
  return out;
}

function answerFor(question: Question): unknown {
  switch (question.type) {
    case 'info':
      return undefined;
    case 'single':
    case 'dropdown':
      return question.options[0]?.value;
    case 'multi': {
      const option = question.options[0];
      return option === undefined ? undefined : [option.value];
    }
    case 'grid': {
      const rowAnswer: Record<string, unknown> = {};
      const column = question.columns[0];
      if (column === undefined) return undefined;
      for (const row of question.rows) {
        rowAnswer[row.value] = question.mode === 'single' ? column.value : [column.value];
      }
      return rowAnswer;
    }
    case 'agree':
      return 3;
    case 'text':
    case 'longtext':
      return 'answer';
    case 'number':
      return question.min ?? (question.max !== undefined && question.max < 0 ? question.max : 0);
    case 'boolean':
      return true;
    case 'date':
      return '2024-02-29';
    case 'nps':
      return 7;
    case 'rating':
      return Math.min(3, question.max ?? 5);
    case 'slider':
      return question.min;
    case 'ranking':
      return question.options.map((option) => option.value);
  }
}

function sampleAnswers(def: SurveyDefinition): Answers {
  const answers: Answers = {};
  for (const question of questionList(def)) {
    const value = answerFor(question);
    if (value !== undefined) answers[question.id] = value;
  }
  return answers;
}

function issue(code: string, path: string): Issue {
  return { code, severity: 'error', path, message: code.slice(code.indexOf('/') + 1) };
}

function surfaceErrors(def: SurveyDefinition, state: State): State {
  const errors: Record<string, Issue[]> = {};
  let found = false;
  for (const question of questionList(def)) {
    if (!state.page.questions.includes(question.id) || question.type === 'info') continue;
    found = true;
    if (question.type === 'text' && question.format === 'email') {
      errors[question.id] = [issue('submission/invalid-format', `/answers/${question.id}`)];
    } else if (question.type === 'number') {
      errors[question.id] = [issue('submission/out-of-range', `/answers/${question.id}`)];
    } else if (question.type === 'date') {
      errors[question.id] = [issue('submission/invalid-date', `/answers/${question.id}`)];
    } else if (question.required === true) {
      errors[question.id] = [issue('submission/missing-required', `/answers/${question.id}`)];
    } else {
      errors[question.id] = [issue('submission/wrong-shape', `/answers/${question.id}`)];
    }
  }
  if (!found) {
    const question = questionList(def).find((candidate) => candidate.type !== 'info');
    if (question !== undefined) errors[question.id] = [issue('submission/missing-required', `/answers/${question.id}`)];
  }
  return { ...state, errors };
}

function badInputState(def: SurveyDefinition): State {
  const survey = createSurvey(def, { seed });
  const base = survey.getState();
  const blocked: Record<string, Issue[]> = {};
  let found = false;
  for (const question of questionList(def)) {
    if (!base.page.questions.includes(question.id)) continue;
    if (question.type === 'number') {
      blocked[question.id] = [issue('submission/wrong-shape', `/answers/${question.id}`)];
      found = true;
    } else if (question.type === 'date') {
      blocked[question.id] = [issue('submission/invalid-date', `/answers/${question.id}`)];
      found = true;
    }
  }
  if (!found) {
    const question = questionList(def).find(
      (candidate) => base.page.questions.includes(candidate.id) && candidate.type !== 'info',
    );
    if (question !== undefined) blocked[question.id] = [issue('submission/wrong-shape', `/answers/${question.id}`)];
  }
  if (Object.keys(blocked).length > 0) survey.next({ blocked });
  return survey.getState();
}

function rankingMovedState(def: SurveyDefinition, state: State): { state: State; status: Record<string, string> } {
  const answers: Answers = { ...state.answers };
  const status: Record<string, string> = {};
  for (const question of questionList(def)) {
    if (question.type !== 'ranking' || question.options.length < 2) continue;
    const moved = [question.options[question.options.length - 1]!, ...question.options.slice(0, -1)];
    answers[question.id] = moved.map((option) => option.value);
    const label = typeof moved[0]!.label === 'string' ? moved[0]!.label : Object.values(moved[0]!.label)[0]!;
    status[question.id] = `Item "${label}" moved to position 1 of ${moved.length}`;
  }
  return { state: { ...state, answers }, status };
}

function compareFixture(def: SurveyDefinition, answers?: Answers, prefilled?: Answers): void {
  const survey = createSurvey(def, { seed, ...(answers === undefined ? {} : { answers }) });
  const state: State = survey.getState();
  const domTree = renderSurvey({
    def,
    state,
    optionOrder: (questionId) => survey.getOptionOrder(questionId),
    prefilled,
  });
  const reactHtml = renderToString(
    createElement(Survey, {
      definition: def,
      options: {
        seed,
        ...(answers === undefined ? {} : { answers }),
        ...(prefilled === undefined ? {} : { prefilled }),
      },
    }),
  );
  expect(normalizeReact(reactHtml)).toEqual(normalizeDom(domTree));
}

const dummyHandlers: SurveyHandlers = {
  setAnswer: () => {},
  otherInput: () => {},
  controlInput: () => {},
  controlChange: () => {},
  controlKeyUp: () => {},
  controlWheel: () => {},
  rankMove: () => {},
  summaryClick: () => {},
  formSubmit: () => {},
  goBack: () => {},
  retry: () => {},
  motionToggle: () => {},
};

function compareInput(input: RenderInput, label: string): void {
  const domTree = renderSurvey(input);
  const ctx: RenderContext = { input, handlers: dummyHandlers };
  const reactHtml = renderToString(createElement(SurveyView, { ctx }));
  expect({ state: label, markup: normalizeReact(reactHtml) }).toEqual({
    state: label,
    markup: normalizeDom(domTree),
  });
}

function parityDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'parity-states',
    title: 'Parity states',
    description: 'All first types',
    pagination: 'section',
    hidden: [{ id: 'src', values: ['a', 'b'] }],
    endings: {
      complete: { title: 'Done', description: 'Saved.' },
      'screen-out': { title: 'Not eligible' },
    },
    sections: [
      {
        id: 'one',
        title: 'One',
        description: 'Section one',
        questions: [
          { id: 'intro', type: 'info', title: 'Info', description: 'Info text' },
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
            other: true,
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
              { value: 'none', label: 'None', exclusive: true },
            ],
          },
          {
            id: 'matrix',
            type: 'grid',
            title: 'Matrix',
            mode: 'single',
            required: true,
            rows: [
              { value: 'r1', label: 'Row 1' },
              { value: 'r2', label: 'Row 2' },
            ],
            columns: [
              { value: 'c1', label: 'C1' },
              { value: 'c2', label: 'C2' },
            ],
          },
          { id: 'scale', type: 'agree', title: 'Scale', required: true, naOption: { label: 'Not sure' } },
          { id: 'email', type: 'text', title: 'Email', format: 'email', required: true },
          { id: 'note', type: 'longtext', title: 'Note', required: true },
        ],
      },
      {
        id: 'two',
        title: 'Two',
        questions: [{ id: 'followup', type: 'text', title: 'Followup' }],
      },
    ],
  };
}

function parityState(overrides: Partial<State>): State {
  return {
    status: 'in-progress',
    page: { sections: ['one'], questions: [] },
    answers: {},
    hidden: {},
    errors: {},
    progress: { currentPage: 1, totalPages: 1, answered: 0, total: 0 },
    canGoBack: false,
    isLastPage: true,
    ...overrides,
  };
}

describe('react and dom markup parity', () => {
  test('contract constants match the dom adapter', () => {
    expect(SV_ATTR).toEqual(DOM_ATTR);
    expect(SV_CLASS).toEqual(DOM_CLASS);
  });

  const fixtures = fixturePaths();

  test('covers every valid fixture, schema-only fixture and the sample survey', () => {
    expect(fixtures).toContain('fixtures/valid/types-8a.yaml');
    expect(fixtures).toContain('fixtures/valid/types-8b.yaml');
    expect(fixtures).toContain('fixtures/schema-only/dropdown.yaml');
    expect(fixtures).toContain('fixtures/schema-only/ranking.yaml');
    expect(fixtures).toContain('examples/sample-survey/survey.yaml');
    expect(fixtures.length).toBe(22);
  });

  for (const path of fixtures) {
    test(`all states match dom for ${path}`, () => {
      const def = loadFixture(path);
      const answers = sampleAnswers(def);
      compareFixture(def);
      compareFixture(def, answers);
      compareFixture(def, answers, answers);

      const survey = createSurvey(def, { seed });
      const base = survey.getState();
      const optionOrder = (questionId: string): string[] => survey.getOptionOrder(questionId);
      const answeredSurvey = createSurvey(def, { seed, answers });
      const answeredState = answeredSurvey.getState();
      const rankingMoved = rankingMovedState(def, answeredState);

      compareInput({ def, state: base, optionOrder }, 'untouched');
      compareInput({ def, state: answeredState, optionOrder }, 'answered');
      compareInput({ def, state: surfaceErrors(def, base), optionOrder }, 'errors');
      compareInput(
        {
          def,
          state: answeredState,
          optionOrder,
          prefilled: answers,
          rejectedCount: 1,
        },
        'prefilled',
      );
      compareInput(
        {
          def,
          state: base,
          optionOrder,
          exitHook: true,
          skipAnimations: false,
        },
        'exit',
      );
      compareInput(
        {
          def,
          state: base,
          optionOrder,
          exitHook: true,
          skipAnimations: true,
        },
        'exit skipped',
      );
      const completeState: State = {
        ...base,
        status: 'complete',
        page: { sections: [], questions: [] },
        errors: {},
        canGoBack: false,
        isLastPage: true,
      };
      compareInput({ def, state: completeState, optionOrder }, 'ending complete');
      compareInput({ def, state: { ...completeState, status: 'screen-out' }, optionOrder }, 'ending screen-out');
      compareInput(
        { def, state: rankingMoved.state, optionOrder, rankingStatus: rankingMoved.status },
        'ranking moved',
      );
      compareInput({ def, state: badInputState(def), optionOrder }, 'bad-input');
    });
  }

  test('input validity badInput merge matches dom', () => {
    const def = loadFixture('e2e/fixtures/input-validity.json');
    const survey = createSurvey(def, { seed });
    const base = survey.getState();
    const errors: Record<string, Issue[]> = {
      opt_num: [
        issue('submission/wrong-shape', '/answers/opt_num'),
        issue('submission/missing-required', '/answers/req_num'),
      ],
      req_num: [issue('submission/out-of-range', '/answers/req_num')],
      req_date: [issue('submission/invalid-date', '/answers/req_date')],
    };
    compareInput(
      {
        def,
        state: { ...base, errors },
        optionOrder: (questionId) => survey.getOptionOrder(questionId),
      },
      'mixed badInput and core errors',
    );
  });

  test('next({ blocked }) renders precedence messages without missing-required and matches dom', () => {
    const def = loadFixture('e2e/fixtures/input-validity.json');
    const survey = createSurvey(def, { seed });
    survey.next({
      blocked: {
        opt_num: [issue('submission/wrong-shape', '/answers/opt_num')],
        req_date: [issue('submission/invalid-date', '/answers/req_date')],
      },
    });
    const input: RenderInput = {
      def,
      state: survey.getState(),
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
    };
    compareInput(input, 'next({ blocked }) precedence');
    const html = renderToString(createElement(SurveyView, { ctx: { input, handlers: dummyHandlers } }));
    expect(html).toContain('data-sv-error-summary=""');
    expect(html).toContain('Optional number: Enter a valid answer.');
    expect(html).toContain('Required number: Answer this question.');
    expect(html).toContain('Required date: Enter a real date in YYYY-MM-DD format.');
    expect(html).not.toContain('Required date: Answer this question.');
  });

  test('ending screen matches dom markup', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'ending-parity',
      title: 'Ending',
      sections: [],
      endings: { complete: { title: 'All done', description: 'Saved.' } },
    };
    compareFixture(def);
  });

  test('unstyled mode matches dom markup', () => {
    const def = loadFixture('fixtures/valid/basic.json');
    const survey = createSurvey(def);
    const domTree = renderSurvey({
      def,
      state: survey.getState(),
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      unstyled: true,
    });
    const reactHtml = renderToString(createElement(Survey, { definition: def, unstyled: true }));
    expect(normalizeReact(reactHtml)).toEqual(normalizeDom(domTree));
  });
});

describe('react and dom markup parity across first-type states', () => {
  test('error summary and inline errors match dom for all first types', () => {
    const def = parityDef();
    const survey = createSurvey(def);
    survey.next();
    const state = survey.getState();
    compareInput(
      {
        def,
        state,
        optionOrder: (questionId) => survey.getOptionOrder(questionId),
      },
      'errors',
    );
    const html = renderToString(
      createElement(SurveyView, {
        ctx: { input: { def, state }, handlers: dummyHandlers },
      }),
    );
    expect(html).toContain('role="alert"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('data-sv-error-summary=""');
  });

  test('missing Other text and invalid email errors match dom', () => {
    const def = parityDef();
    const survey = createSurvey(def, {
      answers: {
        role: 'other',
        tools: ['x'],
        matrix: { r1: 'c1' },
        scale: 3,
        email: 'not-an-email',
        note: '',
      },
    });
    survey.next();
    const state = survey.getState();
    compareInput(
      {
        def,
        state,
        optionOrder: (questionId) => survey.getOptionOrder(questionId),
      },
      'other and email errors',
    );
    const input: RenderInput = { def, state };
    const html = renderToString(createElement(SurveyView, { ctx: { input, handlers: dummyHandlers } }));
    expect(html).toContain('id="sv-parity-states-email-error"');
    expect(html).toContain('href="#sv-parity-states-role-other"');
    expect(html).toContain('aria-invalid="true"');
  });

  test('answered states with Other, grid, agree, text and longtext match dom', () => {
    const def = parityDef();
    const answers: Answers = {
      role: 'other',
      'role.other': 'Designer',
      tools: ['x', 'y'],
      matrix: { r1: 'c1', r2: 'c2' },
      scale: 'na',
      email: 'a@b.co',
      note: 'Long answer',
    };
    const survey = createSurvey(def, { seed, answers });
    compareInput(
      {
        def,
        state: survey.getState(),
        optionOrder: (questionId) => survey.getOptionOrder(questionId),
        prefilled: answers,
      },
      'answered first types',
    );
    const html = renderToString(
      createElement(Survey, { definition: def, options: { seed, answers, prefilled: answers } }),
    );
    expect(html).toContain('data-sv-prefilled="true"');
    expect(html).toContain('checked=""');
    expect(html).toContain('Long answer');
  });

  test('prefilled mapping and rejected count match dom', () => {
    const def = parityDef();
    const survey = createSurvey(def, {
      answers: { role: 'a', tools: ['x'], email: 'a@b.co' },
    });
    compareInput(
      {
        def,
        state: survey.getState(),
        optionOrder: (questionId) => survey.getOptionOrder(questionId),
        prefilled: { role: 'a', 'role.other': 'Designer', tools: ['y', 'x'], email: 'a@b.co' },
        rejectedCount: 2,
      },
      'prefilled and rejected',
    );
  });

  test('deferred prefills behind unanswered gates match dom once revealed', () => {
    const def = loadFixture('fixtures/prefill/developer-tooling-gates.json');
    const parsed = parsePrefill(
      def,
      `#prefill=${encodeURIComponent(JSON.stringify({ q14: ['shared_skills'], q19_agents: ['cursor'] }))}`,
    );
    expect(parsed.rejectedCount).toBe(0);
    const survey = createSurvey(def, { seed, prefilled: parsed.answers });
    const input = (): RenderInput => ({
      def,
      state: survey.getState(),
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      prefilled: parsed.answers,
    });
    compareInput(input(), 'deferred prefill gate page');
    expect(renderToString(createElement(SurveyView, { ctx: { input: input(), handlers: dummyHandlers } }))).toContain(
      '2 answers were prefilled, please review',
    );
    survey.setAnswer('q3', '4_6');
    survey.setAnswer('q5', 'm6_11');
    survey.next();
    survey.next();
    expect(survey.getState().page.questions).toEqual(['q14']);
    compareInput(input(), 'deferred prefill revealed');
    const html = renderToString(createElement(SurveyView, { ctx: { input: input(), handlers: dummyHandlers } }));
    expect(html).toContain('data-sv-prefilled="true"');
    expect(html).not.toContain('invalid and ignored');
  });

  test('page two with Back and exit hook markup match dom', () => {
    const def = parityDef();
    const survey = createSurvey(def, {
      answers: {
        role: 'a',
        tools: ['x'],
        matrix: { r1: 'c1', r2: 'c2' },
        scale: 3,
        email: 'a@b.co',
        note: 'done',
      },
    });
    survey.next();
    const state = survey.getState();
    expect(state.canGoBack).toBe(true);
    for (const exitHook of [true, false]) {
      for (const skipAnimations of [true, false]) {
        compareInput(
          {
            def,
            state,
            optionOrder: (questionId) => survey.getOptionOrder(questionId),
            exitHook,
            skipAnimations,
          },
          `page two exitHook=${exitHook} skipAnimations=${skipAnimations}`,
        );
      }
    }
  });

  test('answered sample survey page two with Back matches dom', () => {
    const def = loadFixture('examples/sample-survey/survey.yaml');
    const survey = createSurvey(def, {
      seed,
      answers: { transport: 'car', visits: 'weekly', email: 'a@b.co' },
    });
    survey.next();
    compareInput(
      {
        def,
        state: survey.getState(),
        optionOrder: (questionId) => survey.getOptionOrder(questionId),
        prefilled: { transport: 'car', email: 'a@b.co' },
      },
      'sample page two',
    );
  });

  test('ending states match dom: complete, screen-out, submitting and submit error', () => {
    const def = parityDef();
    const endingStates: State[] = [
      parityState({ status: 'complete', page: { sections: [], questions: [] } }),
      parityState({ status: 'screen-out', page: { sections: [], questions: [] } }),
    ];
    for (const state of endingStates) {
      compareInput({ def, state }, `ending ${state.status}`);
      compareInput({ def, state, submitting: true }, `submitting ${state.status}`);
      compareInput(
        { def, state, submitError: 'Your answers could not be submitted. Please try again.' },
        `submit error ${state.status}`,
      );
    }
  });
});

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Answers, State, SurveyDefinition } from '@surveysmith/core';
import { createSurvey } from '@surveysmith/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { SV_ATTR as DOM_ATTR, SV_CLASS as DOM_CLASS } from '../../dom/src/contract';
import { renderSurvey } from '../../dom/src/render';
import type { VNode, VNodeChild } from '../../dom/src/vdom';
import { SV_ATTR, SV_CLASS } from '../src/contract';
import { Survey } from '../src/index';
import { SurveyView } from '../src/render/SurveyView';
import type { RenderContext, SurveyHandlers } from '../src/render/context';
import type { RenderInput } from '../src/render/shared';

const root = join(import.meta.dir, '../../..');
const firstTypes = new Set(['single', 'multi', 'grid', 'agree', 'text', 'longtext', 'info']);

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
  if (node.tag === 'textarea') {
    value = children.filter((child): child is string => typeof child === 'string').join('');
    children = [];
    delete attrs.value;
  }
  return { tag: node.tag, attrs, checked, disabled, hidden, value, children: mergeText(children) };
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
  if (rootNode === undefined || typeof rootNode === 'string')
    throw new Error('renderToString produced no root element');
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

function usesFirstTypesOnly(def: SurveyDefinition): boolean {
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (!firstTypes.has(question.type)) return false;
    }
  }
  return true;
}

function fixturePaths(): string[] {
  const valid = readdirSync(join(root, 'fixtures/valid'))
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.json'))
    .map((name) => `fixtures/valid/${name}`);
  return [...valid, 'examples/sample-survey/survey.yaml'].toSorted();
}

const seed = 'markup-compare';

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

describe('react and dom markup parity', () => {
  test('contract constants and stylesheet match the dom adapter', () => {
    expect(SV_ATTR).toEqual(DOM_ATTR);
    expect(SV_CLASS).toEqual(DOM_CLASS);
    expect(readFileSync(join(import.meta.dir, '../src/styles.css'), 'utf8')).toBe(
      readFileSync(join(import.meta.dir, '../../dom/src/styles.css'), 'utf8'),
    );
  });

  for (const path of fixturePaths()) {
    const def = loadFixture(path);
    if (!usesFirstTypesOnly(def)) continue;
    test(`initial page markup matches dom for ${path}`, () => {
      compareFixture(def);
    });
  }

  test('prefilled answers and notices match dom markup', () => {
    const def = loadFixture('examples/sample-survey/survey.yaml');
    compareFixture(
      def,
      { role: 'developer', 'role.other': 'Designer', email: 'a@b.co' },
      {
        role: 'other',
        'role.other': 'Designer',
        email: 'a@b.co',
      },
    );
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

const dummyHandlers: SurveyHandlers = {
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

function compareInput(input: RenderInput): void {
  const domTree = renderSurvey(input);
  const ctx: RenderContext = { input, handlers: dummyHandlers };
  const reactHtml = renderToString(createElement(SurveyView, { ctx }));
  expect(normalizeReact(reactHtml)).toEqual(normalizeDom(domTree));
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

describe('react and dom markup parity across states', () => {
  test('error summary and inline errors match dom for all first types', () => {
    const def = parityDef();
    const survey = createSurvey(def);
    survey.next();
    const state = survey.getState();
    compareInput({
      def,
      state,
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
    });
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
    compareInput({
      def,
      state,
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
    });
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
    compareInput({
      def,
      state: survey.getState(),
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      prefilled: answers,
    });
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
    compareInput({
      def,
      state: survey.getState(),
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      prefilled: { role: 'a', 'role.other': 'Designer', tools: ['y', 'x'], email: 'a@b.co' },
      rejectedCount: 2,
    });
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
        compareInput({
          def,
          state,
          optionOrder: (questionId) => survey.getOptionOrder(questionId),
          exitHook,
          skipAnimations,
        });
      }
    }
  });

  test('answered sample survey page two with Back matches dom', () => {
    const def = loadFixture('examples/sample-survey/survey.yaml');
    const survey = createSurvey(def, {
      seed,
      answers: { role: 'developer', usage: 'daily', email: 'a@b.co' },
    });
    survey.next();
    compareInput({
      def,
      state: survey.getState(),
      optionOrder: (questionId) => survey.getOptionOrder(questionId),
      prefilled: { role: 'developer', email: 'a@b.co' },
    });
  });

  test('ending states match dom: complete, screen-out, submitting and submit error', () => {
    const def = parityDef();
    const endingStates: State[] = [
      parityState({ status: 'complete', page: { sections: [], questions: [] } }),
      parityState({ status: 'screen-out', page: { sections: [], questions: [] } }),
    ];
    for (const state of endingStates) {
      compareInput({ def, state });
      compareInput({ def, state, submitting: true });
      compareInput({ def, state, submitError: 'Your answers could not be submitted. Please try again.' });
    }
  });
});

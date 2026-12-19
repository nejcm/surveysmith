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

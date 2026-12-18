import { describe, expect, test } from 'bun:test';
import type { VNode, VNodeChild } from '../src/vdom';
import { childrenMatchDom, matchChildren, shouldSkipValuePatch } from '../src/vdom';

function el(key?: string, tag = 'div', attrs?: Record<string, string>): VNode {
  return {
    tag,
    ...(key === undefined ? {} : { key }),
    ...(attrs === undefined ? {} : { attrs }),
  };
}

function shapeElement(
  tag: string,
  attrs: Record<string, string> = {},
): { nodeType: number; tagName: string; getAttribute: (name: string) => string | null } {
  return {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    getAttribute: (name: string) => attrs[name] ?? null,
  };
}

describe('matchChildren keyed patch decisions', () => {
  test('matches keyed children across insertions, removals and reorders', () => {
    const oldChildren: VNodeChild[] = [el('a'), el('b'), el('c')];
    const newChildren: VNodeChild[] = [el('summary', 'div'), el('c'), el('a'), el('d')];
    expect(matchChildren(oldChildren, newChildren)).toEqual([-1, 2, 0, -1]);
  });

  test('does not match a reused key with a different tag or duplicate key', () => {
    expect(matchChildren([el('a', 'div')], [el('a', 'span')])).toEqual([-1]);
    expect(matchChildren([el('a'), el('a')], [el('a')])).toEqual([0]);
    expect(matchChildren([el('a')], [el('a'), el('a')])).toEqual([0, -1]);
  });

  test('matches unkeyed text and same-index unkeyed elements only', () => {
    expect(matchChildren(['one', 'two'], ['one', 'changed'])).toEqual([0, 1]);
    expect(matchChildren(['one'], [el('a')])).toEqual([-1]);
    expect(matchChildren([el('a')], ['text'])).toEqual([-1]);
    expect(matchChildren([el('a')], [el(undefined, 'div')])).toEqual([-1]);
    expect(matchChildren([el(undefined, 'span')], [el(undefined, 'span')])).toEqual([0]);
  });

  test('inserting an error summary before the page heading preserves heading and questions', () => {
    const oldChildren: VNodeChild[] = [el('page-heading', 'h2'), el('section-s', 'section')];
    const newChildren: VNodeChild[] = [el('error-summary'), el('page-heading', 'h2'), el('section-s', 'section')];
    expect(matchChildren(oldChildren, newChildren)).toEqual([-1, 0, 1]);
  });
});

describe('shouldSkipValuePatch', () => {
  test('skips live value writes only on focused text controls', () => {
    expect(shouldSkipValuePatch('input', true)).toBe(true);
    expect(shouldSkipValuePatch('textarea', true)).toBe(true);
    expect(shouldSkipValuePatch('input', false)).toBe(false);
    expect(shouldSkipValuePatch('textarea', false)).toBe(false);
    expect(shouldSkipValuePatch('div', true)).toBe(false);
  });
});

describe('childrenMatchDom', () => {
  const text = { nodeType: 3 };

  test('matches rendered element and text shapes including uppercase DOM tag names', () => {
    const children: VNodeChild[] = [el('a', 'div', { 'data-sv-id': 'role', class: 'sv-question' }), 'label'];
    expect(
      childrenMatchDom([shapeElement('div', { 'data-sv-id': 'role', class: 'sv-question' }), text], children),
    ).toBe(true);
    expect(childrenMatchDom([], [])).toBe(true);
  });

  test('rejects injected, missing, wrong-tag, text/element and same-tag identity swaps', () => {
    const children: VNodeChild[] = [el('a', 'div', { 'data-sv-id': 'a' }), el('b', 'div', { 'data-sv-id': 'b' })];
    expect(
      childrenMatchDom(
        [shapeElement('span'), shapeElement('div', { 'data-sv-id': 'a' }), shapeElement('div', { 'data-sv-id': 'b' })],
        children,
      ),
    ).toBe(false);
    expect(childrenMatchDom([shapeElement('div', { 'data-sv-id': 'a' })], children)).toBe(false);
    expect(
      childrenMatchDom(
        [shapeElement('div', { 'data-sv-id': 'a' }), shapeElement('label', { 'data-sv-id': 'b' })],
        children,
      ),
    ).toBe(false);
    expect(childrenMatchDom([text, shapeElement('div', { 'data-sv-id': 'b' })], children)).toBe(false);
    expect(
      childrenMatchDom(
        [shapeElement('div', { 'data-sv-id': 'b' }), shapeElement('div', { 'data-sv-id': 'a' })],
        children,
      ),
    ).toBe(false);
    expect(
      childrenMatchDom(
        [shapeElement('div', { 'data-sv-id': 'other' }), shapeElement('div', { 'data-sv-id': 'b' })],
        children,
      ),
    ).toBe(false);
  });

  test('ignores live value attribute drift on a focused control with stable identity', () => {
    const children: VNodeChild[] = [el('input', 'input', { id: 'sv-x-input', type: 'text', value: 'old' })];
    expect(
      childrenMatchDom([shapeElement('input', { id: 'sv-x-input', type: 'text', value: 'typed' })], children),
    ).toBe(true);
    expect(childrenMatchDom([shapeElement('input', { id: 'host-input', type: 'text', value: 'old' })], children)).toBe(
      false,
    );
  });
});

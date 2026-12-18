import { describe, expect, test } from 'bun:test';
import type { VNode, VNodeChild } from '../src/vdom';
import { childrenMatchDom, matchChildren, shouldSkipValuePatch } from '../src/vdom';

function el(key?: string, tag = 'div'): VNode {
  return key === undefined ? { tag } : { tag, key };
}

function shapeElement(tag: string): { nodeType: number; tagName: string } {
  return { nodeType: 1, tagName: tag.toUpperCase() };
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
    const children: VNodeChild[] = [el('a', 'div'), 'label'];
    expect(childrenMatchDom([shapeElement('div'), text], children)).toBe(true);
    expect(childrenMatchDom([], [])).toBe(true);
  });

  test('rejects injected, missing, reordered and wrong-type DOM children', () => {
    const children: VNodeChild[] = [el('a', 'div'), 'label'];
    expect(childrenMatchDom([shapeElement('span'), shapeElement('div'), text], children)).toBe(false);
    expect(childrenMatchDom([shapeElement('div')], children)).toBe(false);
    expect(childrenMatchDom([shapeElement('div'), shapeElement('label')], children)).toBe(false);
    expect(childrenMatchDom([text, shapeElement('div')], children)).toBe(false);
    expect(childrenMatchDom([shapeElement('div'), text], [el('a', 'span'), 'label'])).toBe(false);
  });
});

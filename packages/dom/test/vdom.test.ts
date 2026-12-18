import { describe, expect, test } from 'bun:test';
import type { VNode, VNodeChild } from '../src/vdom';
import { matchChildren, shouldSkipValuePatch } from '../src/vdom';

function el(key?: string, tag = 'div'): VNode {
  return key === undefined ? { tag } : { tag, key };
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

  test('changing answer state preserves the keyed question and its control nodes', () => {
    const oldChildren: VNodeChild[] = [el('question-role'), el('question-email'), el('actions')];
    const newChildren: VNodeChild[] = [el('question-role'), el('question-email'), el('actions')];
    expect(matchChildren(oldChildren, newChildren)).toEqual([0, 1, 2]);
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

import { expect, test } from 'bun:test';
import { createDomNode, patchDomNode } from '../src/vdom-patch';

const field = (value: string) => ({ tag: 'input', attrs: { value }, props: { value } });

test('patches text in place without replacing the node', () => {
  const doc = { createTextNode: (nodeValue: string) => ({ nodeValue }) } as unknown as Document;
  const node = createDomNode(doc, 'before');
  expect(patchDomNode(doc, node, 'before', 'after')).toBe(node);
  expect(node.nodeValue).toBe('after');
});

test('preserves an unfinished number while empty, then applies a nonempty replacement', () => {
  class Input {
    type = 'number';
    validity = { badInput: true };
    value = '';
    childNodes = [];
    setAttribute(name: string, value: string) {
      if (name === 'value') this.value = value;
    }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'HTMLInputElement');
  Object.defineProperty(globalThis, 'HTMLInputElement', { configurable: true, value: Input });
  try {
    const input = new Input();
    const doc = { createElement: () => input, activeElement: input } as unknown as Document;
    const node = createDomNode(doc, field('1'));
    input.value = '1e';
    patchDomNode(doc, node, field('1'), field(''));
    expect(input.value).toBe('1e');
    patchDomNode(doc, node, field(''), field('42'));
    expect(input.value).toBe('42');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'HTMLInputElement', previous);
    else Reflect.deleteProperty(globalThis, 'HTMLInputElement');
  }
});

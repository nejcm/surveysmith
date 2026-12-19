import {
  childrenMatchDom,
  matchChildren,
  shouldSkipValuePatch,
  type VNode,
  type VNodeChild,
  type VNodeProps,
} from './vdom.js';

function applyAttrs(element: Element, attrs: Record<string, string> | undefined): void {
  if (!attrs) return;
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, value);
}

function syncProps(
  element: Element,
  oldProps: VNodeProps | undefined,
  newProps: VNodeProps | undefined,
  skipValue: boolean,
): void {
  const old = oldProps ?? {};
  const next = newProps ?? {};
  const keys = new Set([...Object.keys(old), ...Object.keys(next)]);
  if (keys.has('value') && !skipValue) {
    if (
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      element instanceof HTMLSelectElement
    ) {
      const value = next.value ?? '';
      if (element.value !== value) element.value = value;
    }
  }
  if (keys.has('checked') && element instanceof HTMLInputElement) {
    const checked = next.checked === true;
    if (element.checked !== checked) element.checked = checked;
  }
  if (keys.has('disabled') && 'disabled' in element) {
    const control = element as HTMLInputElement | HTMLButtonElement | HTMLTextAreaElement;
    const disabled = next.disabled === true;
    if (control.disabled !== disabled) control.disabled = disabled;
  }
  if (keys.has('hidden') && element instanceof HTMLElement) {
    const hidden = next.hidden === true;
    if (element.hidden !== hidden) element.hidden = hidden;
  }
}

export function createDomNode(doc: Document, child: VNodeChild): Node {
  if (typeof child === 'string') return doc.createTextNode(child);
  const element = doc.createElement(child.tag);
  applyAttrs(element, child.attrs);
  child.bind?.(element);
  for (const grandchild of child.children ?? []) element.appendChild(createDomNode(doc, grandchild));
  syncProps(element, undefined, child.props, false);
  return element;
}

function patchChildren(
  doc: Document,
  parent: Element,
  oldChildren: readonly VNodeChild[],
  newChildren: readonly VNodeChild[],
): void {
  if (!childrenMatchDom(parent.childNodes, oldChildren)) {
    parent.replaceChildren(...newChildren.map((child) => createDomNode(doc, child)));
    return;
  }
  const oldNodes = Array.from(parent.childNodes);
  const matches = matchChildren(oldChildren, newChildren);
  const resultNodes: Node[] = [];
  newChildren.forEach((child, index) => {
    const oldIndex = matches[index] ?? -1;
    const oldChild = oldIndex >= 0 ? oldChildren[oldIndex] : undefined;
    const oldNode = oldIndex >= 0 ? oldNodes[oldIndex] : undefined;
    if (oldChild !== undefined && oldNode !== undefined) {
      resultNodes.push(patchDomNode(doc, oldNode, oldChild, child));
    } else {
      resultNodes.push(createDomNode(doc, child));
    }
  });
  const usedOld = new Set(matches.filter((index) => index >= 0));
  for (let index = 0; index < oldNodes.length; index += 1) {
    if (usedOld.has(index)) continue;
    const oldNode = oldNodes[index];
    if (oldNode?.parentNode === parent) parent.removeChild(oldNode);
  }
  for (let index = 0; index < resultNodes.length; index += 1) {
    const node = resultNodes[index];
    if (node === undefined) continue;
    const current = parent.childNodes[index];
    if (current !== node) parent.insertBefore(node, current ?? null);
  }
}

function hasBadInput(element: Element): boolean {
  return (
    element instanceof HTMLInputElement &&
    (element.type === 'number' || element.type === 'date') &&
    element.validity.badInput
  );
}

function patchElement(doc: Document, element: Element, oldNode: VNode, newNode: VNode): void {
  const isBad = hasBadInput(element);
  const nextValue = newNode.attrs?.value ?? '';
  const skipValue =
    (shouldSkipValuePatch(newNode.tag, element === doc.activeElement) && !(isBad && nextValue !== '')) ||
    (isBad && nextValue === '');
  const oldAttrs = oldNode.attrs ?? {};
  const newAttrs = newNode.attrs ?? {};
  for (const name of Object.keys(oldAttrs)) {
    if (!Object.hasOwn(newAttrs, name)) {
      if (skipValue && name === 'value') continue;
      element.removeAttribute(name);
    }
  }
  for (const [name, value] of Object.entries(newAttrs)) {
    if (skipValue && name === 'value') continue;
    if (!Object.hasOwn(oldAttrs, name) || oldAttrs[name] !== value) element.setAttribute(name, value);
  }
  if (newNode.tag === 'input' && newNode.attrs?.value !== undefined && !skipValue) {
    const input = element as HTMLInputElement;
    if (input.value !== newNode.attrs.value) input.value = newNode.attrs.value;
  }
  syncProps(element, oldNode.props, newNode.props, skipValue);
  if (newNode.bind) newNode.bind(element);
  else patchChildren(doc, element, oldNode.children ?? [], newNode.children ?? []);
}

export function patchDomNode(doc: Document, node: Node, oldChild: VNodeChild, newChild: VNodeChild): Node {
  if (typeof oldChild === 'string' && typeof newChild === 'string') {
    if (node.nodeValue !== newChild) node.nodeValue = newChild;
    return node;
  }
  patchElement(doc, node as Element, oldChild as VNode, newChild as VNode);
  return node;
}

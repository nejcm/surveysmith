import type { VNode, VNodeChild, VNodeProps } from '../src/vdom';
import { isVNode } from '../src/vdom';

export function elements(node: VNodeChild): VNode[] {
  if (!isVNode(node)) return [];
  const out: VNode[] = [node];
  for (const child of node.children ?? []) out.push(...elements(child));
  return out;
}

export function textOf(node: VNodeChild): string {
  if (typeof node === 'string') return node;
  return (node.children ?? []).map(textOf).join('');
}

export function attr(node: VNode, name: string): string | undefined {
  return node.attrs?.[name];
}

export function hasAttr(node: VNode, name: string): boolean {
  return node.attrs !== undefined && Object.hasOwn(node.attrs, name);
}

export function classes(node: VNode): string[] {
  return (attr(node, 'class') ?? '').split(/\s+/).filter((value) => value !== '');
}

export function hasClass(node: VNode, name: string): boolean {
  return classes(node).includes(name);
}

export function findAll(root: VNodeChild, predicate: (node: VNode) => boolean): VNode[] {
  return elements(root).filter(predicate);
}

export function find(root: VNodeChild, predicate: (node: VNode) => boolean): VNode | undefined {
  return elements(root).find(predicate);
}

export function byId(root: VNodeChild, id: string): VNode | undefined {
  return find(root, (node) => attr(node, 'id') === id);
}

export function byClass(root: VNodeChild, name: string): VNode[] {
  return findAll(root, (node) => hasClass(node, name));
}

export function filterClass(root: VNodeChild, name: string): VNode[] {
  return byClass(root, name);
}

export function byKey(root: VNodeChild, key: string): VNode | undefined {
  return find(root, (node) => node.key === key);
}

export function byTag(root: VNodeChild, tag: string): VNode[] {
  return findAll(root, (node) => node.tag === tag);
}

export function props(node: VNode): VNodeProps {
  return node.props ?? {};
}

export function childrenOf(node: VNode): VNodeChild[] {
  return node.children ?? [];
}

export function elementChildren(node: VNode): VNode[] {
  return (node.children ?? []).filter((child): child is VNode => isVNode(child));
}

export type VNodeProps = {
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  hidden?: boolean;
};

export type VNode = {
  tag: string;
  bind?: (host: Element) => void;
  key?: string;
  attrs?: Record<string, string>;
  props?: VNodeProps;
  children?: VNodeChild[];
};

export type VNodeChild = VNode | string;

export function isVNode(child: VNodeChild): child is VNode {
  return typeof child !== 'string';
}

export function matchChildren(oldChildren: readonly VNodeChild[], newChildren: readonly VNodeChild[]): number[] {
  const used = Array.from({ length: oldChildren.length }, () => false);
  const keyed = new Map<string, number>();
  oldChildren.forEach((child, index) => {
    if (isVNode(child) && child.key !== undefined && !keyed.has(child.key)) keyed.set(child.key, index);
  });
  return newChildren.map((child, index) => {
    if (isVNode(child) && child.key !== undefined) {
      const oldIndex = keyed.get(child.key);
      if (oldIndex === undefined || used[oldIndex]) return -1;
      const old = oldChildren[oldIndex];
      if (old === undefined || !isVNode(old) || old.tag !== child.tag) return -1;
      used[oldIndex] = true;
      return oldIndex;
    }
    if (index >= oldChildren.length || used[index]) return -1;
    const old = oldChildren[index];
    if (old === undefined) return -1;
    if (typeof child === 'string') {
      if (typeof old !== 'string') return -1;
    } else if (typeof old === 'string' || old.tag !== child.tag || old.key !== undefined) {
      return -1;
    }
    used[index] = true;
    return index;
  });
}

export function shouldSkipValuePatch(tag: string, active: boolean): boolean {
  return active && (tag === 'input' || tag === 'textarea');
}

export type DomChildNode = {
  nodeType: number;
  tagName?: string | null;
  getAttribute?: (name: string) => string | null;
};

export function childrenMatchDom(nodes: ArrayLike<DomChildNode>, children: readonly VNodeChild[]): boolean {
  if (nodes.length !== children.length) return false;
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    const node = nodes[index];
    if (child === undefined || node === undefined) return false;
    if (typeof child === 'string') {
      if (node.nodeType !== 3) return false;
      continue;
    }
    if (node.nodeType !== 1 || node.tagName?.toLowerCase() !== child.tag) return false;
    if (child.attrs !== undefined) {
      if (typeof node.getAttribute !== 'function') return false;
      for (const [name, value] of Object.entries(child.attrs)) {
        if (name === 'value') continue;
        if (node.getAttribute(name) !== value) return false;
      }
    }
  }
  return true;
}

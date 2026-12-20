import type { Issue, Question } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from './contract.js';
import type { ExitContext, TransitionHandle } from '@surveysmith/core/adapter';
import type { FocusIntent } from './focus.js';

export type ActiveExit = {
  context: ExitContext;
  leaving: HTMLElement | null;
  handle: TransitionHandle;
  cleanup: () => void;
};

export function prefersReducedMotion(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

export function findElementById(root: HTMLElement | null, id: string): HTMLElement | null {
  if (root === null) return null;
  for (const element of root.querySelectorAll<HTMLElement>('[id]')) {
    if (element.id === id) return element;
  }
  return null;
}

export function focusIntentTargetAt(root: HTMLElement | null, intent: FocusIntent): void {
  if (intent === null || root === null) return;
  const selector = intent === 'error-summary' ? `[${SV_ATTR.errorSummary}]` : `[${SV_ATTR.pageHeading}]`;
  const element = root.querySelector<HTMLElement>(selector);
  if (element) element.focus();
}

export function focusElementByIdAt(root: HTMLElement | null, id: string): void {
  const element = findElementById(root, id);
  if (element) element.focus();
}

export function runFadeAt(root: HTMLElement | null, unstyledMode: boolean): (() => void) | undefined {
  if (unstyledMode || root === null) return undefined;
  root.classList.remove(SV_CLASS.fade);
  void root.offsetWidth;
  root.classList.add(SV_CLASS.fade);
  const clear = (event: Event): void => {
    if (event.target !== root) return;
    root.classList.remove(SV_CLASS.fade);
    root.removeEventListener('animationend', clear);
  };
  root.addEventListener('animationend', clear);
  return () => root.removeEventListener('animationend', clear);
}

export function leavingScreen(root: HTMLElement | null): HTMLElement | null {
  if (root === null) return null;
  return root.querySelector<HTMLElement>(`[${SV_ATTR.page}]`);
}

export function startExitUi(
  root: HTMLElement | null,
  activeExit: { value: ActiveExit | null; set(exit: ActiveExit): void },
  context: ExitContext,
  handle: TransitionHandle,
): void {
  const leaving = leavingScreen(root);
  const doc = root?.ownerDocument;
  if (leaving) {
    const active = doc?.activeElement;
    if (active instanceof HTMLElement && leaving.contains(active)) active.blur();
    leaving.setAttribute('inert', '');
    leaving.setAttribute('aria-hidden', 'true');
  }
  const exit: ActiveExit = {
    context,
    leaving,
    handle,
    cleanup: () => {},
  };
  const onClickExit = (event: Event): void => {
    if (activeExit.value !== exit || root === null) return;
    const eventTarget = event.target;
    if (eventTarget instanceof Element && root.contains(eventTarget)) {
      if (eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
      const actionEl = eventTarget.closest(`[${SV_ATTR.action}]`);
      const action = actionEl?.getAttribute(SV_ATTR.action) ?? null;
      if (action === 'back') return;
      if (action === 'next' || action === 'submit' || action === 'retry') event.preventDefault();
    }
    activeExit.value?.handle.skip();
  };
  const onKeyExit = (event: Event): void => {
    if (activeExit.value !== exit) return;
    const keyboard = event as unknown as { key: string };
    if (keyboard.key === 'Enter' || keyboard.key === ' ') {
      const eventTarget = event.target;
      if (eventTarget instanceof Element && root !== null && root.contains(eventTarget)) {
        if (eventTarget.closest(`[${SV_ATTR.action}]`) !== null) return;
        if (keyboard.key === ' ' && eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
      }
    }
    activeExit.value?.handle.skip();
  };
  exit.cleanup = () => {
    doc?.removeEventListener('click', onClickExit, true);
    doc?.removeEventListener('keydown', onKeyExit, true);
    if (leaving) {
      leaving.removeAttribute('inert');
      leaving.removeAttribute('aria-hidden');
    }
  };
  activeExit.set(exit);
  doc?.addEventListener('click', onClickExit, true);
  doc?.addEventListener('keydown', onKeyExit, true);
}

export function collectBadInputs(
  root: HTMLElement | null,
  questionById: ReadonlyMap<string, Question>,
): Record<string, Issue[]> {
  const blocked: Record<string, Issue[]> = {};
  if (root === null) return blocked;
  for (const host of root.querySelectorAll(`[${SV_ATTR.type}]`)) {
    const questionId = host.getAttribute(SV_ATTR.id);
    if (questionId === null || !['number', 'date'].includes(host.getAttribute(SV_ATTR.type) ?? '')) continue;
    const input = host.querySelector<HTMLInputElement>('input[type="number"], input[type="date"]');
    if (!input || !input.validity.badInput) continue;
    const question = questionById.get(questionId);
    if (!question) continue;
    const code = question.type === 'date' ? 'submission/invalid-date' : 'submission/wrong-shape';
    blocked[questionId] = [
      {
        code,
        severity: 'error',
        path: `/answers/${questionId}`,
        message: code.slice(code.indexOf('/') + 1),
      },
    ];
  }
  return blocked;
}

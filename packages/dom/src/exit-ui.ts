import { SV_ATTR, SV_CLASS } from './contract.js';
import type { ExitContext, TransitionHandle } from '@surveysmith/core/adapter';

type ActiveExit = {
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

export type ExitUi = {
  active: ActiveExit | null;
  fade: ((event: Event) => void) | null;
};

export function clearFade(ui: ExitUi, root: HTMLElement): void {
  if (ui.fade === null) return;
  root.removeEventListener('animationend', ui.fade);
  ui.fade = null;
}

export function runFade(ui: ExitUi, root: HTMLElement, options: { unstyled?: boolean }): void {
  if (options.unstyled === true) return;
  clearFade(ui, root);
  root.classList.remove(SV_CLASS.fade);
  void root.offsetWidth;
  root.classList.add(SV_CLASS.fade);
  const clear = (event: Event): void => {
    if (event.target !== root) return;
    root.classList.remove(SV_CLASS.fade);
    clearFade(ui, root);
  };
  ui.fade = clear;
  root.addEventListener('animationend', clear);
}

export function leavingScreen(root: HTMLElement): HTMLElement | null {
  return root.querySelector<HTMLElement>(`[${SV_ATTR.page}]`);
}

export function cleanupActiveExit(ui: ExitUi): void {
  const exit = ui.active;
  if (!exit) return;
  ui.active = null;
  exit.cleanup();
}

export function skipActiveExit(ui: ExitUi): void {
  ui.active?.handle.skip();
}

export function startExitUi(
  ui: ExitUi,
  root: HTMLElement,
  doc: Document,
  context: ExitContext,
  handle: TransitionHandle,
): void {
  const leaving = leavingScreen(root);
  if (leaving) {
    const active = doc.activeElement;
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
  const onClickExit = (event: MouseEvent): void => {
    if (ui.active !== exit) return;
    const eventTarget = event.target;
    if (eventTarget instanceof Element && root.contains(eventTarget)) {
      if (eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
      const actionEl = eventTarget.closest(`[${SV_ATTR.action}]`);
      const action = actionEl?.getAttribute(SV_ATTR.action) ?? null;
      if (action === 'back') return;
      if (action === 'next' || action === 'submit' || action === 'retry') event.preventDefault();
    }
    skipActiveExit(ui);
  };
  const onKeyExit = (event: KeyboardEvent): void => {
    if (ui.active !== exit) return;
    if (event.key === 'Enter' || event.key === ' ') {
      const eventTarget = event.target;
      if (eventTarget instanceof Element && root.contains(eventTarget)) {
        if (eventTarget.closest(`[${SV_ATTR.action}]`) !== null) return;
        if (event.key === ' ' && eventTarget.closest(`.${SV_CLASS.motionToggle}`) !== null) return;
      }
    }
    skipActiveExit(ui);
  };
  exit.cleanup = () => {
    doc.removeEventListener('click', onClickExit, true);
    doc.removeEventListener('keydown', onKeyExit, true);
    if (leaving?.parentNode) leaving.remove();
  };
  ui.active = exit;
  doc.addEventListener('click', onClickExit, true);
  doc.addEventListener('keydown', onKeyExit, true);
}

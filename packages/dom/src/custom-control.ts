import type { State } from '@surveysmith/core';
import { SV_ATTR } from '@surveysmith/core/adapter';
import { answerAt } from './render.js';
import type { Renderer, RendererContext, TreeInput } from './render/types.js';

export type Controls = WeakMap<Element, ReturnType<Renderer>>;

export function createCustomControl(
  controls: Controls,
  renderers: Record<string, Renderer>,
  doc: Document,
  applyAnswer: (id: string, value: unknown) => void,
  isMounted: () => boolean,
  getState: () => State,
): NonNullable<TreeInput['customControl']> {
  let binding = false;
  return (question, chrome, id) => {
    const ctx: RendererContext = {
      question,
      value: answerAt(getState().answers, question.id),
      errors: chrome.errors,
      prefilled: chrome.prefilled,
      setAnswer(value) {
        if (binding) throw new TypeError('Cannot call setAnswer during renderer creation or update');
        applyAnswer(question.id, value);
      },
    };
    return {
      tag: 'div',
      key: 'control',
      bind(host) {
        binding = true;
        try {
          let control = controls.get(host);
          if (control) control.update(ctx);
          else {
            control = renderers[question.type]!(ctx);
            if (
              !control ||
              typeof control !== 'object' ||
              !(control.el instanceof HTMLElement) ||
              typeof control.update !== 'function' ||
              typeof control.focus !== 'function'
            ) {
              throw new TypeError('Expected { el: HTMLElement, update(), focus() }');
            }
            host.replaceChildren(control.el);
            controls.set(host, control);
          }
          const el = control.el;
          el.id = id;
          if (ctx.prefilled) el.setAttribute(SV_ATTR.prefilled, 'true');
          else el.removeAttribute(SV_ATTR.prefilled);
          el.ariaRequired = chrome.required ? 'true' : null;
          el.ariaInvalid = chrome.errors.length ? 'true' : null;
          if (chrome.describedBy) el.setAttribute('aria-describedby', chrome.describedBy);
          else el.removeAttribute('aria-describedby');
        } catch (cause) {
          const message = `Renderer "${question.type}" failed for question "${question.id}"`;
          if (!isMounted()) throw new TypeError(`${message}: ${String(cause)}`, { cause });
          controls.delete(host);
          const alert = doc.createElement('span');
          alert.id = id;
          alert.tabIndex = -1;
          alert.setAttribute('role', 'alert');
          alert.textContent = message;
          host.replaceChildren(alert);
        } finally {
          binding = false;
        }
      },
    };
  };
}

export function focusCustomControl(controls: Controls, targetElement: HTMLElement): void {
  const custom = targetElement.parentElement && controls.get(targetElement.parentElement);
  if (custom) {
    try {
      custom.focus();
    } catch {
      targetElement.focus({ preventScroll: true });
    }
  } else targetElement.focus({ preventScroll: true });
}

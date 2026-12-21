import { createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Survey as CoreSurvey, SurveyDefinition, Submission } from '../packages/core/dist/index.js';
import { Survey, readHiddenFields } from '../packages/react/dist/index.js';
import type { ExitContext } from '../packages/react/dist/index.js';

const globals = globalThis as unknown as Record<string, unknown>;

function writeSubmission(output: HTMLElement, submission: Submission): void {
  output.hidden = false;
  output.textContent = JSON.stringify(submission, null, 2);
  output.dataset.ready = 'true';
}

function setMotion(enabled: boolean): void {
  const toggle = document.querySelector<HTMLInputElement>('input[data-sv-motion-toggle]');
  if (toggle === null) return;
  const desired = !enabled;
  if (toggle.checked === desired) return;
  toggle.click();
}

async function mountHarness(): Promise<void> {
  const container = document.getElementById('survey');
  const output = document.getElementById('submission');
  if (!(container instanceof HTMLElement) || !(output instanceof HTMLElement)) {
    throw new Error('missing harness elements');
  }
  const params = new URLSearchParams(location.search);
  const defPath = params.get('def');
  if (defPath === null) {
    globals.surveysmithE2eMounted = true;
    return;
  }
  try {
    const response = await fetch(`/__definition?path=${encodeURIComponent(defPath)}`);
    if (!response.ok) throw new Error(`definition ${defPath}: ${response.status}`);
    const def = (await response.json()) as SurveyDefinition;
    const hidden = readHiddenFields(def, location.search);
    const failSubmit = Number(params.get('failSubmit') ?? '0');
    const draftParam = params.get('draft');
    const draft =
      draftParam === 'session' ? () => sessionStorage : draftParam === 'local' ? () => localStorage : undefined;
    const answersParam = params.get('answers');
    const options = {
      seed: params.get('seed') ?? undefined,
      answers: answersParam === null ? undefined : (JSON.parse(answersParam) as Record<string, unknown>),
    };
    let surveyCalls = 0;
    let submitAttempts = 0;
    let root: Root | null = null;
    const tree = createElement(
      StrictMode,
      null,
      createElement(Survey, {
        definition: def,
        prefill: location.hash,
        hidden,
        draft,
        options,
        onSurvey(survey: CoreSurvey) {
          surveyCalls += 1;
          globals.survey = survey;
          globals.def = def;
          globals.mounted = {
            survey,
            destroy() {
              root?.unmount();
            },
            setMotion,
          };
          // With a draft, the post-hydration effect remounts once; the first survey is a throwaway.
          if (draft === undefined || surveyCalls >= 2) globals.surveysmithE2eMounted = true;
        },
        onSubmit(submission: Submission): Promise<void> | void {
          submitAttempts += 1;
          globals.surveysmithE2eSubmitCalls = submitAttempts;
          if (submitAttempts <= failSubmit) {
            return Promise.reject(new Error('submit failed'));
          }
          writeSubmission(output, submission);
          return undefined;
        },
      }),
    );
    root = createRoot(container);
    root.render(tree);
  } catch (error) {
    globals.surveysmithE2eMountError = error instanceof Error ? error.message : String(error);
    globals.surveysmithE2eMounted = true;
  }
}

async function mountSample(): Promise<void> {
  const container = document.getElementById('survey');
  const output = document.getElementById('submission');
  if (!(container instanceof HTMLElement) || !(output instanceof HTMLElement)) return;
  const def = (await (await fetch('./survey.json')).json()) as SurveyDefinition;
  const hidden = readHiddenFields(def, location.search);
  const tree = createElement(
    StrictMode,
    null,
    createElement(Survey, {
      definition: def,
      prefill: location.hash,
      hidden,
      onSurvey(survey: CoreSurvey) {
        globals.survey = survey;
      },
      onSubmit(submission: Submission) {
        writeSubmission(output, submission);
      },
    }),
  );
  createRoot(container).render(tree);
}

type ExitEntry = {
  type: string;
  from?: number;
  to?: number;
  direction?: string;
  tag?: string;
  className?: string;
  inert?: boolean;
  inertProperty?: boolean;
  ariaHidden?: string | null;
  containsActive?: boolean;
  questionId?: string | null;
  time?: number;
};

async function mountExit(): Promise<void> {
  const container = document.getElementById('survey');
  const output = document.getElementById('submission');
  if (!(container instanceof HTMLElement) || !(output instanceof HTMLElement)) return;
  const log: ExitEntry[] = [];
  globals.exitLog = log;
  const nativeSetTimeout = globalThis.setTimeout.bind(globalThis);
  const nativeClearTimeout = globalThis.clearTimeout.bind(globalThis);
  const pendingTimeouts = new Set<unknown>();
  globalThis.setTimeout = ((handler: TimerHandler, timeout?: number, ...args: unknown[]) => {
    let id: unknown;
    id = nativeSetTimeout(() => {
      pendingTimeouts.delete(id);
      if (typeof handler === 'function') handler(...args);
    }, timeout);
    pendingTimeouts.add(id);
    return id;
  }) as typeof globalThis.setTimeout;
  globalThis.clearTimeout = ((id?: number) => {
    if (typeof id === 'number') pendingTimeouts.delete(id);
    nativeClearTimeout(id);
  }) as typeof globalThis.clearTimeout;
  globals.exitPendingTimeouts = () => pendingTimeouts.size;
  const params = new URLSearchParams(location.search);
  let activeMode = params.get('mode') ?? 'quick';
  globals.setExitMode = (value: string) => {
    activeMode = value;
  };
  const defPath = params.get('def') ?? 'e2e/fixtures/exit-survey.json';
  const timeoutParam = params.get('timeout');
  const timeoutMs = timeoutParam === null ? undefined : Number(timeoutParam);
  const unstyled = params.get('unstyled') === '1';
  try {
    const response = await fetch(`/__definition?path=${encodeURIComponent(defPath)}`);
    if (!response.ok) throw new Error(`definition ${defPath}: ${response.status}`);
    const def = (await response.json()) as SurveyDefinition;
    let root: Root | null = null;
    const tree = createElement(
      StrictMode,
      null,
      createElement(Survey, {
        definition: def,
        unstyled,
        exitTimeoutMs: timeoutMs,
        onSurvey(survey: CoreSurvey) {
          const mounted = {
            survey,
            destroy() {
              root?.unmount();
            },
            setMotion,
          };
          globals.survey = survey;
          globals.mounted = mounted;
          globals.def = def;
          for (const eventName of ['answer-committed', 'step-changed']) {
            survey.on(eventName as 'answer-committed' | 'step-changed', (payload) => {
              log.push({ type: eventName, ...payload, time: performance.now() });
            });
          }
          globals.surveysmithE2eMounted = true;
        },
        onExit(element: HTMLElement, context: ExitContext): Promise<void> {
          globals.lastExitEl = element;
          log.push({
            type: 'onExit',
            from: context.from,
            to: context.to,
            direction: context.direction,
            tag: element.tagName.toLowerCase(),
            className: element.className,
            inert: element.hasAttribute('inert'),
            inertProperty: element.inert === true,
            ariaHidden: element.getAttribute('aria-hidden'),
            containsActive: element.contains(document.activeElement),
            questionId: element.querySelector('[data-sv-id]')?.getAttribute('data-sv-id') ?? null,
            time: performance.now(),
          });
          if (activeMode === 'sync-destroy') {
            (globals.mounted as { destroy(): void } | undefined)?.destroy();
            return new Promise<void>(() => {});
          }
          if (activeMode === 'sync-back') {
            (globals.survey as { back(): void } | undefined)?.back();
            return new Promise<void>(() => {});
          }
          if (activeMode === 'never') return new Promise<void>(() => {});
          if (activeMode === 'reject') return Promise.reject(new Error('exit failed'));
          if (activeMode === 'full') {
            const delay = Math.max(0, (timeoutMs ?? 1500) - 20);
            return new Promise<void>((resolve) => {
              setTimeout(() => {
                log.push({ type: 'onExitResolved', time: performance.now() });
                resolve();
              }, delay);
            });
          }
          return Promise.resolve();
        },
        onSubmit(submission: Submission) {
          writeSubmission(output, submission);
        },
      }),
    );
    root = createRoot(container);
    root.render(tree);
  } catch (error) {
    globals.surveysmithE2eMountError = error instanceof Error ? error.message : String(error);
    globals.surveysmithE2eMounted = true;
  }
}

if (location.pathname.startsWith('/packages/dom/demo')) {
  await mountSample();
} else if (location.pathname === '/e2e/exit.html') {
  await mountExit();
} else {
  await mountHarness();
}

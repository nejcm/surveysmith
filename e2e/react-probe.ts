import { createElement, StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Survey, useSurvey, type RendererContext } from '../packages/react/dist/index.js';
import type { Question, SurveyDefinition, SurveyOptions, Submission } from '../packages/core/dist/index.js';

type ProbeProps = {
  container: HTMLElement;
  output: HTMLElement;
  params: URLSearchParams;
};

const defOne: SurveyDefinition = {
  schemaVersion: 1,
  id: 'def-one',
  title: 'Survey One',
  sections: [
    {
      id: 'main',
      questions: [{ id: 'q1', type: 'text', title: 'First question' }],
    },
  ],
};

const defTwo: SurveyDefinition = {
  schemaVersion: 1,
  id: 'def-two',
  title: 'Survey Two',
  sections: [
    {
      id: 'main',
      questions: [{ id: 'q2', type: 'text', title: 'Second question' }],
    },
  ],
};

const otherDef: SurveyDefinition = {
  schemaVersion: 1,
  id: 'other-probe',
  title: 'Other probe',
  sections: [
    {
      id: 'main',
      questions: [
        {
          id: 'q1',
          type: 'single',
          title: 'Q1',
          other: true,
          options: [{ value: 'a', label: 'A' }],
        },
        {
          id: 'q2',
          type: 'single',
          title: 'Q2',
          other: true,
          options: [{ value: 'a', label: 'A' }],
        },
        {
          id: 'q3',
          type: 'single',
          title: 'Q3',
          other: true,
          options: [{ value: 'a', label: 'A' }],
        },
      ],
    },
  ],
};

const exitDef: SurveyDefinition = {
  schemaVersion: 1,
  id: 'exit-probe',
  title: 'Exit probe',
  pagination: 'section',
  sections: [
    {
      id: 'one',
      title: 'Exit One',
      questions: [
        {
          id: 'q1',
          type: 'single',
          title: 'Pick',
          required: true,
          options: [{ value: 'a', label: 'A' }],
        },
      ],
    },
    {
      id: 'two',
      title: 'Exit Two',
      questions: [{ id: 'q2', type: 'text', title: 'Second page' }],
    },
    {
      id: 'three',
      title: 'Exit Three',
      questions: [{ id: 'q3', type: 'text', title: 'Third page' }],
    },
  ],
};

const submitDef: SurveyDefinition = {
  schemaVersion: 1,
  id: 'submit-probe',
  title: 'Submit probe',
  sections: [
    {
      id: 'main',
      questions: [{ id: 'q1', type: 'text', title: 'Note' }],
    },
  ],
};

const inlineDef: SurveyDefinition = {
  schemaVersion: 1,
  id: 'inline-probe',
  title: 'Inline probe',
  sections: [
    {
      id: 'main',
      questions: [
        { id: 'q1', type: 'text', title: 'Answer' },
        { id: 'topic', type: 'tag', title: 'Topic' } as unknown as Question,
      ],
    },
  ],
};

function writeSubmission(output: HTMLElement, submission: Submission): void {
  output.hidden = false;
  output.textContent = JSON.stringify(submission, null, 2);
  output.dataset.ready = 'true';
}

function UseSwapProbe() {
  const [definition, setDefinition] = useState<SurveyDefinition>(defOne);
  const { survey, state } = useSurvey(definition, { seed: 'probe' });
  const questionId = state.page.questions[0] ?? '';
  const answer = questionId === '' ? '' : String(state.answers[questionId] ?? '');
  return createElement(
    'div',
    null,
    createElement('button', { id: 'swap', type: 'button', onClick: () => setDefinition(defTwo) }, 'swap'),
    createElement(
      'button',
      { id: 'clone', type: 'button', onClick: () => setDefinition(structuredClone(definition)) },
      'clone',
    ),
    createElement('input', {
      id: 'use-input',
      value: answer,
      onChange: (event: { currentTarget: HTMLInputElement }) => {
        if (questionId !== '') survey.setAnswer(questionId, event.currentTarget.value);
      },
    }),
    createElement(
      'pre',
      { id: 'probe-state' },
      JSON.stringify({ defId: definition.id, questions: state.page.questions, answers: state.answers }),
    ),
  );
}

function SurveySwapProbe() {
  const [definition, setDefinition] = useState<SurveyDefinition>(defOne);
  return createElement(
    'div',
    null,
    createElement('button', { id: 'swap', type: 'button', onClick: () => setDefinition(defTwo) }, 'swap'),
    createElement(
      'button',
      { id: 'clone', type: 'button', onClick: () => setDefinition(structuredClone(definition)) },
      'clone',
    ),
    createElement(Survey, { definition, options: { seed: 'probe' } }),
  );
}

function OtherProbe() {
  const options: SurveyOptions = {
    seed: 'probe',
    answers: {
      q1: 'other',
      'q1.other': '  padded  ',
      q2: 'other',
      'q2.other': '',
      q3: 'other',
      'q3.other': '   ',
    },
  };
  return createElement(Survey, { definition: otherDef, options });
}

function ExitProbe({
  mode,
  timeoutMs,
  blockFrom,
  output,
}: {
  mode: string;
  timeoutMs?: number;
  blockFrom?: number;
  output: HTMLElement;
}) {
  const [show, setShow] = useState(true);
  const [log] = useState<unknown[]>([]);
  const globals = globalThis as unknown as Record<string, unknown>;
  const onExit =
    mode === 'none'
      ? undefined
      : (el: HTMLElement, context: { from: number; to: number; direction: string }) => {
          globals.probeExitLog = log;
          log.push({
            type: 'onExit',
            from: context.from,
            to: context.to,
            direction: context.direction,
            tag: el.tagName.toLowerCase(),
            className: el.className,
          });
          if (blockFrom !== undefined && context.from !== blockFrom) return Promise.resolve();
          if (mode === 'mutate' || mode === 'mutate-never') {
            el.style.opacity = '0';
            el.style.transform = 'translateX(-100px)';
            el.classList.add('custom-exiting');
            if (mode === 'mutate') return Promise.resolve();
          }
          if (mode === 'never' || mode === 'mutate-never') return new Promise<void>(() => {});
          if (mode === 'reject') return Promise.reject(new Error('exit failed'));
          return Promise.resolve();
        };
  return createElement(
    'div',
    null,
    createElement('button', { id: 'unmount', type: 'button', onClick: () => setShow(false) }, 'unmount'),
    show
      ? createElement(Survey, {
          definition: exitDef,
          options: { seed: 'probe' },
          onExit,
          exitTimeoutMs: timeoutMs,
          onSubmit(submission: Submission) {
            log.push({ type: 'submit', outcome: submission.meta.outcome });
            writeSubmission(output, submission);
          },
        })
      : null,
  );
}

function SubmitProbe({ output }: { output: HTMLElement }) {
  const globals = globalThis as unknown as Record<string, unknown>;
  const onSubmit = (submission: Submission) => {
    const attempt = Number(globals.probeSubmitCalls ?? 0) + 1;
    globals.probeSubmitCalls = attempt;
    return new Promise<void>((resolve, reject) => {
      setTimeout(() => {
        if (attempt === 1) reject(new Error('submit failed'));
        else {
          writeSubmission(output, submission);
          resolve();
        }
      }, 20);
    });
  };
  return createElement(Survey, {
    definition: submitDef,
    options: { seed: 'probe' },
    onSubmit,
  });
}

function SyncSubmitProbe({ withHash }: { withHash: boolean }) {
  const globals = globalThis as unknown as Record<string, unknown>;
  const onSubmit = () => {
    globals.probeSubmitCalls = Number(globals.probeSubmitCalls ?? 0) + 1;
    throw new Error('submit failed');
  };
  return createElement(Survey, {
    definition: submitDef,
    options: { seed: 'probe' },
    definitionHash: withHash ? `sha256:${'0'.repeat(64)}` : undefined,
    onSubmit,
  });
}

function Tag({ controlProps, value, setAnswer }: RendererContext) {
  return createElement('input', {
    ...controlProps,
    value: String(value ?? ''),
    onChange: (event) => setAnswer(event.currentTarget.value),
  });
}

function InlineProbe({ output }: { output: HTMLElement }) {
  const [definition, setDefinition] = useState<SurveyDefinition>(inlineDef);
  const [tick, setTick] = useState(0);
  return createElement(
    'div',
    null,
    createElement(
      'button',
      { id: 'rerender', type: 'button', onClick: () => setTick((value) => value + 1) },
      'rerender',
    ),
    createElement(
      'button',
      { id: 'swap-inline', type: 'button', onClick: () => setDefinition({ ...inlineDef, title: 'Changed survey' }) },
      'Change survey',
    ),
    createElement('span', { id: 'tick' }, String(tick)),
    createElement(Survey, {
      definition,
      options: { seed: 'inline-probe' },
      types: [{ type: 'tag', validate: () => null }],
      renderers: { tag: Tag },
      onSubmit(submission: Submission) {
        writeSubmission(output, submission);
      },
    }),
  );
}

export function mountProbe({ container, output, params }: ProbeProps): boolean {
  const mode = params.get('probe');
  if (mode === null) return false;
  const timeoutParam = params.get('timeout');
  const timeoutMs = timeoutParam === null ? undefined : Number(timeoutParam);
  let element;
  if (mode === 'use-swap') element = createElement(UseSwapProbe);
  else if (mode === 'survey-swap') element = createElement(SurveySwapProbe);
  else if (mode === 'other') element = createElement(OtherProbe);
  else if (mode === 'exit') {
    const blockParam = params.get('blockFrom');
    element = createElement(ExitProbe, {
      mode: params.get('mode') ?? 'mutate',
      timeoutMs,
      blockFrom: blockParam === null ? undefined : Number(blockParam),
      output,
    });
  } else if (mode === 'submit-error') element = createElement(SubmitProbe, { output });
  else if (mode === 'submit-sync') {
    element = createElement(SyncSubmitProbe, { withHash: params.get('hash') === '1' });
  } else if (mode === 'inline') element = createElement(InlineProbe, { output });
  else return false;
  createRoot(container).render(createElement(StrictMode, null, element));
  return true;
}

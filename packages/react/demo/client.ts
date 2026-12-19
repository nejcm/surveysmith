import { createElement, StrictMode } from 'react';
import { createRoot, hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server.browser';
import { Survey } from '../dist/index.js';
import { mountProbe } from '../../../e2e/react-probe.js';

const params = new URLSearchParams(location.search);
const defPath = params.get('def');
const container = document.getElementById('survey');
const output = document.getElementById('submission');
if (!mountProbe({ container, output, params })) {
  const def =
    defPath === null
      ? await (await fetch('./survey.json')).json()
      : await (await fetch(`/__definition?path=${encodeURIComponent(defPath)}`)).json();
  const custom = params.get('case') === 'custom';
  if (custom) {
    def.sections = [{ id: 'main', questions: [{ id: 'tag', type: 'tag', title: 'Tag', required: true }] }];
  }
  let submitCount = 0;
  const tree = createElement(
    StrictMode,
    null,
    createElement(Survey, {
      definition: def,
      types: custom ? [{ type: 'tag', validate: (value) => (value === '#ok' ? null : ['Use #ok']) }] : undefined,
      renderers: custom
        ? {
            tag: ({ value, setAnswer, controlProps }) =>
              createElement('input', {
                ...controlProps,
                value: String(value ?? ''),
                onChange: (event) => setAnswer(event.currentTarget.value),
              }),
          }
        : undefined,
      prefill: custom ? '#prefill=' + encodeURIComponent(JSON.stringify({ tag: '#ok' })) : undefined,
      options: { seed: 'react-demo' },
      onSubmit(submission) {
        submitCount += 1;
        globalThis.surveysmithReactSubmitCount = submitCount;
        output.hidden = false;
        output.textContent = JSON.stringify(submission, null, 2);
        output.dataset.ready = 'true';
      },
    }),
  );
  if (params.get('ssr') === '1') {
    container.innerHTML = renderToString(tree);
    hydrateRoot(container, tree);
  } else {
    createRoot(container).render(tree);
  }
}
globalThis.surveysmithReactMounted = true;

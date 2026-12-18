import type { Submission, SurveyDefinition } from '@surveysmith/core';
import { mount } from '@surveysmith/dom';

type Bootstrap = {
  definition: SurveyDefinition;
  definitionHash: string;
  startToken: string;
};

const bootstrapElement = document.getElementById('survey-bootstrap');
const target = document.getElementById('survey');
if (bootstrapElement === null || target === null) throw new Error('missing survey bootstrap');
const bootstrap = JSON.parse(bootstrapElement.textContent ?? '') as Bootstrap;
const honeypotInput = document.getElementById('honeypot');

mount(target, bootstrap.definition, {
  definitionHash: bootstrap.definitionHash,
  async onSubmit(submission: Submission) {
    const turnstile = document.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]');
    const body = {
      ...submission,
      meta: {
        ...submission.meta,
        startToken: bootstrap.startToken,
        client: {
          ...submission.meta.client,
          honeypot: honeypotInput instanceof HTMLInputElement ? honeypotInput.value : '',
          'cf-turnstile-response': turnstile?.value ?? '',
        },
      },
    };
    const response = await fetch('/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.ok) return;
    const payload = (await response.json().catch(() => undefined)) as { issues?: Array<{ code?: string }> } | undefined;
    const code = payload?.issues?.[0]?.code;
    if (response.status === 409) {
      window.location.reload();
      throw new Error('Survey changed; reload');
    }
    if (response.status === 429) throw new Error('Rate limited; retry later');
    if (response.status === 400) {
      if (code === 'submission/min-time' || code === 'submission/turnstile-failed') window.location.reload();
      throw new Error(code ?? 'Submission rejected');
    }
    throw new Error('Submission failed');
  },
});

import type { Submission, SurveyDefinition } from '@nejcm/surveysmith-core';
import { mount } from '@nejcm/surveysmith-dom';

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
let startToken = bootstrap.startToken;

const themeToggle = document.getElementById('theme-toggle');
if (themeToggle) {
  const root = document.documentElement;
  const systemDark = matchMedia('(prefers-color-scheme: dark)');
  const nextTheme = () => {
    const dark = root.dataset.theme ? root.dataset.theme === 'dark' : systemDark.matches;
    return dark ? 'light' : 'dark';
  };
  const updateLabel = () => {
    themeToggle.textContent = `Switch to ${nextTheme()} theme`;
  };
  updateLabel();
  themeToggle.hidden = false;
  systemDark.addEventListener('change', updateLabel);
  themeToggle.addEventListener('click', () => {
    const theme = nextTheme();
    root.dataset.theme = theme;
    updateLabel();
    try {
      localStorage.setItem('surveysmith-theme', theme);
    } catch {
      return;
    }
  });
}

function startTokenIssuedAt(token: string): number | undefined {
  const match = /^v1\.(0|[1-9]\d{0,15})\./.exec(token);
  return match === null ? undefined : Number(match[1]);
}

async function refreshExpiredStartToken(): Promise<void> {
  const issuedAt = startTokenIssuedAt(startToken);
  if (issuedAt !== undefined) {
    const age = Date.now() - issuedAt;
    if (age >= 0 && age < 24 * 60 * 60 * 1000) return;
  }
  try {
    const response = await fetch('/start-token', { cache: 'no-store' });
    if (!response.ok) return;
    const payload = (await response.json()) as { startToken?: unknown };
    if (typeof payload.startToken === 'string' && payload.startToken !== '') startToken = payload.startToken;
  } catch {
    return;
  }
}

function resetTurnstile(): void {
  const api = (window as unknown as { turnstile?: { reset?: () => void } }).turnstile;
  api?.reset?.();
}

mount(target, bootstrap.definition, {
  definitionHash: bootstrap.definitionHash,
  async onSubmit(submission: Submission) {
    const turnstile = document.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]');
    const body = {
      ...submission,
      meta: {
        ...submission.meta,
        startToken,
        client: {
          ...submission.meta.client,
          honeypot: honeypotInput instanceof HTMLInputElement ? honeypotInput.value : '',
          'cf-turnstile-response': turnstile?.value ?? '',
        },
      },
    };
    let response: Response;
    try {
      response = await fetch('/submit', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    } catch (error) {
      resetTurnstile();
      throw error;
    }
    if (response.ok) return;
    const payload = (await response.json().catch(() => undefined)) as { issues?: Array<{ code?: string }> } | undefined;
    const code = payload?.issues?.[0]?.code;
    if (response.status === 400 && code === 'submission/min-time') await refreshExpiredStartToken();
    if (response.status === 400 && code === 'submission/turnstile-failed') resetTurnstile();
    if (response.status === 429 || response.status >= 500) resetTurnstile();
    if (response.status === 409) throw new Error('Survey changed; reload');
    if (response.status === 429) throw new Error('Rate limited; retry later');
    if (response.status === 400) throw new Error(code ?? 'Submission rejected');
    throw new Error('Submission failed');
  },
});

import { hashDefinition } from '@surveysmith/core';
import type { Submission, SurveyDefinition } from '@surveysmith/core';
import { createSubmitHandler, honeypot, issueStartToken, minTime, rateLimit, turnstile } from '@surveysmith/server';
import type { SubmitHandler } from '@surveysmith/server';
import definitionJson from '../survey.json';
import type { D1Database, Env } from './env';

const definition = definitionJson as SurveyDefinition;
const handlers = new WeakMap<Env, SubmitHandler>();
let definitionHashPromise: Promise<string> | undefined;

function definitionHash(): Promise<string> {
  if (definitionHashPromise === undefined) {
    const pending = hashDefinition(definition);
    pending.catch(() => {
      if (definitionHashPromise === pending) definitionHashPromise = undefined;
    });
    definitionHashPromise = pending;
  }
  return definitionHashPromise;
}

function tokenIssuedAt(token: string | undefined): number {
  if (token === undefined) throw new Error('missing start token');
  const match = /^v1\.(0|[1-9]\d{0,15})\./.exec(token);
  if (match === null) throw new Error('invalid start token');
  return Number(match[1]);
}

function storedMeta(submission: Submission): Record<string, unknown> {
  const prefilled = { ...submission.meta.prefilled };
  delete prefilled.email;
  const client = { ...submission.meta.client };
  delete client.honeypot;
  delete client['cf-turnstile-response'];
  return { outcome: submission.meta.outcome, prefilled, client };
}

async function storeSubmission(db: D1Database, submission: Submission, now: number): Promise<void> {
  const emailAnswer = submission.answers.email;
  const email = typeof emailAnswer === 'string' ? emailAnswer.trim() : '';
  const answers = { ...submission.answers };
  delete answers.email;
  const durationSeconds = Math.max(0, Math.floor((now - tokenIssuedAt(submission.meta.startToken)) / 1000));
  const statements = [
    db
      .prepare(
        'INSERT INTO responses (id, survey_id, definition_hash, outcome, duration_seconds, answers, hidden, meta) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        crypto.randomUUID(),
        submission.surveyId,
        submission.definitionHash,
        submission.meta.outcome,
        durationSeconds,
        JSON.stringify(answers),
        JSON.stringify(submission.hidden),
        JSON.stringify(storedMeta(submission)),
      ),
  ];
  if (email !== '') {
    // contacts is WITHOUT ROWID and keyed only by email: no rowid, response id or timestamp to correlate.
    statements.push(db.prepare('INSERT OR IGNORE INTO contacts (email) VALUES (?)').bind(email));
  }
  await db.batch(statements);
}

function submitHandler(env: Env): SubmitHandler {
  const existing = handlers.get(env);
  if (existing) return existing;
  const handler = createSubmitHandler(definition, {
    guards: [
      honeypot(),
      minTime({ secret: env.START_TOKEN_SECRET }),
      turnstile({ secret: env.TURNSTILE_SECRET_KEY }),
      rateLimit({ limiter: env.SUBMIT_RATE_LIMITER }),
    ],
    async onSubmit(submission, { now }) {
      await storeSubmission(env.DB, submission, now);
    },
  });
  handlers.set(env, handler);
  return handler;
}

function inlineJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c');
}

function escapeHtml(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

function pageTitle(): string {
  return typeof definition.title === 'string' ? definition.title : 'Survey';
}

function renderPage(definitionHashValue: string, startToken: string, env: Env): string {
  const bootstrap = inlineJson({ definition, definitionHash: definitionHashValue, startToken });
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(pageTitle())}</title>
<link rel="stylesheet" href="/assets/styles.css">
<style>
  body { margin: 0; background: #f8fafc; }
  main { max-width: 44rem; margin: 0 auto; padding: 1.5rem 1rem 3rem; }
  .turnstile-wrap { margin-top: 1rem; }
</style>
</head>
<body>
<main>
<div id="survey"></div>
<div hidden aria-hidden="true">
  <label for="honeypot">Leave this field empty</label>
  <input id="honeypot" name="honeypot" type="text" tabindex="-1" autocomplete="off">
</div>
<div class="turnstile-wrap">
  <script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
  <div class="cf-turnstile" data-sitekey="${escapeHtml(env.TURNSTILE_SITE_KEY)}"></div>
</div>
</main>
<script type="application/json" id="survey-bootstrap">${bootstrap}</script>
<script type="module" src="/assets/app.js"></script>
</body>
</html>`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith('/assets/')) return await env.ASSETS.fetch(request);
      if (url.pathname === '/submit') return await submitHandler(env)(request);
      if (request.method === 'GET' && url.pathname === '/') {
        const [definitionHashValue, startToken] = await Promise.all([
          definitionHash(),
          issueStartToken(env.START_TOKEN_SECRET),
        ]);
        return new Response(renderPage(definitionHashValue, startToken, env), {
          headers: {
            'content-type': 'text/html; charset=utf-8',
            'cache-control': 'no-store',
          },
        });
      }
      return new Response('Not found', {
        status: 404,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    } catch {
      return new Response('Server error', {
        status: 500,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      });
    }
  },
};

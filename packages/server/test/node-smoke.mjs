import assert from 'node:assert/strict';
import { hashDefinition } from '@nejcm/surveysmith-core';
import { createSubmitHandler, honeypot, issueStartToken, minTime } from '../dist/index.js';

const definition = {
  schemaVersion: 1,
  id: 'node-smoke',
  title: 'Node smoke',
  sections: [
    {
      id: 'main',
      questions: [
        {
          id: 'choice',
          type: 'single',
          title: 'Choice',
          required: true,
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
        },
      ],
    },
    {
      id: 'extra',
      visibleIf: { q: 'choice', eq: 'b' },
      questions: [
        {
          id: 'hidden_q',
          type: 'single',
          title: 'Hidden',
          required: true,
          options: [{ value: 'y', label: 'Y' }],
        },
      ],
    },
  ],
};

const definitionHash = await hashDefinition(definition);
const secret = 'node-smoke-secret';
const now = 1_800_000_000_000;
let stored = null;

const handler = createSubmitHandler(definition, {
  guards: [honeypot(), minTime({ secret, seconds: 3, now: () => now })],
  onSubmit(submission) {
    stored = submission;
  },
});

const startToken = await issueStartToken(secret, now - 5000);
const validBody = {
  schemaVersion: 1,
  surveyId: 'node-smoke',
  definitionHash,
  answers: { choice: 'a' },
  hidden: {},
  meta: {
    outcome: 'complete',
    prefilled: {},
    startToken,
    client: { honeypot: '' },
  },
};

const submit = (body) =>
  handler(
    new Request('http://localhost/submit', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

const validResponse = await submit(validBody);
assert.equal(validResponse.status, 200);
assert.deepEqual(await validResponse.json(), { ok: true });
assert.ok(stored !== null);
assert.deepEqual(stored.answers, { choice: 'a' });

const tamperedBody = { ...validBody, answers: { choice: 'a', hidden_q: 'y' } };
const tamperedResponse = await submit(tamperedBody);
assert.equal(tamperedResponse.status, 400);
const tamperedPayload = await tamperedResponse.json();
assert.equal(tamperedPayload.ok, false);
assert.ok(
  tamperedPayload.issues.some((item) => item.code === 'submission/hidden-answer' && item.path === '/answers/hidden_q'),
);
assert.equal(stored.answers.hidden_q, undefined);

console.log('node smoke ok: valid=200 tampered=400');

import { expect, test } from 'bun:test';
import { createSurvey, type Question } from '@nejcm/surveysmith-core';
import { SV_ATTR } from '../src/index';
import { collectBadInputs, createInputSync } from '../src/events';

test('maps native bad input only for date and number questions', () => {
  const questions = new Map<string, Question>([
    ['day', { id: 'day', type: 'date', title: 'Day' }],
    ['age', { id: 'age', type: 'number', title: 'Age' }],
    ['name', { id: 'name', type: 'text', title: 'Name' }],
    ['valid', { id: 'valid', type: 'number', title: 'Valid' }],
  ]);
  const root = {
    querySelectorAll: () =>
      Array.from(questions.keys(), (id) => ({
        getAttribute: (name: string) => (name === SV_ATTR.id ? id : null),
        querySelector: () => ({ validity: { badInput: id !== 'valid' } }),
      })),
  } as unknown as HTMLElement;
  expect(collectBadInputs(root, questions)).toEqual({
    day: [{ code: 'submission/invalid-date', severity: 'error', path: '/answers/day', message: 'invalid-date' }],
    age: [{ code: 'submission/wrong-shape', severity: 'error', path: '/answers/age', message: 'wrong-shape' }],
  });
});

test('re-reads the current answer and clears errors without committing duplicate input', () => {
  const survey = createSurvey({
    schemaVersion: 1,
    id: 'form',
    title: 'Form',
    sections: [{ id: 'main', questions: [{ id: 'name', type: 'text', title: 'Name' }] }],
  });
  const calls: string[] = [];
  const sync = createInputSync(
    () => survey.getState(),
    (id, value) => {
      calls.push(id);
      survey.setAnswer(id, value);
    },
    () => calls.push('clear'),
  );
  const input = { value: 'Pat' } as HTMLInputElement;
  sync(input, 'name', 'text');
  sync(input, 'name', 'text');
  expect(calls).toEqual(['name', 'clear']);
});

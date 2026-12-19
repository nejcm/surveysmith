import { expect, test } from 'bun:test';
import { createSurvey } from '../packages/core/src/index';
import type { Question, SurveyDefinition } from '../packages/core/src/types.generated';
import { type Constraints, numberValue, textValue } from './verify-survey';

const edgeQuestions: Question[] = [
  { id: 'email-long', type: 'text', title: 'Email', format: 'email', minLength: 25 },
  { id: 'email-short', type: 'text', title: 'Email', format: 'email', maxLength: 10 },
  { id: 'text-min', type: 'text', title: 'Text', minLength: 3, maxLength: 3 },
  { id: 'longtext-min', type: 'longtext', title: 'Longtext', minLength: 40 },
  { id: 'negative-step', type: 'number', title: 'Number', max: -5, step: 2 },
  { id: 'fraction-step', type: 'number', title: 'Number', max: -0.05, step: 0.1 },
  { id: 'min-step', type: 'number', title: 'Number', min: 3, max: 9, step: 4 },
  { id: 'negative-max', type: 'number', title: 'Number', max: -1 },
  { id: 'positive-min', type: 'number', title: 'Number', min: 7 },
  { id: 'unbounded', type: 'number', title: 'Number', step: 5 },
];

test('walker values satisfy text and number constraints', () => {
  const def: SurveyDefinition = {
    schemaVersion: 1,
    id: 'edges',
    title: 'Edges',
    sections: [{ id: 's', questions: edgeQuestions.map((question) => ({ ...question, required: true }) as Question) }],
  };
  const survey = createSurvey(def);
  for (const question of edgeQuestions) {
    survey.setAnswer(
      question.id,
      question.type === 'number' ? numberValue(question) : textValue(question as Constraints),
    );
  }
  survey.next();
  expect(survey.getState().errors).toEqual({});
  expect(survey.getState().status).toBe('complete');
});

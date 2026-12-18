import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '@surveysmith/core';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { Survey, useSurvey, type UseSurveyResult } from '../src/index';

function singleDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'react-spike',
    title: 'React spike',
    sections: [
      {
        id: 'main',
        questions: [
          {
            id: 'q1',
            type: 'single',
            title: 'Pick one',
            required: true,
            options: [
              { value: 'a', label: 'Alpha' },
              { value: 'b', label: 'Beta' },
            ],
          },
        ],
      },
    ],
  };
}

describe('react useSurvey spike', () => {
  test('useSurvey exposes the core store state during server render', () => {
    let observed: UseSurveyResult | undefined;
    function Probe(): ReturnType<typeof createElement> {
      const result = useSurvey(singleDef(), { answers: { q1: 'a' } });
      observed = result;
      return createElement('p', null, String(result.state.answers.q1));
    }
    const html = renderToString(createElement(Probe));
    expect(html).toContain('>a</p>');
    const result = observed;
    if (result === undefined) throw new Error('probe did not run');
    expect(result.state.page.questions).toEqual(['q1']);
    expect(result.state.answers).toEqual({ q1: 'a' });
    result.survey.setAnswer('q1', 'b');
    expect(result.survey.getState().answers).toEqual({ q1: 'b' });
  });

  test('Survey renders a single question and actions without touching window', () => {
    const html = renderToString(createElement(Survey, { definition: singleDef() }));
    expect(html).toContain('data-sv-id="q1"');
    expect(html).toContain('data-sv-type="single"');
    expect(html).toContain('Pick one');
    expect(html).toContain('Alpha');
    expect(html).toContain('Beta');
    expect(html).toContain('type="radio"');
    expect(html).toContain('Submit');
  });
});

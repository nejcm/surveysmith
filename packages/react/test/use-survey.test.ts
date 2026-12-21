import { describe, expect, test } from 'bun:test';
import { createSurvey, type State, type StepChangedEvent, type SurveyDefinition } from '@nejcm/surveysmith-core';
import { createElement, StrictMode } from 'react';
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

function twoPageDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'react-store',
    title: 'Store',
    pagination: 'question',
    sections: [
      {
        id: 'main',
        questions: [
          { id: 'first', type: 'text', title: 'First', required: true },
          { id: 'second', type: 'text', title: 'Second' },
        ],
      },
    ],
  };
}

describe('useSurvey', () => {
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

  test('snapshot identity is stable between changes and shared by all subscribers', () => {
    let observed: UseSurveyResult | undefined;
    function Probe(): null {
      observed = useSurvey(twoPageDef());
      return null;
    }
    renderToString(createElement(Probe));
    const result = observed;
    if (result === undefined) throw new Error('probe did not run');
    const initial: State = result.state;
    expect(initial).toBe(result.survey.getState());
    expect(initial).toBe(result.survey.getState());
    expect(result.state).toBe(initial);

    const seenA: State[] = [];
    const seenB: State[] = [];
    const offA = result.survey.subscribe((next) => seenA.push(next));
    const offB = result.survey.subscribe((next) => seenB.push(next));
    expect(result.survey.getState()).toBe(initial);

    result.survey.setAnswer('first', 'hello');
    const afterAnswer = result.survey.getState();
    expect(afterAnswer).not.toBe(initial);
    expect(seenA).toEqual([afterAnswer]);
    expect(seenB).toEqual([afterAnswer]);
    expect(seenA[0]).toBe(seenB[0]);
    expect(seenA[0]).toBe(result.survey.getState());
    expect(seenA[0]).toBe(result.survey.getState());

    result.survey.next();
    const afterNext = result.survey.getState();
    expect(afterNext).not.toBe(afterAnswer);
    expect(seenA).toHaveLength(2);
    expect(seenA[1]).toBe(afterNext);
    expect(seenB[1]).toBe(afterNext);

    offA();
    result.survey.setAnswer('second', 'world');
    expect(seenA).toHaveLength(2);
    expect(seenB).toHaveLength(3);
    offB();
  });

  test('store updates keep a consistent snapshot across render and core reads', () => {
    let observed: UseSurveyResult | undefined;
    function Probe(): ReturnType<typeof createElement> {
      const result = useSurvey(twoPageDef());
      observed = result;
      return createElement('p', null, result.state.page.questions.join(','));
    }
    const first = renderToString(createElement(Probe));
    expect(first).toContain('>first</p>');
    const result = observed!;
    result.survey.setAnswer('first', 'typed');
    result.survey.next();
    const snapshot = result.survey.getState();
    expect(snapshot.page.questions).toEqual(['second']);
    expect(snapshot.answers).toEqual({ first: 'typed' });

    let nextObserved: UseSurveyResult | undefined;
    function NewProbe(): null {
      nextObserved = useSurvey(twoPageDef(), { answers: { first: 'typed' } });
      return null;
    }
    renderToString(createElement(NewProbe));
    expect(nextObserved?.state.answers).toEqual({ first: 'typed' });
  });

  test('useSurvey and Survey work under StrictMode during server render', () => {
    function Probe(): ReturnType<typeof createElement> {
      const { state } = useSurvey(singleDef(), { answers: { q1: 'b' } });
      return createElement('p', null, String(state.answers.q1));
    }
    const probeHtml = renderToString(createElement(StrictMode, null, createElement(Probe)));
    expect(probeHtml).toContain('>b</p>');
    const surveyHtml = renderToString(
      createElement(StrictMode, null, createElement(Survey, { definition: singleDef() })),
    );
    expect(surveyHtml.match(/data-sv-id="q1"/g)).toHaveLength(1);
    expect(surveyHtml).toContain('data-sv-type="single"');
    expect(surveyHtml).toContain('Submit');
  });

  test('useSurvey drops disallowed explicit hidden values like core', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'react-hidden',
      title: 'React hidden',
      hidden: [{ id: 'src', values: ['web', 'email'] }, { id: 'campaign' }],
      sections: [
        {
          id: 'main',
          questions: [
            { id: 'always', type: 'text', title: 'Always' },
            {
              id: 'gated',
              type: 'text',
              title: 'Gated',
              visibleIf: { q: 'hidden.src', answered: true },
            },
          ],
        },
      ],
    };
    const explicit = { src: 'bogus', campaign: 'spring' };
    let observed: UseSurveyResult | undefined;
    function Probe(): null {
      observed = useSurvey(def, { hidden: explicit });
      return null;
    }
    renderToString(createElement(Probe));
    const result = observed;
    if (result === undefined) throw new Error('probe did not run');
    const core = createSurvey(def, { hidden: explicit });
    expect(result.state.hidden).toEqual({ campaign: 'spring' });
    expect(result.state.hidden).toEqual(core.getState().hidden);
    expect(result.state.page.questions).toEqual(['always']);
    expect(result.state.page.questions).toEqual(core.getState().page.questions);
    expect(result.survey.toSubmission('sha256:hash').hidden).toEqual({ campaign: 'spring' });
  });

  test('next with blocked input and back navigation manage errors and answers', () => {
    let observed: UseSurveyResult | undefined;
    function Probe(): null {
      observed = useSurvey(twoPageDef());
      return null;
    }
    renderToString(createElement(Probe));
    const result = observed;
    if (result === undefined) throw new Error('probe did not run');

    const snapshots: State[] = [];
    const steps: StepChangedEvent[] = [];
    const offSub = result.survey.subscribe((next) => snapshots.push(next));
    const offStep = result.survey.on('step-changed', (event) => steps.push(event));

    expect(result.state.canGoBack).toBe(false);
    result.survey.back();
    expect(snapshots).toHaveLength(0);
    expect(result.survey.getState().progress.currentPage).toBe(1);

    const blockedFirst = {
      first: [
        { code: 'submission/wrong-shape', severity: 'error' as const, path: '/answers/first', message: 'wrong-shape' },
      ],
    };
    result.survey.next({ blocked: blockedFirst });
    const afterBlocked = result.survey.getState();
    expect(afterBlocked.progress.currentPage).toBe(1);
    expect(afterBlocked.page.questions).toEqual(['first']);
    expect(afterBlocked.errors).toEqual(blockedFirst);
    expect(snapshots).toEqual([afterBlocked]);
    expect(steps).toEqual([]);

    result.survey.setAnswer('first', 'one');
    expect(result.survey.getState().errors).toEqual({});

    result.survey.next();
    expect(result.survey.getState().progress.currentPage).toBe(2);
    expect(result.survey.getState().page.questions).toEqual(['second']);
    expect(result.survey.getState().canGoBack).toBe(true);

    result.survey.setAnswer('second', 'two');
    result.survey.next({
      blocked: {
        second: [
          { code: 'submission/wrong-shape', severity: 'error', path: '/answers/second', message: 'wrong-shape' },
        ],
      },
    });
    expect(Object.keys(result.survey.getState().errors)).toEqual(['second']);

    result.survey.back();
    const afterBack = result.survey.getState();
    expect(afterBack.progress.currentPage).toBe(1);
    expect(afterBack.page.questions).toEqual(['first']);
    expect(afterBack.canGoBack).toBe(false);
    expect(afterBack.errors).toEqual({});
    expect(afterBack.answers).toEqual({ first: 'one', second: 'two' });
    expect(steps).toEqual([
      { from: 0, to: 1, direction: 'next' },
      { from: 1, to: 0, direction: 'back' },
    ]);

    offSub();
    offStep();
  });
});

describe('Survey markup', () => {
  test('renders a single question and actions without touching window', () => {
    const html = renderToString(createElement(Survey, { definition: singleDef() }));
    expect(html).toContain('data-sv-id="q1"');
    expect(html).toContain('data-sv-type="single"');
    expect(html).toContain('Pick one');
    expect(html).toContain('Alpha');
    expect(html).toContain('Beta');
    expect(html).toContain('type="radio"');
    expect(html).toContain('Submit');
    expect(html).not.toContain('sv-react-root-anchor');
  });
});

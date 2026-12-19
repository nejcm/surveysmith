import { describe, expect, test } from 'bun:test';
import type { State, SurveyDefinition } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../src/contract';
import { renderSurvey, type RenderInput } from '../src/render';
import { attr, byId, byKey, byTag, hasAttr, props, textOf } from './tree';

function def(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'dom-8a',
    title: 'DOM 8a',
    pagination: 'section',
    sections: [
      {
        id: 'main',
        questions: [
          {
            id: 'country',
            type: 'dropdown',
            title: 'Country',
            description: 'Pick one',
            required: true,
            options: [
              { value: 'si', label: 'Slovenia' },
              { value: 'de', label: 'Germany' },
            ],
          },
          {
            id: 'age',
            type: 'number',
            title: 'Age',
            required: true,
            min: 0,
            max: 120,
            step: 1,
          },
          { id: 'flag', type: 'boolean', title: 'Subscribe', required: true },
          { id: 'day', type: 'date', title: 'Visit date', required: true },
          {
            id: 'score',
            type: 'slider',
            title: 'Satisfaction',
            required: true,
            min: 0,
            max: 100,
            step: 5,
          },
        ],
      },
    ],
  };
}

function state(answers: State['answers'] = {}, errors: State['errors'] = {}): State {
  return {
    status: 'in-progress',
    page: { sections: ['main'], questions: ['country', 'age', 'flag', 'day', 'score'] },
    answers,
    hidden: {},
    errors,
    progress: { currentPage: 1, totalPages: 1, answered: 0, total: 5 },
    canGoBack: false,
    isLastPage: true,
  };
}

function render(overrides: Partial<RenderInput> = {}): ReturnType<typeof renderSurvey> {
  return renderSurvey({
    def: overrides.def ?? def(),
    state: overrides.state ?? state(),
    ...overrides,
  });
}

function findQuestion(tree: ReturnType<typeof renderSurvey>, id: string) {
  const stack = [tree];
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (attr(node, SV_ATTR.id) === id && hasAttr(node, SV_ATTR.type)) return node;
    for (const child of node.children ?? []) if (typeof child !== 'string') stack.push(child);
  }
  throw new Error(`missing question ${id}`);
}

describe('phase 8a native renderers', () => {
  test('dropdown renders a labeled native select with options and required state', () => {
    const tree = render({ state: state({ country: 'de' }) });
    const question = findQuestion(tree, 'country');
    const label = byKey(question, 'label') ?? question;
    expect(attr(label, 'for')).toBe('sv-dom-8a-country-input');
    expect(textOf(label)).toBe('Country * (required)');
    const select = byId(question, 'sv-dom-8a-country-input');
    expect(select?.tag).toBe('select');
    expect(props(select ?? question).value).toBe('de');
    expect(hasAttr(select ?? question, 'required')).toBe(true);
    expect(attr(select ?? question, 'aria-invalid')).toBeUndefined();
    expect(attr(select ?? question, 'aria-describedby')).toBe('sv-dom-8a-country-description');
    const options = byTag(select ?? question, 'option');
    expect(options.map((option) => attr(option, 'value'))).toEqual(['', 'si', 'de']);
    expect(options.map((option) => textOf(option))).toEqual(['Select an option', 'Slovenia', 'Germany']);
  });

  test('number renders a labeled native number input with constraints', () => {
    const tree = render({ state: state({ age: 42 }) });
    const question = findQuestion(tree, 'age');
    const input = byId(question, 'sv-dom-8a-age-input');
    expect(attr(input ?? question, 'type')).toBe('number');
    expect(attr(input ?? question, 'value')).toBe('42');
    expect(attr(input ?? question, 'min')).toBe('0');
    expect(attr(input ?? question, 'max')).toBe('120');
    expect(attr(input ?? question, 'step')).toBe('1');
    expect(attr(input ?? question, 'inputmode')).toBe('numeric');
    expect(hasAttr(input ?? question, 'required')).toBe(true);
    expect(attr(byKey(question, 'label') ?? question, 'for')).toBe('sv-dom-8a-age-input');

    const free = def();
    const age = free.sections[0]?.questions.find((candidate) => candidate.id === 'age');
    if (!age || age.type !== 'number') throw new Error('missing age');
    delete age.step;
    const freeTree = render({ def: free });
    const freeInput = byId(findQuestion(freeTree, 'age'), 'sv-dom-8a-age-input');
    expect(attr(freeInput ?? freeTree, 'step')).toBe('any');
    expect(attr(freeInput ?? freeTree, 'inputmode')).toBe('decimal');
  });

  test('boolean renders a required yes/no native radio group', () => {
    const tree = render({ state: state({ flag: false }) });
    const question = findQuestion(tree, 'flag');
    const yes = byId(question, 'sv-dom-8a-flag-opt-0');
    const no = byId(question, 'sv-dom-8a-flag-opt-1');
    expect(attr(yes ?? question, 'type')).toBe('radio');
    expect(attr(yes ?? question, 'value')).toBe('true');
    expect(attr(no ?? question, 'value')).toBe('false');
    expect(hasAttr(yes ?? question, 'required')).toBe(true);
    expect(props(yes ?? question).checked).toBe(false);
    expect(props(no ?? question).checked).toBe(true);
    expect(textOf(byKey(question, 'legend') ?? question)).toBe('Subscribe * (required)');
  });

  test('date renders a labeled native date input', () => {
    const tree = render({ state: state({ day: '2024-02-29' }) });
    const question = findQuestion(tree, 'day');
    const input = byId(question, 'sv-dom-8a-day-input');
    expect(attr(input ?? question, 'type')).toBe('date');
    expect(attr(input ?? question, 'value')).toBe('2024-02-29');
    expect(attr(input ?? question, 'placeholder')).toBe('YYYY-MM-DD');
    expect(hasAttr(input ?? question, 'required')).toBe(true);
  });

  test('slider renders range, output, aria-valuetext and explicit no-answer state', () => {
    const unanswered = render();
    const question = findQuestion(unanswered, 'score');
    const range = byId(question, 'sv-dom-8a-score-input');
    const output = byId(question, 'sv-dom-8a-score-value');
    const none = byId(question, 'sv-dom-8a-score-none');
    expect(attr(range ?? question, 'type')).toBe('range');
    expect(attr(range ?? question, 'min')).toBe('0');
    expect(attr(range ?? question, 'max')).toBe('100');
    expect(attr(range ?? question, 'step')).toBe('5');
    expect(attr(range ?? question, 'value')).toBe('0');
    expect(attr(range ?? question, 'aria-valuetext')).toBe('No answer');
    expect(hasAttr(range ?? question, 'required')).toBe(false);
    expect(output?.tag).toBe('output');
    expect(attr(output ?? question, 'for')).toBe('sv-dom-8a-score-input');
    expect(textOf(output ?? question)).toBe('No answer');
    expect(attr(none ?? question, 'type')).toBe('checkbox');
    expect(attr(none ?? question, SV_ATTR.sliderNone)).toBe('score');
    expect(props(none ?? question).checked).toBe(true);
    expect(attr(none ?? question, 'aria-labelledby')).toBe('sv-dom-8a-score-none-label sv-dom-8a-score-label');
    expect(byId(question, 'sv-dom-8a-score-label')?.tag).toBe('label');
    expect(byId(question, 'sv-dom-8a-score-none-label')?.tag).toBe('span');
    expect(attr(question, SV_ATTR.state)).toBe('normal');

    const answered = render({ state: state({ score: 50 }) });
    const answeredQuestion = findQuestion(answered, 'score');
    const answeredRange = byId(answeredQuestion, 'sv-dom-8a-score-input');
    const answeredOutput = byId(answeredQuestion, 'sv-dom-8a-score-value');
    const answeredNone = byId(answeredQuestion, 'sv-dom-8a-score-none');
    expect(attr(answeredRange ?? answeredQuestion, 'value')).toBe('50');
    expect(attr(answeredRange ?? answeredQuestion, 'aria-valuetext')).toBe('50');
    expect(textOf(answeredOutput ?? answeredQuestion)).toBe('50');
    expect(props(answeredNone ?? answeredQuestion).checked).toBe(false);
  });

  test('errors are tied to each control and prefill marks are set', () => {
    const tree = render({
      state: state(
        { country: 'si', age: 4, flag: true, day: '2024-02-29', score: 5 },
        {
          country: [error('/answers/country')],
          age: [error('/answers/age')],
          flag: [error('/answers/flag')],
          day: [error('/answers/day')],
          score: [error('/answers/score')],
        },
      ),
      prefilled: { country: 'si', age: 4, flag: true, day: '2024-02-29', score: 5 },
    });
    for (const [id, expected] of [
      ['country', 'sv-dom-8a-country-input'],
      ['age', 'sv-dom-8a-age-input'],
      ['flag', 'sv-dom-8a-flag-opt-0'],
      ['day', 'sv-dom-8a-day-input'],
      ['score', 'sv-dom-8a-score-input'],
    ] as const) {
      const question = findQuestion(tree, id);
      const control = byId(question, expected);
      expect(attr(control ?? question, 'aria-invalid')).toBe('true');
      expect(attr(control ?? question, 'aria-describedby')).toContain(`sv-dom-8a-${id}-error`);
      expect(attr(control ?? question, SV_ATTR.prefilled)).toBe('true');
      expect(attr(question, SV_ATTR.prefilled)).toBe('true');
    }
    const range = byId(findQuestion(tree, 'score'), 'sv-dom-8a-score-input');
    expect(hasClass(range ?? tree, SV_CLASS.slider)).toBe(false);
  });
});

function error(path: string) {
  return {
    code: 'submission/wrong-shape',
    severity: 'error' as const,
    path,
    message: 'wrong-shape',
  };
}

function hasClass(node: { attrs?: Record<string, string> }, name: string): boolean {
  return (node.attrs?.class ?? '').split(/\s+/).includes(name);
}

import { describe, expect, test } from 'bun:test';
import type { State, SurveyDefinition } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../src/contract';
import { errorMessage, renderSurvey, type RenderInput } from '../src/render';
import { attr, byKey, byTag, hasAttr, props, textOf } from './tree';

function def(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'dom-8b',
    title: 'DOM 8b',
    pagination: 'section',
    sections: [
      {
        id: 'main',
        questions: [
          { id: 'recommend', type: 'nps', title: 'Recommend?', description: 'Pick one', required: true },
          { id: 'stars', type: 'rating', title: 'Rate', required: true },
          { id: 'stars7', type: 'rating', title: 'Seven', max: 7 },
          {
            id: 'order',
            type: 'ranking',
            title: 'Rank priorities',
            required: true,
            options: [
              { value: 'speed', label: 'Speed' },
              { value: 'quality', label: 'Quality' },
              { value: 'cost', label: 'Cost' },
            ],
          },
        ],
      },
    ],
  };
}

function state(answers: State['answers'] = {}, errors: State['errors'] = {}): State {
  return {
    status: 'in-progress',
    page: { sections: ['main'], questions: ['recommend', 'stars', 'stars7', 'order'] },
    answers,
    hidden: {},
    errors,
    progress: { currentPage: 1, totalPages: 1, answered: 0, total: 4 },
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

function error(path: string) {
  return {
    code: 'submission/missing-required',
    severity: 'error' as const,
    path,
    message: 'missing-required',
  };
}

describe('phase 8b renderers', () => {
  test('nps is a fieldset/legend radio group 0-10 and unanswered is not 0', () => {
    const tree = render();
    const question = findQuestion(tree, 'recommend');
    expect(byKey(question, 'fieldset')?.tag).toBe('fieldset');
    expect(textOf(byKey(question, 'legend') ?? question)).toBe('Recommend? * (required)');
    const radios = byTag(question, 'input');
    expect(radios).toHaveLength(11);
    expect(radios.map((radio) => attr(radio, 'type'))).toEqual(Array.from({ length: 11 }, () => 'radio'));
    expect(radios.map((radio) => attr(radio, 'value'))).toEqual(
      Array.from({ length: 11 }, (_, index) => String(index)),
    );
    expect(radios.map((radio) => attr(radio, 'id'))).toEqual(
      Array.from({ length: 11 }, (_, index) => `sv-dom-8b-recommend-opt-${index}`),
    );
    expect(new Set(radios.map((radio) => attr(radio, 'name'))).size).toBe(1);
    expect(radios.every((radio) => props(radio).checked === false)).toBe(true);
    expect(radios.every((radio) => hasAttr(radio, 'required'))).toBe(true);
    expect(attr(radios[0] ?? question, 'aria-invalid')).toBeUndefined();
    expect(attr(radios[0] ?? question, 'aria-describedby')).toBe('sv-dom-8b-recommend-description');

    const zero = render({ state: state({ recommend: 0 }) });
    const zeroRadios = byTag(findQuestion(zero, 'recommend'), 'input');
    expect(props(zeroRadios[0] ?? zero).checked).toBe(true);
    expect(zeroRadios.slice(1).every((radio) => props(radio).checked === false)).toBe(true);
  });

  test('rating is a 1..max radio group with accessible names "N of max"', () => {
    const tree = render({ state: state({ stars: 3, stars7: 7 }) });
    const stars = findQuestion(tree, 'stars');
    const radios = byTag(stars, 'input');
    expect(radios).toHaveLength(5);
    expect(radios.map((radio) => attr(radio, 'value'))).toEqual(['1', '2', '3', '4', '5']);
    expect(radios.map((radio) => attr(radio, 'aria-label'))).toEqual([
      '1 of 5',
      '2 of 5',
      '3 of 5',
      '4 of 5',
      '5 of 5',
    ]);
    expect(radios.map((radio) => props(radio).checked)).toEqual([false, false, true, false, false]);
    expect(radios.every((radio) => attr(radio, 'type') === 'radio')).toBe(true);
    expect(radios.every((radio) => hasAttr(radio, 'required'))).toBe(true);

    const stars7 = findQuestion(tree, 'stars7');
    const radios7 = byTag(stars7, 'input');
    expect(radios7).toHaveLength(7);
    expect(attr(radios7[6] ?? stars7, 'aria-label')).toBe('7 of 7');
    expect(props(radios7[6] ?? stars7).checked).toBe(true);

    const untouched = render();
    expect(byTag(findQuestion(untouched, 'stars'), 'input').every((radio) => props(radio).checked === false)).toBe(
      true,
    );
  });

  test('ranking renders an ordered list with move buttons, boundary disabled-or-announced and status region', () => {
    const tree = render();
    const question = findQuestion(tree, 'order');
    expect(textOf(byKey(question, 'legend') ?? question)).toBe('Rank priorities * (required)');
    const list = byTag(question, 'ol')[0] ?? question;
    expect(attr(list, 'class')).toBe(SV_CLASS.ranking);
    const items = byTag(list, 'li');
    expect(items).toHaveLength(3);
    expect(items.map((item) => attr(item, SV_ATTR.value))).toEqual(['speed', 'quality', 'cost']);
    expect(items.map((item) => textOf(byTag(item, 'span')[0] ?? item))).toEqual(['Speed', 'Quality', 'Cost']);
    const buttons = byTag(question, 'button');
    expect(buttons).toHaveLength(6);
    expect(buttons.map((button) => textOf(button))).toEqual([
      'Move up',
      'Move down',
      'Move up',
      'Move down',
      'Move up',
      'Move down',
    ]);
    expect(buttons.map((button) => attr(button, 'aria-label'))).toEqual([
      'Move up Speed',
      'Move down Speed',
      'Move up Quality',
      'Move down Quality',
      'Move up Cost',
      'Move down Cost',
    ]);
    expect(buttons.map((button) => attr(button, 'aria-disabled'))).toEqual([
      'true',
      undefined,
      undefined,
      undefined,
      undefined,
      'true',
    ]);
    expect(buttons.every((button) => !hasAttr(button, 'disabled'))).toBe(true);
    expect(attr(buttons[0] ?? question, 'id')).toBe('sv-dom-8b-order-opt-0-up');
    expect(attr(buttons[1] ?? question, 'id')).toBe('sv-dom-8b-order-opt-0-down');
    expect(attr(buttons[5] ?? question, 'id')).toBe('sv-dom-8b-order-opt-2-down');
    const status = byKey(question, 'status') ?? question;
    expect(status.tag).toBe('p');
    expect(attr(status, 'role')).toBe('status');
    expect(textOf(status)).toBe('');

    const announced = render({ rankingStatus: { order: 'Item "Cost" moved to position 1 of 3' } });
    expect(textOf(byKey(findQuestion(announced, 'order'), 'status') ?? announced)).toBe(
      'Item "Cost" moved to position 1 of 3',
    );
  });

  test('ranking renders the answered order and exact-order prefill marks', () => {
    const tree = render({
      state: state({ order: ['cost', 'speed', 'quality'] }),
      prefilled: { order: ['cost', 'speed', 'quality'] },
    });
    const question = findQuestion(tree, 'order');
    const list = byTag(question, 'ol')[0] ?? question;
    expect(byTag(list, 'li').map((item) => attr(item, SV_ATTR.value))).toEqual(['cost', 'speed', 'quality']);
    expect(attr(question, SV_ATTR.prefilled)).toBe('true');
    expect(attr(list, SV_ATTR.prefilled)).toBe('true');

    const changed = render({
      state: state({ order: ['speed', 'cost', 'quality'] }),
      prefilled: { order: ['cost', 'speed', 'quality'] },
    });
    expect(attr(findQuestion(changed, 'order'), SV_ATTR.prefilled)).toBeUndefined();
    expect(attr(byTag(findQuestion(changed, 'order'), 'ol')[0] ?? changed, SV_ATTR.prefilled)).toBeUndefined();
  });

  test('errors associate with scale radios and ranking controls and link to enabled first move button', () => {
    const tree = render({
      state: state(
        { recommend: 0, stars: 3 },
        {
          recommend: [error('/answers/recommend')],
          stars: [error('/answers/stars')],
          order: [error('/answers/order')],
        },
      ),
      prefilled: { recommend: 0, stars: 3 },
    });
    const npsQuestion = findQuestion(tree, 'recommend');
    const npsRadios = byTag(npsQuestion, 'input');
    expect(attr(npsQuestion, SV_ATTR.state)).toBe('error');
    expect(attr(npsRadios[0] ?? npsQuestion, 'aria-invalid')).toBe('true');
    expect(attr(npsRadios[0] ?? npsQuestion, 'aria-describedby')).toContain('sv-dom-8b-recommend-prefilled');
    expect(attr(npsRadios[0] ?? npsQuestion, 'aria-describedby')).toContain('sv-dom-8b-recommend-error');
    expect(attr(npsRadios[0] ?? npsQuestion, SV_ATTR.prefilled)).toBe('true');
    expect(props(npsRadios[0] ?? npsQuestion).checked).toBe(true);

    const ratingQuestion = findQuestion(tree, 'stars');
    const ratingRadios = byTag(ratingQuestion, 'input');
    expect(attr(ratingRadios[2] ?? ratingQuestion, 'aria-invalid')).toBe('true');
    expect(attr(ratingRadios[2] ?? ratingQuestion, 'aria-describedby')).toContain('sv-dom-8b-stars-error');

    const rankingQuestion = findQuestion(tree, 'order');
    expect(attr(rankingQuestion, SV_ATTR.state)).toBe('error');
    expect(attr(byTag(rankingQuestion, 'button')[0] ?? rankingQuestion, 'aria-describedby')).toContain(
      'sv-dom-8b-order-error',
    );
    const summary = byKey(tree, 'error-summary') ?? tree;
    expect(textOf(summary)).toContain('Recommend?: Answer this question.');
    expect(textOf(summary)).toContain('Rate: Answer this question.');
    expect(textOf(summary)).toContain('Rank priorities: Answer this question.');
    const links = byTag(summary, 'a');
    expect(attr(links[0] ?? summary, 'href')).toBe('#sv-dom-8b-recommend-opt-0');
    expect(attr(links[1] ?? summary, 'href')).toBe('#sv-dom-8b-stars-opt-0');
    expect(attr(links[2] ?? summary, 'href')).toBe('#sv-dom-8b-order-opt-0-down');
  });

  test('ranking error summary targets the first rendered item and maps invalid-ranking message', () => {
    const tree = render({
      state: state(
        { order: ['cost', 'speed', 'quality'] },
        {
          order: [
            {
              code: 'submission/invalid-ranking',
              severity: 'error',
              path: '/answers/order',
              message: 'invalid-ranking',
            },
          ],
        },
      ),
    });
    const link = byTag(byKey(tree, 'error-summary') ?? tree, 'a')[0] ?? tree;
    expect(attr(link, 'href')).toBe('#sv-dom-8b-order-opt-2-down');
    expect(textOf(link)).toBe('Rank priorities: Rank every item once in the order you prefer.');
    expect(
      errorMessage({ code: 'submission/invalid-ranking', severity: 'error', path: '/answers/order', message: '' }),
    ).toBe('Rank every item once in the order you prefer.');
  });

  test('ranking ignores inherited live-region status entries', () => {
    const inherited = Object.create({ order: 'Item "Speed" moved to position 2 of 3' }) as Record<string, string>;
    const tree = render({ rankingStatus: inherited });
    expect(textOf(byKey(findQuestion(tree, 'order'), 'status') ?? tree)).toBe('');
  });
});

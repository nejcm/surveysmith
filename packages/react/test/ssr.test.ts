import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { createElement, memo, forwardRef } from 'react';
import { renderToString } from 'react-dom/server';
import {
  RENDERABLE_TYPES,
  SV_CLASS,
  Survey,
  assertRenderable,
  isRenderableQuestion,
  type Renderer,
  type RendererContext,
  errorMessage,
  resolveLocalizedText,
} from '../src/index';

const root = join(import.meta.dir, '../../..');

function loadFixture(path: string): SurveyDefinition {
  const text = readFileSync(join(root, path), 'utf8');
  return (path.endsWith('.json') ? JSON.parse(text) : Bun.YAML.parse(text)) as SurveyDefinition;
}

function fixturePaths(): string[] {
  const valid = readdirSync(join(root, 'fixtures/valid'))
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.json'))
    .map((name) => `fixtures/valid/${name}`);
  const schemaOnly = readdirSync(join(root, 'fixtures/schema-only'))
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.json'))
    .map((name) => `fixtures/schema-only/${name}`);
  return [...valid, ...schemaOnly, 'examples/sample-survey/survey.yaml'].toSorted();
}

function withoutBrowserGlobals<T>(run: () => T): T {
  const names = ['window', 'document'] as const;
  const saved = names.map((name) => ({
    name,
    descriptor: Object.getOwnPropertyDescriptor(globalThis, name),
  }));
  for (const name of names) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      get() {
        throw new Error(`render accessed ${name}`);
      },
    });
  }
  try {
    return run();
  } finally {
    for (const { name, descriptor } of saved) {
      if (descriptor === undefined) delete (globalThis as Record<string, unknown>)[name];
      else Object.defineProperty(globalThis, name, descriptor);
    }
  }
}

describe('react server rendering', () => {
  const fixtures = fixturePaths();

  test('covers every valid fixture, schema-only fixture and the sample survey', () => {
    expect(fixtures).toContain('fixtures/valid/basic.json');
    expect(fixtures).toContain('fixtures/valid/logic.yaml');
    expect(fixtures).toContain('fixtures/valid/types-8a.yaml');
    expect(fixtures).toContain('fixtures/valid/types-8b.yaml');
    expect(fixtures).toContain('fixtures/schema-only/dropdown.yaml');
    expect(fixtures).toContain('fixtures/schema-only/ranking.yaml');
    expect(fixtures).toContain('examples/sample-survey/survey.yaml');
    expect(fixtures.length).toBe(22);
  });

  for (const path of fixtures) {
    test(`renderToString renders ${path} without window or document`, () => {
      const def = loadFixture(path);
      const html = withoutBrowserGlobals(() => renderToString(createElement(Survey, { definition: def })));
      expect(html).toContain(`class="${SV_CLASS.root}"`);
      expect(html).toContain(`data-sv-id="${def.id}"`);
      expect(html).toContain('data-sv-state="in-progress"');
      expect(html).toContain('class="sv-form"');
      expect(html).toContain('data-sv-progress=""');
      expect(html).not.toContain('<script');
    });
  }

  test('renderToString never calls the draft storage getter', () => {
    const def = loadFixture('examples/sample-survey/survey.yaml');
    let calls = 0;
    const draft = () => {
      calls += 1;
      throw new Error('render accessed draft storage');
    };
    const html = withoutBrowserGlobals(() => renderToString(createElement(Survey, { definition: def, draft })));
    expect(html).toContain('data-sv-state="in-progress"');
    expect(calls).toBe(0);
  });

  test('renders prefill marks, notices and rejected prefill counts', () => {
    const def = loadFixture('examples/sample-survey/survey.yaml');
    const fragment = `#prefill=${encodeURIComponent(JSON.stringify({ transport: 'car', bogus: 'ignored' }))}`;
    const html = renderToString(createElement(Survey, { definition: def, prefill: fragment }));
    expect(html).toContain('1 answers were prefilled, please review');
    expect(html).toContain('1 prefilled answer was invalid and ignored.');
    expect(html).toContain('data-sv-prefilled="true"');
    expect(html).toContain('Prefilled — please review');
    expect(html).toContain('id="sv-sample-survey-transport-opt-0"');
    expect(html).toContain('value="car"');
    expect(html).toContain('checked=""');
  });

  test('accepts prefills gated by questions the link leaves unanswered', () => {
    const def = loadFixture('fixtures/prefill/developer-tooling-gates.json');
    const payload = { q14: ['shared_skills'], q19_agents: ['cursor'], q19_docs: ['markdown_repo'] };
    const fragment = `#prefill=${encodeURIComponent(JSON.stringify(payload))}`;
    const html = renderToString(createElement(Survey, { definition: def, prefill: fragment }));
    expect(html).toContain('3 answers were prefilled, please review');
    expect(html).not.toContain('invalid and ignored');
    expect(html).toContain('data-sv-id="q3"');
    expect(html).not.toContain('data-sv-id="q14"');
  });

  test('renders configured and fallback ending screens', () => {
    const configured: SurveyDefinition = {
      schemaVersion: 1,
      id: 'ending',
      title: 'Ending survey',
      sections: [],
      endings: {
        complete: { title: 'All done', description: 'Saved.' },
        'screen-out': { title: 'Not eligible' },
      },
    };
    const complete = renderToString(createElement(Survey, { definition: configured }));
    expect(complete).toContain('data-sv-state="complete"');
    expect(complete).toContain('All done');
    expect(complete).toContain('Saved.');
    expect(complete).toContain('class="sv-ending"');

    const fallback: SurveyDefinition = { ...configured, endings: undefined };
    const fallbackHtml = renderToString(createElement(Survey, { definition: fallback }));
    expect(fallbackHtml).toContain('Thank you');
    expect(fallbackHtml).not.toContain('data-sv-progress');
  });

  test('renders section headings, required markers, labels and accessible descriptions', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'a11y',
      title: { en: 'A11y survey', de: 'Barrierefrei' },
      description: 'Description',
      sections: [
        {
          id: 'one',
          title: 'First section',
          description: 'Section description',
          questions: [
            {
              id: 'pick',
              type: 'single',
              title: 'Pick one',
              description: 'Help text',
              required: true,
              other: true,
              options: [{ value: 'a', label: 'Alpha' }],
            },
            { id: 'note', type: 'longtext', title: 'Notes', required: true },
            { id: 'info', type: 'info', title: 'Heads up', description: 'Info description' },
          ],
        },
      ],
    };
    const html = renderToString(createElement(Survey, { definition: def }));
    expect(html).toContain('Pick one');
    expect(html).toContain('class="sv-required" aria-hidden="true"> *</span>');
    expect(html).toContain('class="sv-visually-hidden"> (required)</span>');
    expect(html).toContain('aria-describedby="sv-a11y-pick-description"');
    expect(html).toContain('id="sv-a11y-pick-description"');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('data-sv-other-for="pick"');
    expect(html).toContain('hidden=""');
    expect(html).toContain('disabled=""');
    expect(html).toContain('>First section</h2>');
    expect(html).toContain('<p class="sv-section-description">Section description</p>');
    expect(html).toContain('<h3 class="sv-info-title sv-question-title">Heads up</h3>');
  });

  test('renders the skip animations toggle when an exit hook is supplied', () => {
    const def = loadFixture('fixtures/valid/basic.json');
    const html = renderToString(
      createElement(Survey, {
        definition: def,
        onExit: async () => {},
      }),
    );
    expect(html).toContain('class="sv-motion-toggle"');
    expect(html).toContain('data-sv-motion-toggle=""');
    expect(html).toContain('Skip animations');
    expect(html).not.toContain('aria-busy');
  });

  test('custom controls render on the server and registration is local to each survey', () => {
    const definition = {
      schemaVersion: 1,
      id: 'topics',
      title: 'Topics',
      sections: [{ id: 'main', questions: [{ id: 'topic', type: 'tag', title: 'Tag', required: true }] }],
    } as unknown as SurveyDefinition;
    const types = [{ type: 'tag', validate: () => null }];
    const renderers = {
      tag: ({ controlProps, question, value, prefilled }: RendererContext) =>
        createElement('input', {
          ...controlProps,
          readOnly: true,
          value: String(value),
          'data-from': question.id,
          'data-prefill': prefilled,
        }),
    };
    const props = {
      definition,
      types,
      renderers,
      prefill: '#prefill=' + encodeURIComponent(JSON.stringify({ topic: '#tea' })),
    };
    const html = withoutBrowserGlobals(() => renderToString(createElement(Survey, props)));
    expect(html).toContain('for="sv-topics-topic-input"');
    expect(html).toContain('id="sv-topics-topic-input"');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('data-from="topic"');
    expect(html).toContain('data-prefill="true"');
    for (const tag of ['input', 123, {}, { $$typeof: Symbol.for('react.element') }]) {
      expect(() => assertRenderable(definition, { tag: tag as Renderer }, types)).toThrow('missing renderer');
    }
    for (const tag of [
      memo(renderers.tag),
      forwardRef<HTMLInputElement, RendererContext>(({ controlProps }, ref) =>
        createElement('input', { ...controlProps, ref }),
      ),
    ]) {
      expect(() => assertRenderable(definition, { tag }, types)).not.toThrow();
    }
    const marked = (topic: unknown) =>
      renderToString(
        createElement(Survey, {
          ...props,
          prefill: '#prefill=' + encodeURIComponent(JSON.stringify({ topic: { nested: [{ a: 1, b: 2 }] } })),
          options: { answers: { topic } },
        }),
      ).includes('data-prefill="true"');
    expect(marked({ nested: [{ b: 2, a: 1 }] })).toBe(true);
    expect(marked({ nested: [{ b: 3, a: 1 }] })).toBe(false);
    expect(marked({ nested: [{ b: 2n, a: 1 }] })).toBe(false);
    expect(html).toContain('value="#tea"');
    expect(() => renderToString(createElement(Survey, { definition, types }))).toThrow(
      'unsupported question type "tag"',
    );
    expect(() => renderToString(createElement(Survey, { definition, renderers }))).toThrow(
      'missing validator for "tag"',
    );
    expect(() =>
      renderToString(createElement(Survey, { ...props, renderers: { ...renderers, text: renderers.tag } })),
    ).toThrow('cannot override built-in renderer "text"');
  });

  test('fails loudly for unknown question types', () => {
    const def = {
      schemaVersion: 1,
      id: 'unsupported-type',
      title: 'Unsupported type',
      sections: [
        {
          id: 'main',
          questions: [{ id: 'future_q', type: 'future_widget', title: 'Future question' }],
        },
      ],
    } as unknown as SurveyDefinition;
    expect(() => renderToString(createElement(Survey, { definition: def }))).toThrow(
      'surveysmith: unsupported question type "future_widget" for question "future_q"',
    );
  });

  test('localized text and error message helpers match the adapter contract', () => {
    expect(resolveLocalizedText({ en: 'English', de: 'Deutsch' }, 'de')).toBe('Deutsch');
    expect(resolveLocalizedText({ de: 'Deutsch', fr: 'Français' }, 'es')).toBe('Deutsch');
    expect(resolveLocalizedText(undefined)).toBe('');
    expect(errorMessage({ code: 'submission/missing-required', severity: 'error', path: '/x', message: '' })).toBe(
      'Answer this question.',
    );
    expect(errorMessage({ code: 'custom', severity: 'error', path: '/x', message: '' })).toBe('Check this answer.');
  });
});

describe('other field and definition edge cases', () => {
  const otherDef: SurveyDefinition = {
    schemaVersion: 1,
    id: 'other-edge',
    title: 'Other edge',
    sections: [
      {
        id: 'main',
        questions: [
          {
            id: 'q',
            type: 'single',
            title: 'Pick',
            other: true,
            options: [{ value: 'a', label: 'A' }],
          },
          {
            id: 'm',
            type: 'multi',
            title: 'Many',
            other: true,
            options: [{ value: 'x', label: 'X' }],
          },
        ],
      },
    ],
  };

  test('renders whitespace-padded, empty and whitespace-only Other answers without looping', () => {
    for (const otherText of ['  padded  ', '', '   ']) {
      const html = renderToString(
        createElement(Survey, {
          definition: otherDef,
          options: { answers: { q: 'other', 'q.other': otherText, m: ['other'], 'm.other': otherText } },
        }),
      );
      expect(html).toContain('data-sv-other-for="q"');
      expect(html).toContain('id="sv-other-edge-q-other"');
      expect(html).not.toContain('Too many re-renders');
    }
    const padded = renderToString(
      createElement(Survey, {
        definition: otherDef,
        options: { answers: { q: 'other', 'q.other': '  padded  ' } },
      }),
    );
    expect(padded).toContain('value="  padded  "');
    expect(padded).toContain('checked=""');
  });

  test('renders a different definition with its own questions', () => {
    const def2: SurveyDefinition = {
      schemaVersion: 1,
      id: 'def-two',
      title: 'Survey Two',
      sections: [
        {
          id: 'main',
          questions: [{ id: 'q2', type: 'text', title: 'Second question' }],
        },
      ],
    };
    const html = renderToString(createElement(Survey, { definition: def2 }));
    expect(html).toContain('data-sv-id="def-two"');
    expect(html).toContain('data-sv-id="q2"');
    expect(html).toContain('Second question');
    expect(html).not.toContain('data-sv-id="q1"');
  });

  test('internal built-in type checks stay intact if RENDERABLE_TYPES is mutated at runtime', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'isolated-set',
      title: 'Isolated Set',
      sections: [{ id: 's1', questions: [{ id: 'q1', type: 'text', title: 'Q1' }] }],
    };
    const mutable = RENDERABLE_TYPES as Set<string>;
    const originalOrder = [...RENDERABLE_TYPES];
    mutable.delete('text');
    try {
      expect(isRenderableQuestion(def.sections[0]!.questions[0]!)).toBe(true);
      expect(() => assertRenderable(def)).not.toThrow();
      expect(() => assertRenderable(def, { text: () => null })).toThrow(TypeError);
    } finally {
      mutable.clear();
      for (const entry of originalOrder) mutable.add(entry);
    }
    expect([...RENDERABLE_TYPES]).toEqual(originalOrder);
  });
});

import { expect, test } from '@playwright/test';
import type { SurveyDefinition } from '../packages/core/dist/index.js';
import type { Renderer } from '../packages/dom/dist/index.js';

const definition = {
  schemaVersion: 1,
  id: 'custom',
  title: 'Custom',
  sections: [{ id: 'main', questions: [{ id: 'topic', type: 'tag', title: 'Topic', required: true }] }],
} as unknown as SurveyDefinition;

test.beforeEach(async ({ page }, info) => {
  test.skip(info.project.name.includes('-react-'), 'DOM harness only');
  await page.goto('/e2e/harness.html');
});

test('rejects invalid DOM controls and synchronous answers before attaching the survey', async ({ page }) => {
  const errors = await page.evaluate(async (def) => {
    const src = '/packages/dom/dist/index.js';
    const { mount }: typeof import('../packages/dom/dist/index.js') = await import(src);
    const target = document.getElementById('survey')!;
    const el = document.createElement('input');
    const types = [{ type: 'tag', validate: () => null }];
    const bad: unknown[] = [
      {},
      null,
      { el: document.createTextNode('text'), update() {}, focus() {} },
      { el, update() {} },
      { el, focus() {} },
    ];
    const renderers: Renderer[] = bad.map((result) => () => result as ReturnType<Renderer>);
    renderers.push((ctx) => {
      ctx.setAnswer('early');
      return { el, update() {}, focus() {} };
    });
    return renderers.map((tag) => {
      try {
        mount(target, def, { types, renderers: { tag }, onSubmit() {} });
        return 'accepted';
      } catch (error) {
        return String(error);
      }
    });
  }, definition);
  expect(errors).toHaveLength(6);
  for (const error of errors) expect(error).toContain('TypeError: Renderer "tag" failed for question "topic"');
  for (const error of errors.slice(0, -1)) expect(error).toContain('Expected { el: HTMLElement, update(), focus() }');
  expect(errors.at(-1)).toContain('Cannot call setAnswer');
  await expect(page.locator('#survey > *')).toHaveCount(0);
});

test('isolates renderer failures on reveal, update and focus, then recovers', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const result = await page.evaluate(async (def) => {
    const src = '/packages/dom/dist/index.js';
    const { mount }: typeof import('../packages/dom/dist/index.js') = await import(src);
    const target = document.getElementById('survey')!;
    const questions = def.sections[0]!.questions;
    questions[0]!.visibleIf = { q: 'show', eq: true };
    questions.unshift({ id: 'show', type: 'boolean', title: 'Show' });
    questions.push({ id: 'after', type: 'text', title: 'After' });
    let fail = true;
    const renderers: Record<string, Renderer> = {
      tag() {
        if (fail) throw Error('creation');
        return {
          el: document.createElement('input'),
          update() {
            if (fail) throw Error('update');
          },
          focus() {
            throw Error('focus');
          },
        };
      },
    };
    const { survey } = mount(target, def, { types: [{ type: 'tag', validate: () => null }], renderers, onSubmit() {} });
    delete renderers.tag;
    const snapshot = () => ({
      alert: target.querySelector('[role=alert]')?.textContent ?? null,
      after: target.querySelector<HTMLInputElement>('[data-sv-id=after] input')?.value,
      controls: target.querySelectorAll('[data-sv-id=topic] input').length,
    });
    survey.setAnswer('show', true);
    const reveal = snapshot();
    fail = false;
    survey.setAnswer('after', 'first');
    const first = snapshot();
    fail = true;
    survey.setAnswer('after', 'second');
    const update = snapshot();
    fail = false;
    survey.setAnswer('after', 'third');
    return [reveal, first, update, snapshot()];
  }, definition);
  const alert = 'Renderer "tag" failed for question "topic"';
  expect(result).toEqual([
    { alert, after: '', controls: 0 },
    { alert: null, after: 'first', controls: 1 },
    { alert, after: 'second', controls: 0 },
    { alert: null, after: 'third', controls: 1 },
  ]);
  await page.getByRole('button', { name: 'Submit' }).click();
  await page.getByRole('link', { name: /Topic/ }).click();
  await expect(page.getByRole('textbox', { name: 'Topic' })).toBeFocused();
  expect(errors).toEqual([]);
});

test('custom surveys keep separate controls, ignore late answers after destroy and submit once', async ({ page }) => {
  const result = await page.evaluate(async (def) => {
    const src = '/packages/dom/dist/index.js';
    const { mount }: typeof import('../packages/dom/dist/index.js') = await import(src);
    const first = document.getElementById('survey')!;
    const second = document.body.appendChild(document.createElement('div'));
    const types = [{ type: 'tag', validate: () => null }];
    let late!: (value: unknown) => void;
    const submissions: unknown[] = [];
    const a = mount(first, def, {
      types,
      renderers: {
        tag(ctx) {
          late = ctx.setAnswer;
          return { el: document.createElement('input'), update() {}, focus() {} };
        },
      },
      onSubmit() {},
    });
    const b = mount(
      second,
      { ...def, id: 'second' },
      {
        types,
        renderers: { tag: () => ({ el: document.createElement('textarea'), update() {}, focus() {} }) },
        prefill: '#prefill=' + encodeURIComponent(JSON.stringify({ topic: { nested: [{ a: 1, b: 2 }] } })),
        definitionHash: 'sha256:' + '0'.repeat(64),
        onSubmit(body) {
          submissions.push(body.answers);
        },
      },
    );
    late('first');
    const distinct = !!first.querySelector('input') && !!second.querySelector('textarea');
    a.destroy();
    late('late');
    b.survey.setAnswer('topic', { nested: [{ b: 2, a: 1 }] });
    const marked = second.querySelector('textarea')?.dataset.svPrefilled;
    b.survey.setAnswer('topic', 'second');
    second.querySelector('form')!.requestSubmit();
    await Promise.resolve();
    return { distinct, marked, first: a.survey.getState().answers, remaining: first.childElementCount, submissions };
  }, definition);
  expect(result).toEqual({
    distinct: true,
    marked: 'true',
    first: { topic: 'first' },
    remaining: 0,
    submissions: [{ topic: 'second' }],
  });
});

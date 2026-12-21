import { expect, test, type Page } from '@playwright/test';
import type { Survey } from '../packages/core/dist/index.js';
import { checkA11y, waitForSubmission } from './helpers';

type PageGlobals = {
  surveysmithE2eMounted?: boolean;
  surveysmithE2eMountError?: string;
  survey: Survey;
  mounted: { destroy(): void };
};

type Submission = { answers: Record<string, unknown>; meta: { prefilled: Record<string, unknown> } };

const DRAFT_KEY = 'surveysmith:draft:draft-resume';

async function load(page: Page, query: string): Promise<void> {
  await page.goto(`/e2e/harness.html?def=e2e%2Ffixtures%2Fdraft.json${query}`);
  await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(() => (globalThis as unknown as PageGlobals).surveysmithE2eMountError ?? null);
  expect(mountError).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

const heading = (page: Page) => page.locator('[data-sv-page-heading]');
const colorsOrder = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as PageGlobals).survey.getOptionOrder('colors'));
const storedDraft = (page: Page, area: 'sessionStorage' | 'localStorage') =>
  page.evaluate(([name, key]) => globalThis[name as 'sessionStorage'].getItem(key as string), [area, DRAFT_KEY]);

async function answerStart(page: Page): Promise<void> {
  await page.getByLabel('Your name').fill('Ada');
  await page.getByLabel('Blue').check();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(heading(page)).toHaveText('Middle');
}

async function reachEnd(page: Page): Promise<void> {
  await answerStart(page);
  await page.getByLabel('Option B').check();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(heading(page)).toHaveText('End');
}

test.describe('draft persistence', () => {
  for (const area of ['session', 'local'] as const) {
    test(`${area} draft restores the page, answers and option order after reload`, async ({ page }) => {
      await load(page, `&draft=${area}`);
      const order = await colorsOrder(page);
      await answerStart(page);

      await page.reload();
      await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
      await expect(heading(page)).toHaveText('Middle');
      await checkA11y(page, 'restored draft page');
      expect(await colorsOrder(page)).toEqual(order);

      await page.getByRole('button', { name: 'Back' }).click();
      await expect(heading(page)).toHaveText('Start');
      await expect(page.getByLabel('Your name')).toHaveValue('Ada');
      await expect(page.getByLabel('Blue')).toBeChecked();
      const rendered = await page
        .locator('[data-sv-id="colors"] input[type="checkbox"]')
        .evaluateAll((elements) => elements.map((element) => (element as HTMLInputElement).value));
      expect(rendered).toEqual(order);
    });
  }

  test('successful submit clears the draft and a reload starts fresh', async ({ page }) => {
    await load(page, '&draft=local');
    await reachEnd(page);
    expect(await storedDraft(page, 'localStorage')).not.toBeNull();

    await page.getByRole('button', { name: 'Submit' }).click();
    await waitForSubmission(page);
    expect(await storedDraft(page, 'localStorage')).toBeNull();

    await page.reload();
    await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
    await expect(heading(page)).toHaveText('Start');
    await expect(page.getByLabel('Your name')).toHaveValue('');
    expect(await storedDraft(page, 'localStorage')).toBeNull();
  });

  test('failed submit keeps the draft on the last page and a later submit succeeds', async ({ page }) => {
    await load(page, '&draft=session&failSubmit=1');
    await reachEnd(page);
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.locator('[data-sv-error-summary]')).toBeVisible();
    expect(await storedDraft(page, 'sessionStorage')).not.toBeNull();

    await load(page, '&draft=session');
    await expect(heading(page)).toHaveText('End');
    await page.getByRole('button', { name: 'Submit' }).click();
    const submission = (await waitForSubmission(page)) as Submission;
    expect(submission.answers).toMatchObject({ name: 'Ada', colors: ['blue'], pick: 'b' });
    expect(submission.meta.prefilled).toEqual({});
    expect(await storedDraft(page, 'sessionStorage')).toBeNull();
  });

  test('draft answers override #prefill= key by key and are not reported as prefilled', async ({ page }) => {
    await load(page, '&draft=session');
    await answerStart(page);

    const prefill = encodeURIComponent(JSON.stringify({ name: 'Grace', pick: 'a' }));
    await load(page, `&draft=session&src=a#prefill=${prefill}`);
    await expect(heading(page)).toHaveText('Middle');
    await expect(page.getByLabel('Option A')).toBeChecked();
    await expect(page.locator('[data-sv-id="pick"]')).toHaveAttribute('data-sv-prefilled', 'true');

    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByLabel('Your name')).toHaveValue('Ada');
    await expect(page.locator('[data-sv-id="name"]')).not.toHaveAttribute('data-sv-prefilled', 'true');
    await expect(page.locator('[data-sv-id="colors"]')).not.toHaveAttribute('data-sv-prefilled', 'true');

    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Next' }).click();
    await page.getByRole('button', { name: 'Submit' }).click();
    const submission = (await waitForSubmission(page)) as Submission;
    expect(submission.answers).toMatchObject({ name: 'Ada', colors: ['blue'], pick: 'a' });
    expect(submission.meta.prefilled).toEqual({ name: 'Grace', pick: 'a' });
  });

  test('a different hidden value discards the draft', async ({ page }) => {
    await load(page, '&draft=session&src=a');
    await answerStart(page);
    expect(await storedDraft(page, 'sessionStorage')).not.toBeNull();

    await load(page, '&draft=session&src=b');
    await expect(heading(page)).toHaveText('Start');
    await expect(page.getByLabel('Your name')).toHaveValue('');
    expect(await storedDraft(page, 'sessionStorage')).toBeNull();
  });

  test('saved hidden values are restored when the reload has none', async ({ page }) => {
    await load(page, '&draft=session&src=a');
    await answerStart(page);

    await load(page, '&draft=session');
    await expect(heading(page)).toHaveText('Middle');
    expect(await page.evaluate(() => (globalThis as unknown as PageGlobals).survey.getState().hidden)).toEqual({
      src: 'a',
    });
  });

  test('destroy keeps the draft and stops saving', async ({ page }) => {
    await load(page, '&draft=session');
    await answerStart(page);
    expect(await storedDraft(page, 'sessionStorage')).not.toBeNull();

    await page.evaluate(() => (globalThis as unknown as PageGlobals).mounted.destroy());
    expect(await storedDraft(page, 'sessionStorage')).not.toBeNull();

    await page.evaluate((key) => {
      sessionStorage.removeItem(key);
      (globalThis as unknown as PageGlobals).survey.setAnswer('pick', 'a');
    }, DRAFT_KEY);
    expect(await storedDraft(page, 'sessionStorage')).toBeNull();
  });

  test('saved answers override options.answers and an explicit seed wins over the saved one', async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.includes('-react-'), 'options.answers and seed are React props');
    await load(page, '&seed=fixed');
    const fixedOrder = await colorsOrder(page);
    await load(page, '&draft=session');
    await answerStart(page);

    const answers = encodeURIComponent(JSON.stringify({ name: 'Grace', pick: 'a' }));
    await load(page, `&draft=session&seed=fixed&answers=${answers}`);
    await expect(heading(page)).toHaveText('Middle');
    const state = await page.evaluate(() => (globalThis as unknown as PageGlobals).survey.getState().answers);
    expect(state).toMatchObject({ name: 'Ada', colors: ['blue'], pick: 'a' });
    expect(await colorsOrder(page)).toEqual(fixedOrder);
  });

  test('without the draft option nothing is written to storage', async ({ page }) => {
    await load(page, '');
    await answerStart(page);
    const keys = await page.evaluate(() => [...Object.keys(sessionStorage), ...Object.keys(localStorage)]);
    expect(keys.filter((key) => key.startsWith('surveysmith:draft:'))).toEqual([]);
  });
});

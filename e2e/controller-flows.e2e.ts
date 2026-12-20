import { expect, test, type Page } from '@playwright/test';
import type { StepChangedEvent, Submission, Survey } from '../packages/core/dist/index.js';
import { pressActionKey, waitForSubmission } from './helpers';

type PageGlobals = {
  surveysmithE2eMounted?: boolean;
  surveysmithE2eMountError?: string;
  surveysmithE2eSubmitCalls?: number;
  survey: Survey;
  flowSteps?: StepChangedEvent[];
};

async function loadTypes8a(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e/harness.html?def=fixtures%2Fvalid%2Ftypes-8a.yaml${query}`);
  await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(() => (globalThis as unknown as PageGlobals).surveysmithE2eMountError ?? null);
  expect(mountError).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

test.describe('multi-page controller flows', () => {
  test('bad input blocks Next without advancing, Back clears page errors while keeping answers, and Retry succeeds after submit failure', async ({
    page,
  }) => {
    await loadTypes8a(page, '&failSubmit=1');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Details');

    await page.locator('#sv-types-8a-country-input').selectOption('si');
    await page.locator('[data-sv-id="subscribed"] input[type="radio"][value="true"]').check();
    await page.locator('#sv-types-8a-visited-input').fill('2024-02-29');
    await page.locator('#sv-types-8a-satisfaction-none').uncheck();

    const ageInput = page.locator('#sv-types-8a-age-input');
    await ageInput.focus();
    await page.keyboard.type('1e');
    expect(await ageInput.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      globals.flowSteps = [];
      globals.survey.on('step-changed', (event) => globals.flowSteps!.push(event));
    });

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Details');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toContainText('Age: Enter a valid answer.');
    await expect(page.locator('[data-sv-id="visits"]')).toHaveCount(0);

    const blockedPageState = await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const state = globals.survey.getState();
      return {
        currentPage: state.progress.currentPage,
        errors: state.errors,
        steps: globals.flowSteps!,
      };
    });
    expect(blockedPageState.currentPage).toBe(1);
    expect(blockedPageState.errors).toEqual({
      age: [{ code: 'submission/wrong-shape', severity: 'error', path: '/answers/age', message: 'wrong-shape' }],
    });
    expect(blockedPageState.steps).toEqual([]);

    await ageInput.focus();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');
    await ageInput.fill('30');
    await pressActionKey(page, 'next');

    await expect(page.locator('[data-sv-id="visits"]')).toBeVisible();
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    expect(
      await page.evaluate(() => (globalThis as unknown as PageGlobals).survey.getState().progress.currentPage),
    ).toBe(2);

    const visitsInput = page.locator('#sv-types-8a-visits-input');
    await visitsInput.focus();
    await page.keyboard.type('1e');
    expect(await visitsInput.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toContainText(
      'How many visits this year?: Enter a valid answer.',
    );
    await expect(page.locator('#submission')).toBeHidden();

    await pressActionKey(page, 'back');
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Details');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('#sv-types-8a-age-input')).toHaveValue('30');
    await expect(page.locator('#sv-types-8a-country-input')).toHaveValue('si');
    await expect(page.locator('#sv-types-8a-visited-input')).toHaveValue('2024-02-29');
    const afterBack = await page.evaluate(() => {
      const state = (globalThis as unknown as PageGlobals).survey.getState();
      return { currentPage: state.progress.currentPage, errors: state.errors };
    });
    expect(afterBack).toEqual({ currentPage: 1, errors: {} });

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-id="visits"]')).toBeVisible();
    await page.locator('#sv-types-8a-visits-input').fill('4');

    await pressActionKey(page, 'submit');
    const alert = page.locator('[data-sv-error-summary]');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(alert).toBeFocused();
    await expect(alert).toContainText('Your answers could not be submitted. Please try again.');
    await expect(page.locator('button[data-sv-action="retry"]')).toBeVisible();
    await expect(page.locator('#submission')).toBeHidden();
    expect(
      await page.evaluate(() => ({
        status: (globalThis as unknown as PageGlobals).survey.getState().status,
        calls: (globalThis as unknown as PageGlobals).surveysmithE2eSubmitCalls,
      })),
    ).toEqual({ status: 'complete', calls: 1 });

    await pressActionKey(page, 'retry');
    const submission = (await waitForSubmission(page)) as Submission;
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('button[data-sv-action="retry"]')).toHaveCount(0);
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Thank you');
    expect(await page.evaluate(() => (globalThis as unknown as PageGlobals).surveysmithE2eSubmitCalls)).toBe(2);
    expect(submission.answers).toEqual({
      country: 'si',
      age: 30,
      subscribed: true,
      visited: '2024-02-29',
      satisfaction: 0,
      visits: 4,
    });
  });
});

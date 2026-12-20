import { expect, test, type Page } from '@playwright/test';
import type { Submission, Survey } from '../packages/core/dist/index.js';
import { pressActionKey, waitForSubmission } from './helpers';

type PageGlobals = {
  surveysmithE2eMounted?: boolean;
  surveysmithE2eMountError?: string;
  survey: Survey;
};

async function loadChoiceQuestions(page: Page): Promise<void> {
  await page.goto('/e2e/harness.html?def=fixtures%2Fvalid%2Fchoice-questions.yaml');
  await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(() => (globalThis as unknown as PageGlobals).surveysmithE2eMountError ?? null);
  expect(mountError).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

test.describe('multi-select answer order parity', () => {
  test('records shuffled multi answers in rendered display order with Other last and submits in authored order', async ({
    page,
  }) => {
    await loadChoiceQuestions(page);

    const multiHost = page.locator('[data-sv-id="pick_many"]');
    const renderedValues = await multiHost
      .locator('input[type="checkbox"]')
      .evaluateAll((elements) => elements.map((element) => (element as HTMLInputElement).value));
    const coreOrder = await page.evaluate(() =>
      (globalThis as unknown as PageGlobals).survey.getOptionOrder('pick_many'),
    );
    expect(renderedValues).toEqual([...coreOrder, 'other']);

    const nonExclusive = coreOrder.filter((value) => value !== 'none');
    expect(nonExclusive).toHaveLength(2);
    const [first, second] = nonExclusive as [string, string];

    const checkbox = (value: string) => multiHost.locator(`input[type="checkbox"][value="${value}"]`);
    const multiAnswer = () =>
      page.evaluate(() => (globalThis as unknown as PageGlobals).survey.getState().answers.pick_many);

    await checkbox('other').click();
    expect(await multiAnswer()).toEqual(['other']);

    await checkbox(second).click();
    expect(await multiAnswer()).toEqual([second, 'other']);

    await checkbox(first).click();
    expect(await multiAnswer()).toEqual([first, second, 'other']);

    await checkbox(second).click();
    expect(await multiAnswer()).toEqual([first, 'other']);

    await checkbox('none').click();
    expect(await multiAnswer()).toEqual(['none']);

    await checkbox(second).click();
    expect(await multiAnswer()).toEqual([second]);

    await checkbox('other').click();
    expect(await multiAnswer()).toEqual([second, 'other']);

    await checkbox(first).click();
    expect(await multiAnswer()).toEqual([first, second, 'other']);

    await page.locator('[data-sv-other-input="pick_many"]').fill('Custom note');
    await page.locator('[data-sv-id="pick_one"] input[type="radio"][value="alpha"]').click();

    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as Submission;
    expect(submission.answers.pick_many).toEqual(['1', '2', 'other']);
    expect(submission.answers['pick_many.other']).toBe('Custom note');
  });
});

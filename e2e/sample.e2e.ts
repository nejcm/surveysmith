import { expect, test, type Page } from '@playwright/test';
import {
  checkA11y,
  chooseRadioKey,
  expectNoHorizontalScroll,
  expectInitialScreen,
  expectScreen,
  gridInputId,
  optionInputId,
  pressActionKey,
  pressSummaryLinkKey,
  shiftTabUntil,
  toggleCheckboxKey,
  typeIntoKey,
  waitForSubmission,
} from './helpers';

const prefix = 'sv-sample-survey';
const fieldId = (suffix: string): string => `${prefix}-${suffix}`;

async function loadDemo(page: Page, query = ''): Promise<void> {
  // Pin the core shuffle seed so full-tree aria snapshots are deterministic.
  await page.addInitScript(() => {
    Math.random = () => 0;
  });
  await page.goto(`/packages/dom/demo/${query}`);
  await expect(page.locator('.sv-root')).toBeVisible();
}

async function chooseOption(page: Page, questionId: string, value: string): Promise<void> {
  await chooseRadioKey(page, await optionInputId(page, questionId, value));
}

test.describe('sample survey keyboard paths', () => {
  test('section skipped path completes keyboard-only with hidden field', async ({ page }) => {
    await loadDemo(page, '?src=newsletter');
    await expectInitialScreen(page, 'Getting here');
    await checkA11y(page, 'about initial');

    await chooseOption(page, 'transport', 'car');
    await chooseOption(page, 'visits', 'never');
    await typeIntoKey(page, fieldId('email-input'), 'never@example.com');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Future visits', 'sample-return-path-a-aria.txt', 'How did you get here today?');
    await checkA11y(page, 'future visits page');
    await expectNoHorizontalScroll(page, 'future visits page');

    await chooseOption(page, 'incentive', 'parking');
    await typeIntoKey(page, fieldId('final_note-input'), 'shopping section was skipped');
    await pressActionKey(page, 'next');

    await expectScreen(
      page,
      'Before you go',
      'sample-closing-path-a-aria.txt',
      'What would most encourage you to return?',
    );
    await checkA11y(page, 'closing page');
    await typeIntoKey(page, fieldId('note-input'), 'path A closing note');
    await pressActionKey(page, 'submit');

    await expectScreen(
      page,
      'Thanks for the feedback',
      'sample-ending-aria.txt',
      'What would you like to see at a new stall?',
    );
    await checkA11y(page, 'ending screen');
    await expectNoHorizontalScroll(page, 'ending screen');
    const submission = (await waitForSubmission(page)) as {
      surveyId: string;
      definitionHash: string;
      answers: Record<string, unknown>;
      hidden: Record<string, string>;
      meta: { outcome: string; prefilled: Record<string, unknown> };
    };
    await expectNoHorizontalScroll(page, 'ending screen with submission');
    expect(submission.surveyId).toBe('sample-survey');
    expect(submission.definitionHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(submission.hidden).toEqual({ src: 'newsletter' });
    expect(submission.answers).toEqual({
      transport: 'car',
      visits: 'never',
      email: 'never@example.com',
      incentive: 'parking',
      final_note: 'shopping section was skipped',
      note: 'path A closing note',
    });
    expect(submission.meta.outcome).toBe('complete');
    expect(submission.meta.prefilled).toEqual({});
  });

  test('jump taken path skips straight to the closing section keyboard-only', async ({ page }) => {
    await loadDemo(page);
    await expectInitialScreen(page, 'Getting here');
    await checkA11y(page, 'about initial');

    await chooseOption(page, 'transport', 'walk');
    await chooseOption(page, 'visits', 'rarely');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Before you go', 'sample-closing-path-b-aria.txt', 'How did you get here today?');
    await checkA11y(page, 'closing page');
    await typeIntoKey(page, fieldId('note-input'), 'path B closing note');
    await pressActionKey(page, 'submit');

    await expectScreen(
      page,
      'Thanks for the feedback',
      'sample-ending-aria.txt',
      'What would you like to see at a new stall?',
    );
    await checkA11y(page, 'ending screen');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      hidden: Record<string, string>;
    };
    await expectNoHorizontalScroll(page, 'ending screen with submission');
    expect(submission.hidden).toEqual({});
    expect(submission.answers).toEqual({
      transport: 'walk',
      visits: 'rarely',
      note: 'path B closing note',
    });
  });

  test('full path completes keyboard-only with shuffle, grid, agree and follow-up', async ({ page }) => {
    await loadDemo(page);
    await expectInitialScreen(page, 'Getting here');
    await checkA11y(page, 'about initial');

    await chooseOption(page, 'transport', 'bicycle');
    await chooseOption(page, 'visits', 'weekly');
    await pressActionKey(page, 'next');

    await expectScreen(
      page,
      'Shopping at the market',
      'sample-shopping-unanswered-aria.txt',
      'How did you get here today?',
    );
    await checkA11y(page, 'shopping page');
    await expectNoHorizontalScroll(page, 'shopping page');

    const bakeryId = await optionInputId(page, 'stalls', 'bakery');
    await toggleCheckboxKey(page, bakeryId);

    const varietyId = await gridInputId(page, 'ratings', 'variety', 'good');
    await chooseRadioKey(page, varietyId);
    const freshnessId = await gridInputId(page, 'ratings', 'freshness', 'ok');
    await chooseRadioKey(page, freshnessId);
    const pricesId = await gridInputId(page, 'ratings', 'prices', 'great');
    await chooseRadioKey(page, pricesId);

    await chooseRadioKey(page, fieldId('hours_fit-3'));
    await typeIntoKey(page, fieldId('shopping_note-input'), 'More shade');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Future visits', 'sample-return-path-c-aria.txt', 'Shopping at the market');
    await checkA11y(page, 'future visits page');
    await chooseOption(page, 'incentive', 'hours');
    await expect(page.locator(`[data-sv-id="followup"]`)).toBeVisible();
    await typeIntoKey(page, fieldId('followup-input'), 'Open until noon');
    await typeIntoKey(page, fieldId('final_note-input'), 'path C closing note');
    await pressActionKey(page, 'next');

    await expectScreen(
      page,
      'Before you go',
      'sample-closing-path-c-aria.txt',
      'What would most encourage you to return?',
    );
    await checkA11y(page, 'closing page');
    await pressActionKey(page, 'submit');

    await expectScreen(
      page,
      'Thanks for the feedback',
      'sample-ending-aria.txt',
      'What would you like to see at a new stall?',
    );
    await checkA11y(page, 'ending screen');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
    };
    await expectNoHorizontalScroll(page, 'ending screen with submission');
    expect(submission.answers).toEqual({
      transport: 'bicycle',
      visits: 'weekly',
      stalls: ['bakery'],
      ratings: { variety: 'good', freshness: 'ok', prices: 'great' },
      hours_fit: 3,
      shopping_note: 'More shade',
      incentive: 'hours',
      followup: 'Open until noon',
      final_note: 'path C closing note',
    });
  });

  test('Back returns to the previous screen keyboard-only with answers kept', async ({ page }) => {
    await loadDemo(page);
    await chooseOption(page, 'transport', 'car');
    await chooseOption(page, 'visits', 'weekly');
    await pressActionKey(page, 'next');
    await expectScreen(page, 'Shopping at the market', 'sample-shopping-unanswered-aria.txt');

    await pressActionKey(page, 'back');
    await expectScreen(page, 'Getting here', 'sample-about-back-aria.txt', 'Shopping at the market');
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toBeChecked();
    await expect(page.locator(`#${await optionInputId(page, 'visits', 'weekly')}`)).toBeChecked();

    await pressActionKey(page, 'next');
    await expectScreen(page, 'Shopping at the market', 'sample-shopping-unanswered-aria.txt');
    await expect(page.locator(`[data-sv-id="stalls"]`)).toBeVisible();
  });
  test('host-injected node inside the root is rebuilt away on the next state change', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadDemo(page);
    await page.evaluate(() => {
      const root = document.querySelector('.sv-root');
      if (!root) throw new Error('missing survey root');
      const foreign = document.createElement('p');
      foreign.id = 'foreign';
      foreign.textContent = 'host injected';
      root.prepend(foreign);
    });
    await expect(page.locator('#foreign')).toBeVisible();

    await chooseOption(page, 'transport', 'car');

    await expect(page.locator('#foreign')).toHaveCount(0);
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toBeChecked();
    expect(pageErrors).toEqual([]);
  });

  test('host same-tag replacement is rebuilt away through identity attributes', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadDemo(page);
    await page.evaluate(() => {
      const root = document.querySelector('.sv-root');
      const header = root?.querySelector('header.sv-header');
      if (!root || !header) throw new Error('missing survey header');
      const fake = document.createElement('header');
      fake.id = 'fake-header';
      fake.textContent = 'host header';
      header.replaceWith(fake);
    });
    await expect(page.locator('#fake-header')).toBeVisible();

    await chooseOption(page, 'transport', 'car');

    await expect(page.locator('#fake-header')).toHaveCount(0);
    await expect(page.locator('.sv-root > header.sv-header')).toBeVisible();
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toBeChecked();
    expect(pageErrors).toEqual([]);
  });
});

test.describe('errors and prefill', () => {
  test('missing required answers show a focused, linked error summary and accessible errors', async ({ page }) => {
    await loadDemo(page);
    await pressActionKey(page, 'next');

    const summary = page.locator('[data-sv-error-summary]');
    await expect(summary).toBeVisible();
    await expect(summary).toBeFocused();
    await expect(summary).toHaveAttribute('role', 'alert');
    await expect(summary.getByRole('link')).toHaveCount(2);
    await expect(summary).toContainText('There is a problem');
    await expect(summary.locator('a').nth(0)).toHaveText('How did you get here today?: Answer this question.');
    await expect(summary.locator('a').nth(1)).toHaveText(
      'Before today, how often did you visit this market?: Answer this question.',
    );
    await expect(page.locator(`[data-sv-id="transport"]`)).toHaveAttribute('data-sv-state', 'error');
    await expect(page.locator(`[data-sv-id="visits"]`)).toHaveAttribute('data-sv-state', 'error');
    await expect(page.locator(`#${fieldId('transport-error')}`)).toHaveText('Answer this question.');
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toHaveAttribute(
      'aria-describedby',
      fieldId('transport-error'),
    );
    await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: 'sample-errors-aria.txt' });
    await checkA11y(page, 'error summary state');
    await expectNoHorizontalScroll(page, 'error summary state');

    await pressSummaryLinkKey(page, 'Before today');
    const visitsFirst = page.locator(`#${await optionInputId(page, 'visits', 'weekly')}`);
    await expect(visitsFirst).toBeFocused();
    await expect(page).toHaveURL(/\/packages\/dom\/demo\/$/);

    await chooseOption(page, 'visits', 'monthly');
    await shiftTabUntil(
      page,
      (info) => info.type === 'radio' && info.name === `${prefix}-transport`,
      'radio group transport',
    );
    await chooseOption(page, 'transport', 'car');
    await expect(summary).toHaveCount(0);
    await pressActionKey(page, 'next');
    await expectScreen(page, 'Shopping at the market', 'sample-shopping-unanswered-aria.txt');
    await checkA11y(page, 'shopping page after error recovery');
  });

  test('prefill fills valid answers, marks them and reports invalid values', async ({ page }) => {
    const prefill = { transport: 'car', visits: 'not-an-option' };
    await loadDemo(page, `#prefill=${encodeURIComponent(JSON.stringify(prefill))}`);

    const transportQuestion = page.locator(`[data-sv-id="transport"]`);
    await expect(transportQuestion).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toBeChecked();
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toHaveAttribute(
      'data-sv-prefilled',
      'true',
    );
    await expect(page.locator(`[data-sv-notice="prefilled"]`)).toHaveText('1 answers were prefilled, please review');
    await expect(page.locator(`[data-sv-notice="prefill-rejected"]`)).toHaveText(
      '1 prefilled answer was invalid and ignored.',
    );
    await expect(page.locator(`#${fieldId('transport-prefilled')}`)).toHaveText('Prefilled — please review');
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toHaveAttribute(
      'aria-describedby',
      fieldId('transport-prefilled'),
    );
    await expect(page.locator(`[data-sv-id="visits"]`)).not.toHaveAttribute('data-sv-prefilled', 'true');
    await checkA11y(page, 'prefill notices state');
    await expectNoHorizontalScroll(page, 'prefill notices state');
  });

  test('prefill behind an unanswered gate appears once the gate shows it', async ({ page }) => {
    await loadDemo(page, `#prefill=${encodeURIComponent(JSON.stringify({ stalls: ['produce'] }))}`);
    await expect(page.locator(`[data-sv-notice="prefilled"]`)).toHaveText('1 answers were prefilled, please review');
    await expect(page.locator(`[data-sv-notice="prefill-rejected"]`)).toHaveCount(0);

    await chooseOption(page, 'transport', 'car');
    await chooseOption(page, 'visits', 'weekly');
    await pressActionKey(page, 'next');
    const stalls = page.locator(`[data-sv-id="stalls"]`);
    await expect(stalls).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(page.locator(`#${await optionInputId(page, 'stalls', 'produce')}`)).toBeChecked();
    await checkA11y(page, 'deferred prefill revealed');
    await expectNoHorizontalScroll(page, 'deferred prefill revealed');

    await pressActionKey(page, 'back');
    await chooseOption(page, 'visits', 'never');
    await pressActionKey(page, 'next');
    await expect(stalls).toHaveCount(0);
    await chooseOption(page, 'incentive', 'parking');
    await pressActionKey(page, 'next');
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      meta: { prefilled: Record<string, unknown> };
    };
    expect(submission.answers).toEqual({ transport: 'car', visits: 'never', incentive: 'parking' });
    expect(submission.meta.prefilled).toEqual({ stalls: ['produce'] });
  });
});

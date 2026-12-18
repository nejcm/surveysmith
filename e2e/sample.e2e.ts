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
    await expectInitialScreen(page, 'About you');
    await checkA11y(page, 'about initial');

    await chooseOption(page, 'role', 'developer');
    await chooseOption(page, 'usage', 'never');
    await typeIntoKey(page, fieldId('email-input'), 'never@example.com');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Decision making', 'sample-tools-path-a-aria.txt', 'Which role fits you best?');
    await checkA11y(page, 'tools page');
    await expectNoHorizontalScroll(page, 'tools page');

    await chooseOption(page, 'friction', 'setup');
    await typeIntoKey(page, fieldId('final_note-input'), 'team section was skipped');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Before you go', 'sample-closing-path-a-aria.txt', 'What slows tool adoption down most?');
    await checkA11y(page, 'closing page');
    await typeIntoKey(page, fieldId('note-input'), 'path A closing note');
    await pressActionKey(page, 'submit');

    await expectScreen(
      page,
      'Thanks for the feedback',
      'sample-ending-aria.txt',
      'Share a link to a tool you recommend',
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
      role: 'developer',
      usage: 'never',
      email: 'never@example.com',
      friction: 'setup',
      final_note: 'team section was skipped',
      note: 'path A closing note',
    });
    expect(submission.meta.outcome).toBe('complete');
    expect(submission.meta.prefilled).toEqual({});
  });

  test('jump taken path skips straight to the closing section keyboard-only', async ({ page }) => {
    await loadDemo(page);
    await expectInitialScreen(page, 'About you');
    await checkA11y(page, 'about initial');

    await chooseOption(page, 'role', 'lead');
    await chooseOption(page, 'usage', 'rarely');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Before you go', 'sample-closing-path-b-aria.txt', 'Which role fits you best?');
    await checkA11y(page, 'closing page');
    await typeIntoKey(page, fieldId('note-input'), 'path B closing note');
    await pressActionKey(page, 'submit');

    await expectScreen(
      page,
      'Thanks for the feedback',
      'sample-ending-aria.txt',
      'Share a link to a tool you recommend',
    );
    await checkA11y(page, 'ending screen');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      hidden: Record<string, string>;
    };
    await expectNoHorizontalScroll(page, 'ending screen with submission');
    expect(submission.hidden).toEqual({});
    expect(submission.answers).toEqual({
      role: 'lead',
      usage: 'rarely',
      note: 'path B closing note',
    });
  });

  test('full path completes keyboard-only with shuffle, grid, agree and follow-up', async ({ page }) => {
    await loadDemo(page);
    await expectInitialScreen(page, 'About you');
    await checkA11y(page, 'about initial');

    await chooseOption(page, 'role', 'manager');
    await chooseOption(page, 'usage', 'daily');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Your team workflow', 'sample-team-unanswered-aria.txt', 'Which role fits you best?');
    await checkA11y(page, 'team page');
    await expectNoHorizontalScroll(page, 'team page');

    const testingId = await optionInputId(page, 'workflow', 'testing');
    await toggleCheckboxKey(page, testingId);

    const speedId = await gridInputId(page, 'review', 'speed', 'good');
    await chooseRadioKey(page, speedId);
    const clarityId = await gridInputId(page, 'review', 'clarity', 'ok');
    await chooseRadioKey(page, clarityId);
    const reliabilityId = await gridInputId(page, 'review', 'reliability', 'great');
    await chooseRadioKey(page, reliabilityId);

    await chooseRadioKey(page, fieldId('explainable-3'));
    await typeIntoKey(page, fieldId('team_note-input'), 'More automation');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Decision making', 'sample-tools-path-c-aria.txt', 'Your team workflow');
    await checkA11y(page, 'tools page');
    await chooseOption(page, 'friction', 'trust');
    await expect(page.locator(`[data-sv-id="followup"]`)).toBeVisible();
    await typeIntoKey(page, fieldId('followup-input'), 'Faster setup');
    await typeIntoKey(page, fieldId('final_note-input'), 'path C closing note');
    await pressActionKey(page, 'next');

    await expectScreen(page, 'Before you go', 'sample-closing-path-c-aria.txt', 'What slows tool adoption down most?');
    await checkA11y(page, 'closing page');
    await pressActionKey(page, 'submit');

    await expectScreen(
      page,
      'Thanks for the feedback',
      'sample-ending-aria.txt',
      'Share a link to a tool you recommend',
    );
    await checkA11y(page, 'ending screen');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
    };
    await expectNoHorizontalScroll(page, 'ending screen with submission');
    expect(submission.answers).toEqual({
      role: 'manager',
      usage: 'daily',
      workflow: ['testing'],
      review: { speed: 'good', clarity: 'ok', reliability: 'great' },
      explainable: 3,
      team_note: 'More automation',
      friction: 'trust',
      followup: 'Faster setup',
      final_note: 'path C closing note',
    });
  });

  test('Back returns to the previous screen keyboard-only with answers kept', async ({ page }) => {
    await loadDemo(page);
    await chooseOption(page, 'role', 'developer');
    await chooseOption(page, 'usage', 'daily');
    await pressActionKey(page, 'next');
    await expectScreen(page, 'Your team workflow', 'sample-team-unanswered-aria.txt');

    await pressActionKey(page, 'back');
    await expectScreen(page, 'About you', 'sample-about-back-aria.txt', 'Your team workflow');
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toBeChecked();
    await expect(page.locator(`#${await optionInputId(page, 'usage', 'daily')}`)).toBeChecked();

    await pressActionKey(page, 'next');
    await expectScreen(page, 'Your team workflow', 'sample-team-unanswered-aria.txt');
    await expect(page.locator(`[data-sv-id="workflow"]`)).toBeVisible();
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

    await chooseOption(page, 'role', 'developer');

    await expect(page.locator('#foreign')).toHaveCount(0);
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toBeChecked();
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

    await chooseOption(page, 'role', 'developer');

    await expect(page.locator('#fake-header')).toHaveCount(0);
    await expect(page.locator('.sv-root > header.sv-header')).toBeVisible();
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toBeChecked();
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
    await expect(summary.locator('a').nth(0)).toHaveText('Which role fits you best?: Answer this question.');
    await expect(summary.locator('a').nth(1)).toHaveText(
      'How often do you evaluate new developer tools?: Answer this question.',
    );
    await expect(page.locator(`[data-sv-id="role"]`)).toHaveAttribute('data-sv-state', 'error');
    await expect(page.locator(`[data-sv-id="usage"]`)).toHaveAttribute('data-sv-state', 'error');
    await expect(page.locator(`#${fieldId('role-error')}`)).toHaveText('Answer this question.');
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toHaveAttribute(
      'aria-describedby',
      fieldId('role-error'),
    );
    await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: 'sample-errors-aria.txt' });
    await checkA11y(page, 'error summary state');
    await expectNoHorizontalScroll(page, 'error summary state');

    await pressSummaryLinkKey(page, 'How often');
    const usageFirst = page.locator(`#${await optionInputId(page, 'usage', 'daily')}`);
    await expect(usageFirst).toBeFocused();
    await expect(page).toHaveURL(/\/packages\/dom\/demo\/$/);

    await chooseOption(page, 'usage', 'weekly');
    await shiftTabUntil(page, (info) => info.type === 'radio' && info.name === `${prefix}-role`, 'radio group role');
    await chooseOption(page, 'role', 'developer');
    await expect(summary).toHaveCount(0);
    await pressActionKey(page, 'next');
    await expectScreen(page, 'Your team workflow', 'sample-team-unanswered-aria.txt');
    await checkA11y(page, 'team page after error recovery');
  });

  test('prefill fills valid answers, marks them and reports invalid values', async ({ page }) => {
    const prefill = { role: 'developer', usage: 'not-an-option' };
    await loadDemo(page, `#prefill=${encodeURIComponent(JSON.stringify(prefill))}`);

    const roleQuestion = page.locator(`[data-sv-id="role"]`);
    await expect(roleQuestion).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toBeChecked();
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toHaveAttribute(
      'data-sv-prefilled',
      'true',
    );
    await expect(page.locator(`[data-sv-notice="prefilled"]`)).toHaveText('1 answers were prefilled, please review');
    await expect(page.locator(`[data-sv-notice="prefill-rejected"]`)).toHaveText(
      '1 prefilled answer was invalid and ignored.',
    );
    await expect(page.locator(`#${fieldId('role-prefilled')}`)).toHaveText('Prefilled — please review');
    await expect(page.locator(`#${await optionInputId(page, 'role', 'developer')}`)).toHaveAttribute(
      'aria-describedby',
      fieldId('role-prefilled'),
    );
    await expect(page.locator(`[data-sv-id="usage"]`)).not.toHaveAttribute('data-sv-prefilled', 'true');
    await checkA11y(page, 'prefill notices state');
    await expectNoHorizontalScroll(page, 'prefill notices state');
  });
});

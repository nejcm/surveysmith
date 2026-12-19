import { expect, test, type Page } from '@playwright/test';
import {
  checkA11y,
  chooseRadioKey,
  expectNoHorizontalScroll,
  optionInputId,
  pressActionKey,
  tabUntil,
  typeIntoKey,
  waitForSubmission,
} from './helpers';

const prefix = 'sv-types-8a';

async function loadFixture(page: Page, defPath: string, fragment = ''): Promise<void> {
  await page.goto(`/e2e/harness.html?def=${encodeURIComponent(defPath)}${fragment}`);
  await page.waitForFunction(() => (globalThis as unknown as Record<string, unknown>).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(
    () => (globalThis as unknown as Record<string, unknown>).surveysmithE2eMountError ?? null,
  );
  expect(mountError).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

async function loadTypes(page: Page, fragment = ''): Promise<void> {
  await loadFixture(page, 'fixtures/valid/types-8a.yaml', fragment);
}

async function chooseSelectOption(page: Page, id: string, label: string): Promise<void> {
  await tabUntil(page, (info) => info.tag === 'select' && info.id === id, `select ${id}`);
  await page.locator(`#${id}`).selectOption({ label });
}

test.describe('phase 8a types', () => {
  test('renders, validates, completes and submits with no-answer slider omitted', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadTypes(page);
    expect(pageErrors).toEqual([]);
    await checkA11y(page, '8a initial');
    await expectNoHorizontalScroll(page, '8a initial');

    const slider = page.locator(`#${prefix}-satisfaction-input`);
    const sliderNone = page.locator(`#${prefix}-satisfaction-none`);
    await expect(slider).toHaveAttribute('type', 'range');
    await expect(slider).toHaveAttribute('aria-valuetext', 'No answer');
    await expect(page.locator(`#${prefix}-satisfaction-value`)).toHaveText('No answer');
    await expect(sliderNone).toBeChecked();

    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(5);
    await checkA11y(page, '8a required errors');
    await expectNoHorizontalScroll(page, '8a required errors');

    await chooseSelectOption(page, `${prefix}-country-input`, 'Slovenia');
    await typeIntoKey(page, `${prefix}-age-input`, '42');
    await chooseRadioKey(page, await optionInputId(page, 'subscribed', 'true'));
    await page.locator(`#${prefix}-visited-input`).fill('2024-02-29');
    await tabUntil(
      page,
      (info) => info.type === 'checkbox' && info.id === `${prefix}-satisfaction-none`,
      'slider no-answer checkbox',
    );
    await page.keyboard.press('Space');
    await expect(slider).toBeEnabled();
    await expect(slider).not.toHaveAttribute('aria-valuetext', 'No answer');
    await page.keyboard.press('Shift+Tab');
    await expect(slider).toBeFocused();
    await page.keyboard.press('ArrowRight');
    const currentValue = await slider.inputValue();
    expect(Number(currentValue)).toBeGreaterThanOrEqual(5);
    await expect(slider).toHaveAttribute('aria-valuetext', currentValue);
    await expect(page.locator(`#${prefix}-satisfaction-value`)).toHaveText(currentValue);

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Phase 8a question types');
    await expect(page.locator(`#${prefix}-followup_score-none`)).toBeChecked();
    await checkA11y(page, '8a followup');
    await expectNoHorizontalScroll(page, '8a followup');
    await pressActionKey(page, 'submit');

    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      meta: { outcome: string };
    };
    expect(submission.meta.outcome).toBe('complete');
    expect(submission.answers).toEqual({
      country: 'si',
      age: 42,
      subscribed: true,
      visited: '2024-02-29',
      satisfaction: Number(currentValue),
    });
    expect(submission.answers).not.toHaveProperty('followup_score');
  });

  test('prefills values, marks controls and reports invalid answers', async ({ page }) => {
    const payload = encodeURIComponent(
      JSON.stringify({
        country: 'de',
        age: 30,
        subscribed: true,
        visited: '2024-02-29',
        satisfaction: 50,
        followup_score: 3,
        bad: 'ignored',
      }),
    );
    await loadTypes(page, `#prefill=${payload}`);
    await checkA11y(page, '8a prefilled');
    await expect(page.locator('[data-sv-notice="prefilled"]')).toContainText('6 answers were prefilled');
    await expect(page.locator('[data-sv-notice="prefill-rejected"]')).toContainText('1 prefilled answer was invalid');
    await expect(page.locator(`#${prefix}-country-input`)).toHaveValue('de');
    await expect(page.locator(`#${prefix}-age-input`)).toHaveValue('30');
    await expect(page.locator(`#${prefix}-subscribed-opt-0`)).toBeChecked();
    await expect(page.locator(`#${prefix}-visited-input`)).toHaveValue('2024-02-29');
    await expect(page.locator(`#${prefix}-satisfaction-input`)).toHaveValue('50');
    await expect(page.locator(`#${prefix}-satisfaction-value`)).toHaveText('50');
    await expect(page.locator(`[data-sv-id="satisfaction"]`)).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(page.locator(`#${prefix}-satisfaction-input`)).toHaveAttribute('data-sv-prefilled', 'true');
  });
});

test.describe('phase 8a input validity and accessibility fixes', () => {
  test('optional number badInput surfaces an error, blocks submit and recovers', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    const input = page.locator('#sv-input-validity-opt_num-input');
    await input.focus();
    await page.keyboard.type('1e');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toContainText('Optional number: Enter a valid answer.');
    await expect(page.locator('#submission')).toBeHidden();
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await checkA11y(page, 'optional number badInput');

    await input.fill('5');
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({ opt_num: 5, req_num: 7, req_date: '2024-02-29' });
  });

  test('optional number badInput in Firefox with decimal comma and letters is not dropped', async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith('firefox'), 'Firefox permissive number text typing');
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    const input = page.locator('#sv-input-validity-opt_num-input');
    for (const badText of ['1,5', 'abc']) {
      await input.fill('');
      await input.focus();
      await page.keyboard.type(badText);
      expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
      await pressActionKey(page, 'submit');
      await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
      await expect(page.locator('a.sv-error-summary-link')).toContainText('Optional number: Enter a valid answer.');
    }
  });

  test('optional date badInput surfaces an error, blocks submit and recovers', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    const input = page.locator('#sv-input-validity-opt_date-input');
    await input.focus();
    await page.keyboard.type('02');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toContainText(
      'Optional date: Enter a real date in YYYY-MM-DD format.',
    );
    await expect(page.locator('#submission')).toBeHidden();
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await expect(input).toHaveAttribute('aria-invalid', 'true');
    await checkA11y(page, 'optional date badInput');

    await input.fill('2024-02-29');
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({
      opt_date: '2024-02-29',
      req_num: 7,
      req_date: '2024-02-29',
    });
  });

  test('required number and date badInput report invalid answers rather than missing-required', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const number = page.locator('#sv-input-validity-req_num-input');
    await number.focus();
    await page.keyboard.type('1e');
    const date = page.locator('#sv-input-validity-req_date-input');
    await date.focus();
    await page.keyboard.type('02');
    expect(await number.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    expect(await date.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toContainText('Required number: Enter a valid answer.');
    await expect(links.nth(1)).toContainText('Required date: Enter a real date in YYYY-MM-DD format.');
    await expect(page.locator('[data-sv-error-summary]')).not.toContainText('Answer this question.');
    await checkA11y(page, 'required badInput');
  });

  test('number inputs have step any, inputmode, accept decimals and ignore wheel while focused', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const optional = page.locator('#sv-input-validity-opt_num-input');
    const required = page.locator('#sv-input-validity-req_num-input');
    const decimal = page.locator('#sv-input-validity-decimal_num-input');
    const wheel = page.locator('#sv-input-validity-wheel_num-input');
    await expect(optional).toHaveAttribute('step', 'any');
    await expect(optional).toHaveAttribute('inputmode', 'decimal');
    await expect(required).toHaveAttribute('step', '1');
    await expect(required).toHaveAttribute('inputmode', 'numeric');
    await expect(decimal).toHaveAttribute('step', 'any');
    await expect(decimal).toHaveAttribute('inputmode', 'decimal');

    await decimal.fill('2.5');
    const decimalState = await decimal.evaluate((element) => {
      const input = element as HTMLInputElement;
      return { value: input.value, stepMismatch: input.validity.stepMismatch, invalid: input.matches(':invalid') };
    });
    expect(decimalState).toEqual({ value: '2.5', stepMismatch: false, invalid: false });

    await wheel.fill('42');
    await wheel.focus();
    const box = await wheel.boundingBox();
    if (!box) throw new Error('missing wheel input box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, -120);
    await expect(wheel).toHaveValue('42');
  });

  test('slider has no required attribute on range and names the no-answer checkbox with its question', async ({
    page,
  }) => {
    await loadTypes(page);
    const range = page.locator(`#${prefix}-satisfaction-input`);
    expect(await range.getAttribute('required')).toBeNull();
    const none = page.locator(`#${prefix}-satisfaction-none`);
    await expect(none).toHaveAccessibleName(/No answer.*Satisfaction/);
    await checkA11y(page, 'slider question context');
    await expect(page.locator('[data-sv-id="satisfaction"]')).toMatchAriaSnapshot(`
      - text: Satisfaction (required)
      - slider "Satisfaction (required)": "0"
      - status: No answer
      - checkbox "No answer Satisfaction (required)" [checked]
      - text: No answer
    `);
  });
});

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

    await input.focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await input.fill('5');
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({ opt_num: 5, req_num: 7, req_date: '2024-02-29' });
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

    await page.evaluate(() => {
      document.body.style.paddingBottom = '1200px';
      window.scrollTo(0, 0);
    });
    await wheel.fill('42');
    await wheel.focus();
    const box = await wheel.boundingBox();
    if (!box) throw new Error('missing wheel input box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 200);
    await expect(wheel).toHaveValue('42');
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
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

test.describe('phase 8a review round 2 regressions', () => {
  test('keyboard navigation on date inputs does not clear errors or duplicate updates', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    await expect(page.locator('.sv-error')).toHaveCount(2);

    const number = page.locator('#sv-input-validity-req_num-input');
    const date = page.locator('#sv-input-validity-req_date-input');
    await number.focus();
    await page.keyboard.press('Tab');
    await expect(date).toBeFocused();
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    await expect(page.locator('.sv-error')).toHaveCount(2);
    await expect(date).toHaveAttribute('aria-invalid', 'true');
    await expect(date).toHaveAttribute('aria-describedby', /sv-input-validity-req_date-error/);

    const dateLink = page.locator('a.sv-error-summary-link').nth(1);
    await dateLink.focus();
    await page.keyboard.press('Enter');
    await expect(date).toBeFocused();
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    await expect(page.locator('.sv-error')).toHaveCount(2);

    await page.keyboard.press('Shift');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(1);
    await expect(page.locator('.sv-error')).toHaveCount(2);

    await page.evaluate(() => {
      (globalThis as unknown as { updates: number }).updates = 0;
      (globalThis as unknown as { survey: { subscribe(listener: () => void): void } }).survey.subscribe(() => {
        (globalThis as unknown as { updates: number }).updates += 1;
      });
    });
    const target = page.locator('#sv-input-validity-req_date-input');
    await target.evaluate((element) => {
      const input = element as HTMLInputElement;
      input.value = '2024-02-29';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', bubbles: true }));
    });
    expect(await page.evaluate(() => (globalThis as unknown as { updates: number }).updates)).toBe(1);
  });

  test('bad input is DOM-local and does not leak across Back/Next', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-cycles.json');
    await page.evaluate(() => {
      const root = globalThis as unknown as {
        committed: Array<{ id: string; value: unknown }>;
        survey: { on(event: string, listener: (event: { id: string; value: unknown }) => void): void };
      };
      root.committed = [];
      root.survey.on('answer-committed', (event) => root.committed.push(event));
    });
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const number = page.locator('#sv-input-cycles-opt_num-input');
    const date = page.locator('#sv-input-cycles-opt_date-input');
    await number.focus();
    await page.keyboard.type('1e');
    await date.focus();
    await page.keyboard.type('02');
    expect(await number.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    expect(await date.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    const badState = await page.evaluate(
      () =>
        (globalThis as unknown as { survey: { getState(): { answers: Record<string, unknown> } } }).survey.getState()
          .answers,
    );
    expect(badState).not.toHaveProperty('opt_num');
    expect(badState).not.toHaveProperty('opt_date');

    await pressActionKey(page, 'back');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page one');
    const committed = await page.evaluate(
      () => (globalThis as unknown as { committed: Array<{ id: string; value: unknown }> }).committed,
    );
    expect(JSON.stringify(committed)).not.toContain('invalid');
    expect(JSON.stringify(committed)).not.toContain('\u0000');

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    await expect(number).toHaveValue('');
    await expect(date).toHaveValue('');
    expect(await number.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    expect(await date.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).not.toHaveProperty('opt_num');
    expect(submission.answers).not.toHaveProperty('opt_date');
  });

  test('bad input does not persist across visibleIf hide and show', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-cycles.json');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const toggleYes = await optionInputId(page, 'toggle', 'true');
    const toggleNo = await optionInputId(page, 'toggle', 'false');
    await chooseRadioKey(page, toggleYes);
    const condNumber = page.locator('#sv-input-cycles-cond_num-input');
    const condDate = page.locator('#sv-input-cycles-cond_date-input');
    await expect(condNumber).toBeVisible();
    await expect(condDate).toBeVisible();

    await condNumber.focus();
    await page.keyboard.type('1e');
    await condDate.focus();
    await page.keyboard.type('02');
    expect(await condNumber.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    expect(await condDate.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    await page.locator(`#${toggleNo}`).focus();
    await page.keyboard.press('Space');
    await expect(condNumber).toHaveCount(0);
    await expect(condDate).toHaveCount(0);
    await page.locator(`#${toggleYes}`).focus();
    await page.keyboard.press('Space');
    const shownNumber = page.locator('#sv-input-cycles-cond_num-input');
    const shownDate = page.locator('#sv-input-cycles-cond_date-input');
    await expect(shownNumber).toHaveValue('');
    await expect(shownDate).toHaveValue('');
    expect(await shownNumber.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    expect(await shownDate.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    const answers = await page.evaluate(
      () =>
        (globalThis as unknown as { survey: { getState(): { answers: Record<string, unknown> } } }).survey.getState()
          .answers,
    );
    expect(answers).not.toHaveProperty('cond_num');
    expect(answers).not.toHaveProperty('cond_date');
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({ toggle: true });
  });

  test('programmatic setAnswer replaces a blurred bad input', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const input = page.locator('#sv-input-validity-opt_num-input');
    await input.focus();
    await page.keyboard.type('1e');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await input.blur();
    await page.evaluate(() => {
      (globalThis as unknown as { survey: { setAnswer(id: string, value: unknown): void } }).survey.setAnswer(
        'opt_num',
        42,
      );
    });
    await expect(input).toHaveValue('42');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({ opt_num: 42, req_num: 7, req_date: '2024-02-29' });
  });
});

test.describe('phase 8a review round 3 regressions', () => {
  test('second partial date entry after Back/Next still reports an error', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-required-cycles.json');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const optional = page.locator('#sv-input-required-cycles-opt_date-input');
    await optional.focus();
    await page.keyboard.type('02');
    expect(await optional.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await pressActionKey(page, 'back');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page one');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const remounted = page.locator('#sv-input-required-cycles-opt_date-input');
    await expect(remounted).toHaveValue('');
    await remounted.focus();
    await page.keyboard.type('02');
    expect(await remounted.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await page.locator('#sv-input-required-cycles-req_date-input').fill('2024-02-29');
    await pressActionKey(page, 'submit');
    await expect(page.locator('#submission')).toBeHidden();
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(1);
    await expect(links).toContainText('Optional date: Enter a real date in YYYY-MM-DD format.');
    await expect(remounted).toHaveAttribute('aria-invalid', 'true');
  });

  test('second required partial date entry after Back/Next reports invalid-date', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-required-cycles.json');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const required = page.locator('#sv-input-required-cycles-req_date-input');
    await required.focus();
    await page.keyboard.type('02');
    await pressActionKey(page, 'back');
    await pressActionKey(page, 'next');
    const remounted = page.locator('#sv-input-required-cycles-req_date-input');
    await remounted.focus();
    await page.keyboard.type('02');
    expect(await remounted.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await pressActionKey(page, 'submit');
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(1);
    await expect(links).toContainText('Required date: Enter a real date in YYYY-MM-DD format.');
    await expect(page.locator('[data-sv-error-summary]')).not.toContainText('Answer this question.');
  });

  test('second partial date entry after visibleIf hide/show reports errors for optional and required dates', async ({
    page,
  }) => {
    await loadFixture(page, 'e2e/fixtures/input-required-cycles.json');
    await pressActionKey(page, 'next');
    const toggleYes = await optionInputId(page, 'toggle', 'true');
    const toggleNo = await optionInputId(page, 'toggle', 'false');
    await page.locator(`#${toggleYes}`).focus();
    await page.keyboard.press('Space');
    const condOptional = page.locator('#sv-input-required-cycles-cond_opt_date-input');
    const condRequired = page.locator('#sv-input-required-cycles-cond_req_date-input');
    await condOptional.focus();
    await page.keyboard.type('02');
    await condRequired.focus();
    await page.keyboard.type('02');
    await page.locator(`#${toggleNo}`).focus();
    await page.keyboard.press('Space');
    await expect(condOptional).toHaveCount(0);
    await expect(condRequired).toHaveCount(0);
    await page.locator(`#${toggleYes}`).focus();
    await page.keyboard.press('Space');
    const shownOptional = page.locator('#sv-input-required-cycles-cond_opt_date-input');
    const shownRequired = page.locator('#sv-input-required-cycles-cond_req_date-input');
    await shownOptional.focus();
    await page.keyboard.type('02');
    await shownRequired.focus();
    await page.keyboard.type('02');
    expect(await shownOptional.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    expect(await shownRequired.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await page.locator('#sv-input-required-cycles-req_date-input').fill('2024-02-29');
    await pressActionKey(page, 'submit');
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toContainText('Conditional optional date: Enter a real date in YYYY-MM-DD format.');
    await expect(links.nth(1)).toContainText('Conditional required date: Enter a real date in YYYY-MM-DD format.');
    await expect(page.locator('[data-sv-error-summary]')).not.toContainText('Answer this question.');
  });

  test('Enter on an error-summary link targeting a local badInput date keeps the error', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    const optionalDate = page.locator('#sv-input-validity-opt_date-input');
    await optionalDate.focus();
    await page.keyboard.type('02');
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    const link = page.locator('a.sv-error-summary-link');
    await expect(link).toHaveCount(1);
    await expect(link).toContainText('Optional date: Enter a real date in YYYY-MM-DD format.');
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(optionalDate).toBeFocused();
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
    await expect(page.locator('.sv-error')).toHaveCount(1);
    await expect(optionalDate).toHaveAttribute('aria-invalid', 'true');
  });

  test('badInput submit reports sibling missing-required and out-of-range errors together', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const optionalNumber = page.locator('#sv-input-validity-opt_num-input');
    await optionalNumber.focus();
    await page.keyboard.type('1e');
    expect(await optionalNumber.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(3);
    await expect(links.nth(0)).toContainText('Optional number: Enter a valid answer.');
    await expect(links.nth(1)).toContainText('Required number: Answer this question.');
    await expect(links.nth(2)).toContainText('Required date: Answer this question.');
    await expect(page.locator('.sv-error')).toHaveCount(3);
    await expect(optionalNumber).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#sv-input-validity-req_num-input')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#sv-input-validity-req_date-input')).toHaveAttribute('aria-invalid', 'true');

    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('.sv-error')).toHaveCount(0);
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    await expect(page.locator('a.sv-error-summary-link').nth(0)).toContainText(
      'Optional number: Enter a valid answer.',
    );
    await expect(page.locator('a.sv-error-summary-link').nth(1)).toContainText('Required date: Answer this question.');

    await page.locator('#sv-input-validity-req_num-input').fill('999');
    await pressActionKey(page, 'submit');
    const mixed = page.locator('a.sv-error-summary-link');
    await expect(mixed).toHaveCount(3);
    await expect(mixed.nth(0)).toContainText('Optional number: Enter a valid answer.');
    await expect(mixed.nth(1)).toContainText('Required number: Choose a value in the allowed range.');
    await expect(mixed.nth(2)).toContainText('Required date: Answer this question.');
    await expect(page.locator('.sv-error')).toHaveCount(3);
    await checkA11y(page, 'mixed badInput and core errors');
  });
});

test.describe('phase 8a review round 4 regressions', () => {
  test('mixed local errors do not leak across Back/Next', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-required-cycles.json');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const optional = page.locator('#sv-input-required-cycles-opt_date-input');
    await optional.focus();
    await page.keyboard.type('02');
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    await expect(page.locator('.sv-error')).toHaveCount(2);
    await pressActionKey(page, 'back');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page one');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('.sv-error')).toHaveCount(0);
    await expect(page.locator('[aria-invalid="true"]')).toHaveCount(0);
  });

  test('editing a partial date after a previous Submit clears errors and does not snap back', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    const requiredDate = page.locator('#sv-input-validity-req_date-input');
    await requiredDate.focus();
    await page.keyboard.type('02');
    expect(await requiredDate.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('.sv-error')).toHaveCount(0);

    await pressActionKey(page, 'submit');
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toContainText('Required number: Answer this question.');
    await expect(links.nth(1)).toContainText('Required date: Enter a real date in YYYY-MM-DD format.');

    await requiredDate.focus();
    for (let index = 0; index < 4; index += 1) {
      if (!(await requiredDate.evaluate((element) => (element as HTMLInputElement).validity.badInput))) break;
      await page.keyboard.press('Backspace');
    }
    expect(await requiredDate.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('.sv-error')).toHaveCount(0);
    await expect(requiredDate).not.toHaveAttribute('aria-invalid', 'true');
  });

  test('editing a bad number after a previous Submit clears all errors and sibling errors do not remain', async ({
    page,
  }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(2);
    const optionalNumber = page.locator('#sv-input-validity-opt_num-input');
    await optionalNumber.focus();
    await page.keyboard.type('e');
    expect(await optionalNumber.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);

    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(3);
    await optionalNumber.focus();
    await page.keyboard.press('Backspace');
    expect(await optionalNumber.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('.sv-error')).toHaveCount(0);
  });

  test('bad-to-still-bad edit clears all errors uniformly', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const optionalNumber = page.locator('#sv-input-validity-opt_num-input');
    await optionalNumber.focus();
    await page.keyboard.type('1e');
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(3);
    await expect(page.locator('.sv-error')).toHaveCount(3);
    await optionalNumber.focus();
    await page.keyboard.type('+');
    expect(await optionalNumber.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('.sv-error')).toHaveCount(0);
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(3);
  });

  test('mixed badInput and step-mismatch report both errors', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const optionalNumber = page.locator('#sv-input-validity-opt_num-input');
    await optionalNumber.focus();
    await page.keyboard.type('1e');
    await page.locator('#sv-input-validity-req_num-input').fill('2.5');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    await pressActionKey(page, 'submit');
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(2);
    await expect(links.nth(0)).toContainText('Optional number: Enter a valid answer.');
    await expect(links.nth(1)).toContainText('Required number: Choose a value on an allowed step.');
    await expect(page.locator('.sv-error')).toHaveCount(2);
    await expect(optionalNumber).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#sv-input-validity-req_num-input')).toHaveAttribute('aria-invalid', 'true');
    await checkA11y(page, 'mixed badInput and step error');
  });

  test('focused programmatic setAnswer replaces bad input and submits on one click', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');
    const input = page.locator('#sv-input-validity-opt_num-input');
    await input.focus();
    await page.keyboard.type('1e');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);
    await page.evaluate(() => {
      (globalThis as unknown as { survey: { setAnswer(id: string, value: unknown): void } }).survey.setAnswer(
        'opt_num',
        42,
      );
    });
    await expect(input).toHaveValue('42');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    await page.locator('button[data-sv-action="submit"]').click();
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({ opt_num: 42, req_num: 7, req_date: '2024-02-29' });
  });
});

test.describe('phase 9b review regressions', () => {
  test('editing a focused decimal number preserves the live value', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const input = page.locator('#sv-input-validity-decimal_num-input');
    await input.focus();
    await page.keyboard.type('2.05');
    await expect(input).toHaveValue('2.05');
    await page.keyboard.press('Backspace');
    await expect(input).toHaveValue('2.0');
    await page.keyboard.type('7');
    await expect(input).toHaveValue('2.07');
  });

  test('external survey.back during badInput errors focuses the previous page heading', async ({ page }) => {
    await loadFixture(page, 'e2e/fixtures/input-required-cycles.json');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page two');
    const optionalDate = page.locator('#sv-input-required-cycles-opt_date-input');
    await optionalDate.focus();
    await page.keyboard.type('02');
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await page.evaluate(() => {
      (globalThis as unknown as { survey: { back(): void } }).survey.back();
    });
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Page one');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
  });

  test('external survey.next after editing a bad-input number focuses the error summary', async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.includes('-react-'), 'React fixture only');
    await loadFixture(page, 'e2e/fixtures/input-validity.json');
    const optionalNumber = page.locator('#sv-input-validity-opt_num-input');
    await optionalNumber.focus();
    await page.keyboard.type('1e');
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(3);
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await page.evaluate(() => {
      (globalThis as unknown as { survey: { next(): void } }).survey.next();
    });
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(1);
    await expect(links).toContainText('Required date: Answer this question.');
  });
});

import { expect, test, type Page } from '@playwright/test';
import {
  checkA11y,
  chooseRadioKey,
  expectNoHorizontalScroll,
  gridInputId,
  optionInputId,
  pressActionKey,
  toggleCheckboxKey,
  typeIntoKey,
  waitForSubmission,
} from './helpers';

type PageDiagnostics = {
  errors: string[];
};

async function collectDiagnostics(page: Page): Promise<PageDiagnostics> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') errors.push(message.text());
  });
  return { errors };
}

async function waitForReactSurvey(page: Page): Promise<void> {
  await page.waitForFunction(() => (globalThis as unknown as Record<string, unknown>).surveysmithReactMounted === true);
  await expect(page.locator('.sv-root')).toBeVisible();
}

test('hydrates server markup without warnings, then runs errors and navigation', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  await page.goto('/packages/react/demo/?ssr=1');
  await waitForReactSurvey(page);
  expect(diagnostics.errors).toEqual([]);

  await page.locator('button[data-sv-action="next"]').click();
  const summary = page.locator('[data-sv-error-summary]');
  await expect(summary).toBeFocused();
  const links = page.locator('a.sv-error-summary-link');
  await expect(links).toHaveCount(2);
  await expect(links.first()).toHaveAttribute('href', '#sv-sample-survey-transport-opt-0');
  await expect(page.locator('#sv-sample-survey-transport-opt-0')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#sv-sample-survey-transport-opt-0')).toHaveAttribute(
    'aria-describedby',
    'sv-sample-survey-transport-error',
  );
  expect(diagnostics.errors).toEqual([]);

  await page.locator('#sv-sample-survey-transport-opt-0').check();
  await page.locator('#sv-sample-survey-visits-opt-0').check();
  await page.locator('button[data-sv-action="next"]').click();
  await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
  await expect(page.locator('[data-sv-page-heading]')).toHaveText('Shopping at the market');
  expect(diagnostics.errors).toEqual([]);
});

test('applies location prefill after hydration without mismatches', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  const payload = encodeURIComponent(JSON.stringify({ transport: 'car' }));
  await page.goto(`/packages/react/demo/?ssr=1&case=prefill#prefill=${payload}`);
  await waitForReactSurvey(page);
  await expect(page.locator('[data-sv-notice="prefilled"]')).toContainText('1 answers were prefilled');
  await expect(page.locator('#sv-sample-survey-transport-opt-0')).toBeChecked();
  await expect(page.locator('[data-sv-id="transport"]')).toHaveAttribute('data-sv-prefilled', 'true');
  expect(diagnostics.errors).toEqual([]);
});

test('hydrates the remaining question types without warnings', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  await page.goto('/packages/react/demo/?ssr=1&def=fixtures/valid/types-8a.yaml');
  await waitForReactSurvey(page);
  await expect(page.locator('#sv-types-8a-country-input')).toHaveValue('');
  await expect(page.locator('#sv-types-8a-age-input')).toHaveValue('');
  await expect(page.locator('#sv-types-8a-satisfaction-none')).toBeChecked();
  expect(diagnostics.errors).toEqual([]);

  await page.goto('/packages/react/demo/?ssr=1&def=fixtures/valid/types-8b.yaml');
  await waitForReactSurvey(page);
  await expect(page.locator('#sv-types-8b-recommend-opt-0')).not.toBeChecked();
  await expect(page.locator('#sv-types-8b-priorities-opt-0-down')).toBeVisible();
  expect(diagnostics.errors).toEqual([]);
});

test('a custom control hydrates and submits once in StrictMode', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  await page.goto('/packages/react/demo/?ssr=1&case=custom');
  await waitForReactSurvey(page);
  const tag = page.getByRole('textbox', { name: 'Tag' });
  await expect(tag).toHaveValue('#ok');
  await tag.fill('invalid');
  const submit = page.getByRole('button', { name: 'Submit' });
  await submit.click();
  await expect(page.getByRole('link', { name: 'Tag: Use #ok' })).toBeVisible();
  await tag.fill('#ok');
  await submit.click();
  await expect(page.locator('#submission')).toContainText('"tag": "#ok"');
  expect(
    await page.evaluate(() => (globalThis as unknown as Record<string, unknown>).surveysmithReactSubmitCount),
  ).toBe(1);
  expect(diagnostics.errors).toEqual([]);
});

test('StrictMode fires navigation and submit once', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  await page.goto('/packages/react/demo/?def=e2e/fixtures/react-smoke.json');
  await waitForReactSurvey(page);
  expect(diagnostics.errors).toEqual([]);

  await page.locator('button[data-sv-action="next"]').click();
  await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
  await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
  await expect(page.locator('#sv-react-smoke-q1-opt-0')).toHaveAttribute('aria-invalid', 'true');

  await page.locator('#sv-react-smoke-q1-opt-0').check();
  await page.locator('button[data-sv-action="next"]').click();
  await expect(page.locator('[data-sv-id="q1"]')).toHaveCount(0);
  await expect(page.locator('[data-sv-id="q2"]')).toBeVisible();

  await page.locator('#sv-react-smoke-q2-input').fill('hello');
  await page.locator('button[data-sv-action="submit"]').click();
  await expect(page.locator('#submission')).toBeVisible();
  await expect(page.locator('#submission')).toContainText('"q2": "hello"');
  expect(
    await page.evaluate(
      () => (globalThis as unknown as { surveysmithReactSubmitCount?: number }).surveysmithReactSubmitCount,
    ),
  ).toBe(1);
  expect(diagnostics.errors).toEqual([]);
});

test('omits untouched optional answers, drops hidden answers and sends query hidden fields', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  await page.goto('/packages/react/demo/?def=e2e/fixtures/react-validation.json&src=b');
  await waitForReactSurvey(page);
  await expect(page.locator('[data-sv-page-heading]')).toHaveText('One');

  await page.locator('#sv-react-validation-branch-opt-0').check();
  await page.locator('button[data-sv-action="next"]').click();
  await expect(page.locator('[data-sv-page-heading]')).toHaveText('Two');

  await page.locator('#sv-react-validation-followup-input').fill('secret');
  await page.locator('button[data-sv-action="back"]').click();
  await expect(page.locator('[data-sv-page-heading]')).toHaveText('One');
  await page.locator('#sv-react-validation-branch-opt-1').check();
  await page.locator('button[data-sv-action="submit"]').click();

  await expect(page.locator('#submission')).toBeVisible();
  const submission = (await page
    .locator('#submission')
    .evaluate((element) => JSON.parse(element.textContent ?? ''))) as {
    answers: Record<string, unknown>;
    hidden: Record<string, string>;
    meta: { outcome: string };
  };
  expect(submission.answers).toEqual({ branch: 'no' });
  expect(submission.answers).not.toHaveProperty('optional_note');
  expect(submission.answers).not.toHaveProperty('followup');
  expect(submission.hidden).toEqual({ src: 'b' });
  expect(submission.meta.outcome).toBe('complete');
  expect(diagnostics.errors).toEqual([]);
});

async function waitForProbe(page: Page): Promise<void> {
  await page.waitForFunction(() => (globalThis as unknown as Record<string, unknown>).surveysmithReactMounted === true);
}

test.describe('definition swap, other whitespace, exit and submit focus probes', () => {
  test('useSurvey resets on definition change and preserves state on a structurally identical clone', async ({
    page,
  }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=use-swap');
    await waitForProbe(page);
    await page.locator('#use-input').fill('typed');
    await expect(page.locator('#probe-state')).toContainText('"answers":{"q1":"typed"}');
    await page.locator('#swap').click();
    await expect(page.locator('#probe-state')).toContainText('"defId":"def-two"');
    await expect(page.locator('#probe-state')).toContainText('"questions":["q2"]');
    await expect(page.locator('#probe-state')).toContainText('"answers":{}');
    await expect(page.locator('#use-input')).toHaveValue('');
    await page.locator('#use-input').fill('keep');
    await expect(page.locator('#probe-state')).toContainText('"answers":{"q2":"keep"}');
    await page.locator('#clone').click();
    await expect(page.locator('#probe-state')).toContainText('"defId":"def-two"');
    await expect(page.locator('#probe-state')).toContainText('"answers":{"q2":"keep"}');
    await expect(page.locator('#use-input')).toHaveValue('keep');
    expect(diagnostics.errors).toEqual([]);
  });

  test('Survey resets on definition change and preserves state on a structurally identical clone', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=survey-swap');
    await waitForProbe(page);
    await expect(page.locator('.sv-root')).toHaveAttribute('data-sv-id', 'def-one');
    await page.locator('#sv-def-one-q1-input').fill('typed');
    await page.locator('#swap').click();
    await expect(page.locator('.sv-root')).toHaveAttribute('data-sv-id', 'def-two');
    await expect(page.locator('[data-sv-id="q2"]')).toBeVisible();
    await expect(page.locator('[data-sv-id="q1"]')).toHaveCount(0);
    await expect(page.locator('#sv-def-two-q2-input')).toHaveValue('');
    await page.locator('#sv-def-two-q2-input').fill('keep');
    await page.locator('#clone').click();
    await expect(page.locator('.sv-root')).toHaveAttribute('data-sv-id', 'def-two');
    await expect(page.locator('#sv-def-two-q2-input')).toHaveValue('keep');
    expect(diagnostics.errors).toEqual([]);
  });

  test('OtherField renders padded, empty and whitespace-only values without looping', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=other');
    await waitForProbe(page);
    await expect(page.locator('.sv-root')).toBeVisible();
    await expect(page.locator('#sv-other-probe-q1-other')).toHaveValue('  padded  ');
    await expect(page.locator('#sv-other-probe-q2-other')).toHaveValue('');
    await expect(page.locator('#sv-other-probe-q3-other')).toHaveValue('   ');
    await page.locator('#sv-other-probe-q1-other').fill('  padded  !');
    await expect(page.locator('#sv-other-probe-q1-other')).toHaveValue('  padded  !');
    expect(diagnostics.errors).toEqual([]);
  });

  test('onExit inline styles and classes do not leak onto the incoming page', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=exit&mode=mutate');
    await waitForProbe(page);
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two');
    const pageState = await page.locator('[data-sv-page]').evaluate((element) => {
      const html = element as HTMLElement;
      return {
        opacity: html.style.opacity,
        transform: html.style.transform,
        hasCustomClass: html.classList.contains('custom-exiting'),
        pageNumber: html.getAttribute('data-sv-page'),
      };
    });
    expect(pageState).toEqual({ opacity: '', transform: '', hasCustomClass: false, pageNumber: '2' });
    await expect(page.locator('.custom-exiting')).toHaveCount(0);
    const log = await page.evaluate(() => (globalThis as unknown as { probeExitLog?: unknown[] }).probeExitLog ?? []);
    expect(log).toHaveLength(1);
    expect(diagnostics.errors).toEqual([]);
  });

  test('onExit timeout, rejection, Back cancel, reduced motion, skip animations and unmount cleanup', async ({
    page,
  }) => {
    const diagnostics = await collectDiagnostics(page);

    await page.goto('/packages/react/demo/?probe=exit&mode=never&timeout=100');
    await waitForProbe(page);
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two', { timeout: 2000 });

    await page.goto('/packages/react/demo/?probe=exit&mode=reject');
    await waitForProbe(page);
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two');

    await page.goto('/packages/react/demo/?probe=exit&mode=mutate-never&blockFrom=1&timeout=5000');
    await waitForProbe(page);
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two');
    await page.locator('#sv-exit-probe-q2-input').fill('keep');
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('button[data-sv-action="back"]')).toBeVisible();
    await page.locator('button[data-sv-action="back"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two');
    await expect(page.locator('#sv-exit-probe-q2-input')).toHaveValue('keep');
    const backState = await page.locator('[data-sv-page]').evaluate((element) => {
      const html = element as HTMLElement;
      return {
        opacity: html.style.opacity,
        transform: html.style.transform,
        hasCustomClass: html.classList.contains('custom-exiting'),
      };
    });
    expect(backState).toEqual({ opacity: '', transform: '', hasCustomClass: false });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/packages/react/demo/?probe=exit&mode=mutate');
    await waitForProbe(page);
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two');
    expect(
      await page.evaluate(() => ((globalThis as unknown as { probeExitLog?: unknown[] }).probeExitLog ?? []).length),
    ).toBe(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    await page.goto('/packages/react/demo/?probe=exit&mode=mutate');
    await waitForProbe(page);
    await page.locator('input[data-sv-motion-toggle]').check();
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Exit Two');
    expect(
      await page.evaluate(() => ((globalThis as unknown as { probeExitLog?: unknown[] }).probeExitLog ?? []).length),
    ).toBe(0);

    await page.goto('/packages/react/demo/?probe=exit&mode=never&timeout=5000');
    await waitForProbe(page);
    await page.locator('#sv-exit-probe-q1-opt-0').check();
    await page.locator('button[data-sv-action="next"]').click();
    await page.locator('#unmount').click();
    await expect(page.locator('.sv-root')).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        ((globalThis as unknown as { probeExitLog?: Array<{ type: string }> }).probeExitLog ?? []).some(
          (entry) => entry.type === 'submit',
        ),
      ),
    ).toBe(false);
    await expect(page.locator('#submission')).toBeHidden();
    expect(diagnostics.errors).toEqual([]);
  });

  test('async submit failure focuses the error alert and retry success focuses the ending heading', async ({
    page,
  }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=submit-error');
    await waitForProbe(page);
    await page.locator('button[data-sv-action="submit"]').click();
    const alert = page.locator('[data-sv-error-summary]');
    await expect(alert).toBeVisible();
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(alert).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(0);
    await page.locator('button[data-sv-action="retry"]').click();
    await expect(page.locator('#submission')).toBeVisible();
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Thank you');
    expect(await page.evaluate(() => (globalThis as unknown as { probeSubmitCalls?: number }).probeSubmitCalls)).toBe(
      2,
    );
    expect(diagnostics.errors).toEqual([]);
  });

  test('a synchronous second retry rejection with a supplied definitionHash focuses the alert', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=submit-sync&hash=1');
    await waitForProbe(page);
    await page.locator('button[data-sv-action="submit"]').click();
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('[data-sv-error-summary]')).toHaveAttribute('role', 'alert');
    await page.locator('button[data-sv-action="retry"]').click();
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    expect(await page.evaluate(() => (globalThis as unknown as { probeSubmitCalls?: number }).probeSubmitCalls)).toBe(
      2,
    );
    expect(diagnostics.errors).toEqual([]);
  });

  test('inline renderers preserve the focused control until the definition changes', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=inline');
    await waitForProbe(page);
    const tag = page.getByRole('textbox', { name: 'Topic' });
    await tag.fill('#typed');
    const original = await tag.elementHandle();
    await page.locator('#rerender').evaluate((button: HTMLButtonElement) => button.click());
    await expect(page.locator('#tick')).toHaveText('1');
    await expect(tag).toHaveValue('#typed');
    await expect(tag).toBeFocused();
    expect(await tag.evaluate((current, first) => current === first, original)).toBe(true);
    await page.locator('#swap-inline').click();
    await expect(page.getByText('Changed survey').first()).toBeVisible();
    await expect(tag).toHaveValue('');
    expect(await original.evaluate((el) => el.isConnected)).toBe(false);
    expect(diagnostics.errors).toEqual([]);
  });

  test('inline options re-render after a non-prefill hash change preserves answers', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?probe=inline');
    await waitForProbe(page);
    await page.locator('#sv-inline-probe-q1-input').fill('important');
    await page.evaluate(() => {
      window.location.hash = '#some-anchor';
    });
    await page.locator('#rerender').click();
    await expect(page.locator('#tick')).toHaveText('1');
    await expect(page.locator('#sv-inline-probe-q1-input')).toHaveValue('important');
    await page.locator('button[data-sv-action="submit"]').click();
    await expect(page.locator('#submission')).toBeVisible();
    await expect(page.locator('#submission')).toContainText('"q1": "important"');
    expect(diagnostics.errors).toEqual([]);
  });
});

const reactPrefix = 'sv-sample-survey';
const reactFieldId = (suffix: string): string => `${reactPrefix}-${suffix}`;

async function chooseOption(page: Page, questionId: string, value: string): Promise<void> {
  await chooseRadioKey(page, await optionInputId(page, questionId, value));
}

test.describe('react a11y, keyboard completion and 320px reflow', () => {
  test('axe and reflow pass on untouched, error, prefilled and ending SSR pages', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?ssr=1');
    await waitForReactSurvey(page);
    await checkA11y(page, 'react ssr untouched');
    await expectNoHorizontalScroll(page, 'react ssr untouched');

    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await checkA11y(page, 'react ssr errors');
    await expectNoHorizontalScroll(page, 'react ssr errors');

    const payload = encodeURIComponent(JSON.stringify({ transport: 'car', visits: 'rarely' }));
    await page.goto(`/packages/react/demo/?ssr=1&case=prefill#prefill=${payload}`);
    await waitForReactSurvey(page);
    await expect(page.locator('[data-sv-notice="prefilled"]')).toBeVisible();
    await checkA11y(page, 'react ssr prefilled');
    await expectNoHorizontalScroll(page, 'react ssr prefilled');

    await page.locator('button[data-sv-action="next"]').click();
    await page.locator('#sv-sample-survey-note-input').fill('closing note');
    await page.locator('button[data-sv-action="submit"]').click();
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Thanks for the feedback');
    await checkA11y(page, 'react ssr ending');
    await expectNoHorizontalScroll(page, 'react ssr ending');
    expect(diagnostics.errors).toEqual([]);
  });

  test('7-type sample survey completes keyboard-only on the hydrated React page', async ({ page }) => {
    const diagnostics = await collectDiagnostics(page);
    await page.goto('/packages/react/demo/?ssr=1');
    await waitForReactSurvey(page);
    await checkA11y(page, 'react keyboard initial');
    await expectNoHorizontalScroll(page, 'react keyboard initial');

    await chooseOption(page, 'transport', 'bicycle');
    await chooseOption(page, 'visits', 'weekly');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Shopping at the market');
    await checkA11y(page, 'react keyboard shopping');
    await expectNoHorizontalScroll(page, 'react keyboard shopping');

    const bakeryId = await optionInputId(page, 'stalls', 'bakery');
    await toggleCheckboxKey(page, bakeryId);
    const varietyId = await gridInputId(page, 'ratings', 'variety', 'good');
    await chooseRadioKey(page, varietyId);
    const freshnessId = await gridInputId(page, 'ratings', 'freshness', 'ok');
    await chooseRadioKey(page, freshnessId);
    const pricesId = await gridInputId(page, 'ratings', 'prices', 'great');
    await chooseRadioKey(page, pricesId);
    await chooseRadioKey(page, reactFieldId('hours_fit-3'));
    await typeIntoKey(page, reactFieldId('shopping_note-input'), 'More shade');
    await pressActionKey(page, 'next');

    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Future visits');
    await checkA11y(page, 'react keyboard future visits');
    await chooseOption(page, 'incentive', 'hours');
    await expect(page.locator('[data-sv-id="followup"]')).toBeVisible();
    await typeIntoKey(page, reactFieldId('followup-input'), 'Open until noon');
    await typeIntoKey(page, reactFieldId('final_note-input'), 'path C closing note');
    await pressActionKey(page, 'next');

    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Before you go');
    await checkA11y(page, 'react keyboard closing');
    await typeIntoKey(page, reactFieldId('note-input'), 'path C closing note');
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Thanks for the feedback');
    await checkA11y(page, 'react keyboard ending');
    await expectNoHorizontalScroll(page, 'react keyboard ending');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      meta: { outcome: string };
    };
    expect(submission.meta.outcome).toBe('complete');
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
      note: 'path C closing note',
    });
    expect(diagnostics.errors).toEqual([]);
  });
});

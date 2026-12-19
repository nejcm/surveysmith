import { expect, test, type Page } from '@playwright/test';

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

test.beforeEach(async ({ page: _page }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-desktop'), 'react smoke runs once per engine');
});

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
  await expect(links.first()).toHaveAttribute('href', '#sv-sample-survey-role-opt-0');
  await expect(page.locator('#sv-sample-survey-role-opt-0')).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('#sv-sample-survey-role-opt-0')).toHaveAttribute(
    'aria-describedby',
    'sv-sample-survey-role-error',
  );
  expect(diagnostics.errors).toEqual([]);

  await page.locator('#sv-sample-survey-role-opt-0').check();
  await page.locator('#sv-sample-survey-usage-opt-0').check();
  await page.locator('button[data-sv-action="next"]').click();
  await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
  await expect(page.locator('[data-sv-page-heading]')).toHaveText('Your team workflow');
  expect(diagnostics.errors).toEqual([]);
});

test('applies location prefill after hydration without mismatches', async ({ page }) => {
  const diagnostics = await collectDiagnostics(page);
  const payload = encodeURIComponent(JSON.stringify({ role: 'developer' }));
  await page.goto(`/packages/react/demo/?ssr=1#prefill=${payload}`);
  await waitForReactSurvey(page);
  await expect(page.locator('[data-sv-notice="prefilled"]')).toContainText('1 answers were prefilled');
  await expect(page.locator('#sv-sample-survey-role-opt-0')).toBeChecked();
  await expect(page.locator('[data-sv-id="role"]')).toHaveAttribute('data-sv-prefilled', 'true');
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

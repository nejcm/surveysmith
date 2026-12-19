import { expect, test } from '@playwright/test';
import { chooseRadioKey, optionInputId, pressActionKey } from './helpers';

test.beforeEach(async ({ page: _page }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-desktop'), 'shared aria snapshots run once per engine');
});

test('sample survey about page markup contract', async ({ page }) => {
  await page.goto('/packages/dom/demo/');
  await expect(page.locator('.sv-root')).toBeVisible();
  await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: 'sample-about.aria.txt' });
});

test('sample survey error state markup contract', async ({ page }) => {
  await page.goto('/packages/dom/demo/');
  await pressActionKey(page, 'next');
  await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
  await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: 'sample-errors.aria.txt' });
});

test('sample survey grid, agree and multi markup contract', async ({ page }) => {
  await page.goto('/packages/dom/demo/');
  await chooseRadioKey(page, await optionInputId(page, 'transport', 'car'));
  await chooseRadioKey(page, await optionInputId(page, 'visits', 'weekly'));
  await pressActionKey(page, 'next');
  await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
  await expect(page.locator('[data-sv-id="ratings"]')).toMatchAriaSnapshot({
    name: 'sample-grid.aria.txt',
  });
  await expect(page.locator('[data-sv-id="hours_fit"]')).toMatchAriaSnapshot({
    name: 'sample-agree.aria.txt',
  });

  await page.goto('/e2e/harness.html?def=fixtures/valid/logic.yaml');
  await expect(page.locator('.sv-root')).toBeVisible();
  await expect(page.locator('[data-sv-id="tools"]')).toMatchAriaSnapshot({
    name: 'sample-multi.aria.txt',
  });
});

test('sample survey ending markup contract', async ({ page }) => {
  await page.goto('/packages/dom/demo/');
  await chooseRadioKey(page, await optionInputId(page, 'transport', 'car'));
  await chooseRadioKey(page, await optionInputId(page, 'visits', 'rarely'));
  await pressActionKey(page, 'next');
  await pressActionKey(page, 'submit');
  await expect(page.locator('#submission')).toBeVisible();
  await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: 'sample-ending.aria.txt' });
});

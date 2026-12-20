import { expect, test } from '@playwright/test';
import {
  checkA11y,
  expectNoHorizontalScroll,
  expectInitialScreen,
  optionInputId,
  pressActionKey,
  chooseRadioKey,
} from './helpers';

test.describe('accessibility checks', () => {
  test('320px reflow keeps the sample survey inside the viewport', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.endsWith('-320'), '320px profile only');
    await page.goto('/packages/dom/demo/?src=newsletter');
    await expectInitialScreen(page, 'Getting here');
    await checkA11y(page, '320px reflow initial');
  });
  test('interactive targets are at least 24 by 24 CSS pixels', async ({ page }) => {
    await page.goto('/packages/dom/demo/');
    await expect(page.locator('.sv-root')).toBeVisible();
    await checkA11y(page, 'demo initial');
    await expectNoHorizontalScroll(page, 'demo initial');

    const smallTargets = await page
      .locator('a[href], button, input:not([type="hidden"]), textarea, select')
      .evaluateAll((nodes) =>
        nodes
          .map((node) => {
            const rect = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            return {
              tag: node.tagName.toLowerCase(),
              id: node.id,
              width: rect.width,
              height: rect.height,
              visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
            };
          })
          .filter((entry) => entry.visible && (entry.width < 23.5 || entry.height < 23.5))
          .map((entry) => ({ tag: entry.tag, id: entry.id, width: entry.width, height: entry.height })),
      );
    expect(smallTargets).toEqual([]);
  });

  test('error summary state passes axe and reflow at every profile', async ({ page }) => {
    await page.goto('/packages/dom/demo/');
    await expect(page.locator('.sv-root')).toBeVisible();
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await checkA11y(page, 'error summary');
    await expectNoHorizontalScroll(page, 'error summary');
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(2);
    const smallLinks = await links.evaluateAll((nodes) =>
      nodes
        .map((node) => {
          const rect = node.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        })
        .filter((rect) => rect.width < 23.5 || rect.height < 23.5),
    );
    expect(smallLinks).toEqual([]);
  });

  test('theme stylesheet switches variables for dark and reduced motion', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.goto('/packages/dom/demo/');
    const root = page.locator('.sv-root');
    await expect(root).toBeVisible();
    const theme = await root.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        background: style.getPropertyValue('--sv-color-bg').trim(),
        text: style.getPropertyValue('--sv-color-text').trim(),
      };
    });
    expect(theme).toEqual({ background: '#18181b', text: '#fafafa' });
    const motion = await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    expect(motion).toBe(true);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expectInitialScreen(page, 'Getting here');
    await chooseRadioKey(page, await optionInputId(page, 'transport', 'car'));
    await expect(page.locator(`#${await optionInputId(page, 'transport', 'car')}`)).toBeChecked();
  });
});

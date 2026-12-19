import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { checkA11y, expectNoHorizontalScroll } from './helpers';

const root = fileURLToPath(new URL('..', import.meta.url));
const validFixtures = [
  ...readdirSync(join(root, 'fixtures/valid'))
    .filter((name) => name.endsWith('.yaml') || name.endsWith('.json'))
    .map((name) => `fixtures/valid/${name}`),
  ...['boolean', 'date', 'dropdown', 'nps', 'number', 'ranking', 'rating', 'slider'].map(
    (name) => `fixtures/schema-only/${name}.yaml`,
  ),
].toSorted();

async function loadHarness(page: Page, defPath: string): Promise<void> {
  await page.goto(`/e2e/harness.html?def=${encodeURIComponent(defPath)}`);
  await page.waitForFunction(() => (globalThis as unknown as Record<string, unknown>).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(
    () => (globalThis as unknown as Record<string, unknown>).surveysmithE2eMountError ?? null,
  );
  expect(mountError).toBeNull();
}

test.describe('valid fixtures render', () => {
  for (const name of validFixtures) {
    test(`fixture ${name} mounts and is accessible`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (error) => pageErrors.push(error.message));
      await loadHarness(page, name);
      await expect(page.locator('.sv-root')).toBeVisible();
      expect(pageErrors).toEqual([]);
      await checkA11y(page, `fixture ${name}`);
      await expectNoHorizontalScroll(page, `fixture ${name}`);
    });
  }

  test('long 7x7 grid stacks at 375px without horizontal scroll', async ({ page }, testInfo) => {
    test.skip(!testInfo.project.name.endsWith('-375'), '375px profile only');
    await loadHarness(page, 'e2e/fixtures/grid-7x7.json');
    const grid = page.locator('[data-sv-id="workflow_grid"]');
    await expect(grid).toBeVisible();
    await expect(grid.locator('.sv-grid-row')).toHaveCount(7);
    await expect(grid.locator('.sv-grid-row').first().locator('.sv-grid-option')).toHaveCount(7);

    const layout = await page.evaluate(() => {
      const options = document.querySelector<HTMLElement>('.sv-grid-options');
      const row = document.querySelector<HTMLElement>('.sv-grid-row');
      const legend = document.querySelector<HTMLElement>('.sv-grid-row-label');
      if (!options || !row || !legend) throw new Error('missing grid elements');
      return {
        flexDirection: getComputedStyle(options).flexDirection,
        legendBottom: legend.getBoundingClientRect().bottom,
        optionsTop: options.getBoundingClientRect().top,
        rowWidth: row.getBoundingClientRect().width,
      };
    });
    expect(layout.flexDirection).toBe('column');
    expect(layout.legendBottom).toBeLessThanOrEqual(layout.optionsTop + 1);
    expect(layout.rowWidth).toBeLessThanOrEqual(375);
    await expectNoHorizontalScroll(page, '7x7 grid at 375px');
    await checkA11y(page, '7x7 grid at 375px');
  });

  test('multi-section headings never skip levels with untitled sections', async ({ page }) => {
    await loadHarness(page, 'e2e/fixtures/multi-section.json');
    const headings = await page.locator('h1, h2, h3, h4, h5, h6').evaluateAll((nodes) =>
      nodes.map((node) => ({
        tag: node.tagName.toLowerCase(),
        text: (node.textContent ?? '').trim(),
      })),
    );
    expect(headings).toEqual([
      { tag: 'h1', text: 'Mixed section headings' },
      { tag: 'h2', text: 'Mixed section headings' },
      { tag: 'h3', text: 'Untitled section info' },
      { tag: 'h3', text: 'Titled section' },
      { tag: 'h4', text: 'Titled section info' },
      { tag: 'h4', text: 'Titled section grid' },
      { tag: 'h3', text: 'Trailing untitled info' },
    ]);
    let previousLevel = 0;
    for (const heading of headings) {
      const level = Number(heading.tag.slice(1));
      expect(level - previousLevel).toBeLessThanOrEqual(1);
      previousLevel = level;
    }
    await checkA11y(page, 'mixed sections');
    await expectNoHorizontalScroll(page, 'mixed sections');
  });
});

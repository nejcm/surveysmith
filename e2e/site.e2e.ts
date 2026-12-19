import { expect, test } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { checkA11y, expectNoHorizontalScroll } from './helpers';

test('static docs under a project path', async ({ page, request }, info) => {
  test.skip(!/^(chromium|webkit)-(320|desktop)$/.test(info.project.name), 'narrow and desktop in each engine');
  const root = '/build/site/';
  const errors: string[] = [];
  const links = new Set<string>();
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('response', (res) => {
    if (!res.ok()) errors.push(res.url());
  });
  page.on('request', (req) => {
    if (req.method() !== 'GET' || !req.url().startsWith(new URL(root, info.project.use.baseURL).href))
      errors.push(req.url());
  });
  for (const file of readdirSync('build/site').filter((name) => name.endsWith('.html'))) {
    await page.goto(root + file);
    await expect(page.locator('nav [aria-current]')).toHaveAttribute('href', file);
    for (const url of await page.evaluate(() => Array.from(document.links, (node) => node.href))) links.add(url);
    if (file === 'index.html' || file === 'quick-start.html') {
      await page.getByRole('radio', { name: 'Yes' }).check();
      await page.getByRole('textbox').fill('Coffee');
      await checkA11y(page, file);
      await expectNoHorizontalScroll(page, file);
      if (file === 'index.html') await page.getByRole('radio', { name: 'No', exact: true }).check();
      await page.getByRole('button', { name: 'Submit' }).click();
      await expect(page.locator('#receipt')).toHaveText(
        file === 'index.html'
          ? 'Local submission {"again":false}'
          : 'Local submission {"again":true,"highlight":"Coffee"}',
      );
      await expect(page.getByText('Thanks for visiting')).toBeVisible();
    }
    if (file === 'custom.html') {
      for (const id of ['#dom', '#react']) {
        const form = page.locator(id);
        await form.getByRole('button').click();
        await expect(form.locator('output')).toHaveText('Answer this question.');
        await form.getByRole('textbox').fill('coffee');
        await form.getByRole('button').click();
        await expect(form.locator('output')).toHaveText('Use # followed by lowercase letters.');
        await form.getByRole('textbox').fill('#coffee');
        await form.getByRole('button').click();
        await expect(form.locator('output')).toHaveText('Local submission {"topic":"#coffee"}');
        await expect(form.getByRole('button')).toBeDisabled();
      }
    }
    await checkA11y(page, file);
    await expectNoHorizontalScroll(page, file);
  }
  for (const link of links) {
    const url = new URL(link);
    expect(url.pathname.startsWith(root), link).toBe(true);
    const response = await request.get(link);
    expect(response.ok(), link).toBe(true);
    if (url.hash) expect(await response.text(), link).toContain(`id="${url.hash.slice(1)}"`);
    if (url.pathname.endsWith('.json')) expect(response.headers()['content-type']).toMatch(/^application\/json/);
  }
  expect(errors).toEqual([]);
});

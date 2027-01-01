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
    const current = page.locator('nav [aria-current]');
    await expect(current).toHaveAttribute('href', file === 'index.html' ? './' : file);
    const idle = await current.evaluate((el) => getComputedStyle(el).backgroundColor);
    await current.hover();
    await expect(current).toHaveCSS('background-color', idle);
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
        const tag = form.getByRole('textbox', { name: 'Topic tag' });
        const next = form.getByRole('button', { name: 'Next' });
        const summary = form.locator('[data-sv-error-summary]');
        await expect(tag).toBeVisible();
        await expect(form.locator('[data-sv-id="topic"] > div > input')).toHaveCount(1);
        await next.click();
        await expect(summary).toBeFocused();
        await expect(summary.getByRole('link')).toContainText('Answer this question.');
        await expect(tag).toHaveAttribute('aria-required', 'true');
        await expect(tag).toHaveAttribute('aria-invalid', 'true');
        await expect(tag).toHaveAttribute('aria-describedby', /topic-error/);
        await tag.fill('  coffee');
        await expect(tag).toHaveValue('coffee');
        await next.click();
        await expect(summary.getByRole('link')).toHaveText('Topic tag: Use # followed by lowercase letters.');
        await summary.getByRole('link').click();
        await expect(tag).toBeFocused();
        if (id === '#dom')
          expect(
            await tag.evaluate((el: HTMLInputElement) => el.value.slice(el.selectionStart!, el.selectionEnd!)),
          ).toBe('coffee');
        await checkA11y(page, id);
        await expectNoHorizontalScroll(page, id);
        await tag.fill('#coffee');
        await expect(tag).not.toHaveAttribute('aria-invalid', 'true');
        await next.click();
        await form.getByRole('button', { name: 'Back' }).click();
        await expect(tag).toHaveValue('#coffee');
        await next.click();
        await form.getByRole('button', { name: 'Submit' }).click();
        await expect(page.locator(id + '-result')).toHaveText('Local submission {"topic":"#coffee"}');
      }
      await page.goto(root + file + '?reload=1#prefill=' + encodeURIComponent(JSON.stringify({ topic: '#tea' })));
      for (const id of ['#dom', '#react']) {
        const form = page.locator(id);
        const tag = form.getByRole('textbox');
        await expect(tag).toHaveValue('#tea');
        await expect(tag).toHaveAttribute('data-sv-prefilled', 'true');
        await tag.fill('#milk');
        await expect(tag).not.toHaveAttribute('data-sv-prefilled', 'true');
        await form.getByRole('radio', { name: 'Yes' }).check();
        await expect(tag).toHaveCount(0);
        await form.getByRole('button', { name: 'Next' }).click();
        await form.getByRole('button', { name: 'Submit' }).click();
        await expect(page.locator(id + '-result')).toHaveText('Local submission {"skip":true}');
      }
    }
    await checkA11y(page, file);
    await expectNoHorizontalScroll(page, file);
    await page.emulateMedia({ colorScheme: 'dark' });
    await checkA11y(page, file + ' dark');
    await page.emulateMedia({ colorScheme: 'light' });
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

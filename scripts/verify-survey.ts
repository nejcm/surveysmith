import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { AxeBuilder } from '@axe-core/playwright';
import { chromium, type Locator, type Page } from '@playwright/test';
import { validateSubmission } from '../packages/core/src/index';
import type { SurveyDefinition } from '../packages/core/src/types.generated';

const root = resolve(import.meta.dir, '..');
const origin = 'http://localhost:4199';
const [file, flag, query = ''] = process.argv.slice(2);
if (file === undefined || (flag !== undefined && flag !== '--query')) {
  console.error('usage: bun run verify:survey <survey.yaml|json> [--query <params>]');
  process.exit(2);
}

const failures: string[] = [];
function run(label: string, args: string[], cwd = process.cwd()): string {
  const result = spawnSync('bun', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) {
    console.error(`FAIL ${label}\n${`${result.stdout}${result.stderr}`.trim()}`);
    process.exit(1);
  }
  return result.stdout.trim();
}

const cli = join(root, 'packages/cli/dist/cli.js');
const dir = mkdtempSync(join(tmpdir(), 'surveysmith-verify-'));
const normalized = join(dir, 'survey.json');
process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
run('build', ['run', '--silent', 'build'], root);
const hash = run('validate', [cli, 'validate', file, '--out', normalized]).match(/sha256:[0-9a-f]{64}/)?.[0];
console.log(`ok   validate ${hash}`);
const lint = run('lint', [cli, 'lint', file]);
console.log(`ok   lint${lint ? `\n${lint}` : ''}`);
const prompt = run('prompt', [cli, 'prompt', file, '--url', 'https://survey.example/']);
console.log(`ok   prompt (${prompt.length} characters)`);
const def = JSON.parse(readFileSync(normalized, 'utf8')) as SurveyDefinition;

async function answer(question: Locator, minLength: number): Promise<void> {
  const page = question.page();
  const press = async (control: Locator, key: string) => {
    await control.focus();
    await page.keyboard.press(key);
  };
  const groups = new Set<string>();
  for (const input of await question.locator('input[type=radio], input[type=checkbox]').all()) {
    const name = (await input.getAttribute('name')) ?? '';
    if (groups.has(name) || (await input.getAttribute('data-sv-other-input')) !== null) continue;
    groups.add(name);
    await press(input, 'Space');
  }
  for (const input of await question
    .locator('input:not([type]), input[type=text], input[type=email], input[type=url], input[type=tel], textarea')
    .all()) {
    if ((await input.getAttribute('data-sv-other-input')) !== null) continue;
    await input.focus();
    await page.keyboard.type(
      (await input.getAttribute('type')) === 'email' ? 'test@example.com' : 'x'.repeat(Math.max(minLength, 1)),
    );
  }
  for (const input of await question.locator('input[type=number]').all()) {
    const max = await input.getAttribute('max');
    await input.focus();
    await page.keyboard.type((await input.getAttribute('min')) ?? (max !== null && Number(max) < 0 ? max : '0'));
  }
  for (const input of await question.locator('input[type=date]').all()) {
    await input.fill((await input.getAttribute('min')) ?? (await input.getAttribute('max')) ?? '2025-01-15');
  }
  for (const select of await question.locator('select').all()) await select.selectOption({ index: 1 });
  for (const range of await question.locator('input[type=range]').all()) await press(range, 'ArrowRight');
  const move = question.locator('[data-sv-rank-move="down"]').first();
  if ((await move.count()) > 0) await press(move, 'Enter');
}

async function a11y(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  for (const v of violations)
    failures.push(`${where}: axe ${v.id} (${v.help}) at ${v.nodes.map((n) => n.target).join(' ')}`);
}

const pageState = (page: Page) =>
  page.evaluate(() => ({
    key: `${document.querySelector('[data-sv-page]')?.getAttribute('data-sv-page')}|${document.querySelector('[data-sv-page-heading]')?.textContent}`,
    heading: document.querySelector('[data-sv-page-heading]')?.textContent?.trim() ?? '',
    errors: document.querySelectorAll('[data-sv-state="error"]').length,
    ended: document.querySelector('.sv-ending') !== null,
  }));

const browser = await chromium.launch();
try {
  const page = await (await browser.newContext({ viewport: { width: 375, height: 812 } })).newPage();
  page.setDefaultTimeout(5_000);
  page.on('pageerror', (error) => failures.push(`page error: ${error.message}`));
  page.on('console', (msg) => msg.type() === 'error' && failures.push(`console error: ${msg.text()}`));
  await page.route(`${origin}/**`, (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === '/__definition') return route.fulfill({ json: def });
    return route.fulfill({ path: join(root, pathname) });
  });
  await page.goto(`${origin}/e2e/harness.html?def=survey&${query}`);
  await page.waitForFunction(() => (globalThis as Record<string, unknown>).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(() => (globalThis as Record<string, unknown>).surveysmithE2eMountError);
  if (mountError) throw new Error(`mount failed: ${String(mountError)}`);

  const path: string[] = [];
  for (let step = 0; step < 200; step += 1) {
    const before = await pageState(page);
    if (before.ended) break;
    if (before.errors === 0) {
      path.push(before.heading);
      await a11y(page, `page "${before.heading}"`);
    } else {
      const ids = await page
        .locator('[data-sv-id][data-sv-state="error"]')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-id')));
      for (const id of ids) {
        const q = def.sections.flatMap((section) => section.questions).find((item) => item.id === id);
        await answer(page.locator(`[data-sv-id="${id}"]`), q && 'minLength' in q ? (q.minLength ?? 1) : 1);
      }
    }
    const action = page.locator('[data-sv-action="next"], [data-sv-action="submit"]').first();
    if ((await action.count()) === 0) throw new Error(`no Next or Submit button on "${before.heading}"`);
    await action.focus();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(50);
    const after = await pageState(page);
    if (before.errors > 0 && after.errors > 0 && after.key === before.key) {
      const messages = await page.locator('[data-sv-state="error"]').allInnerTexts();
      throw new Error(`could not answer required questions on "${after.heading}":\n${messages.join('\n---\n')}`);
    }
  }
  const submitError = page.locator('.sv-submit-error');
  if ((await submitError.count()) > 0) throw new Error(`submit failed: ${await submitError.innerText()}`);
  await page.waitForSelector('#submission[data-ready="true"]', { state: 'attached' });
  const submission = JSON.parse((await page.locator('#submission').textContent()) ?? '');
  console.log(`ok   walk: ${path.join(' -> ')} -> ${submission.meta.outcome}`);
  await a11y(page, 'ending');
  if (submission.definitionHash !== hash) failures.push(`definitionHash ${submission.definitionHash} != ${hash}`);
  const result = validateSubmission(def, submission);
  if (!result.ok) failures.push(`server-side validateSubmission rejected: ${JSON.stringify(result.issues)}`);
} catch (error) {
  failures.push(error instanceof Error ? error.message : String(error));
} finally {
  await browser.close();
}
if (failures.length > 0) {
  console.error(`FAIL browser smoke\n${failures.map((f) => `  ${f}`).join('\n')}`);
  process.exit(1);
}
console.log('ok   browser smoke (Chromium 375px, keyboard, axe WCAG 2.2 AA, validateSubmission)');

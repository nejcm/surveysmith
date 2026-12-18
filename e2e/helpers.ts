import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export async function checkA11y(page: Page, context = 'page'): Promise<void> {
  const results = await new AxeBuilder({ page })
    .options({ rules: { 'target-size': { enabled: true } } })
    .withTags(WCAG_TAGS)
    .analyze();
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => ({
      target: node.target,
      failureSummary: node.failureSummary,
    })),
  }));
  expect(violations, `${context}: axe WCAG 2.2 AA violations`).toEqual([]);
}

type ScrollReport = {
  viewportWidth: number;
  documentWidth: number;
  offenders: Array<{ tag: string; id: string; className: string; left: number; right: number }>;
};

export async function expectNoHorizontalScroll(page: Page, context = 'page'): Promise<void> {
  const report = await page.evaluate<ScrollReport>(() => {
    const viewportWidth = window.innerWidth;
    const offenders: ScrollReport['offenders'] = [];
    for (const element of document.querySelectorAll<HTMLElement>('body *')) {
      if (element.closest('[hidden]')) continue;
      const style = getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden') continue;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.right > viewportWidth + 0.5 || rect.left < -0.5) {
        offenders.push({
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: typeof element.className === 'string' ? element.className : '',
          left: rect.left,
          right: rect.right,
        });
      }
    }
    return {
      viewportWidth,
      documentWidth: Math.max(
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
        document.documentElement.clientWidth,
      ),
      offenders: offenders.slice(0, 8),
    };
  });
  expect(report.documentWidth, `${context}: document width exceeds viewport`).toBeLessThanOrEqual(report.viewportWidth);
  expect(report.offenders, `${context}: elements extend past viewport`).toEqual([]);
}

export type FocusInfo = {
  tag: string;
  id: string;
  type: string;
  name: string;
  action: string | null;
  href: string | null;
  className: string;
  text: string;
};

export async function focused(page: Page): Promise<FocusInfo> {
  return page.evaluate<FocusInfo>(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) {
      return { tag: '', id: '', type: '', name: '', action: null, href: null, className: '', text: '' };
    }
    const input = element instanceof HTMLInputElement ? element : null;
    return {
      tag: element.tagName.toLowerCase(),
      id: element.id,
      type: input?.type ?? '',
      name: input?.name ?? '',
      action: element.getAttribute('data-sv-action'),
      href: element.getAttribute('href'),
      className: typeof element.className === 'string' ? element.className : '',
      text: (element.textContent ?? '').trim().replace(/\s+/g, ' '),
    };
  });
}

async function cycleFocus(
  page: Page,
  key: 'Tab' | 'Shift+Tab',
  match: (info: FocusInfo) => boolean,
  description: string,
  maxPresses: number,
): Promise<FocusInfo> {
  let info = await focused(page);
  for (let presses = 0; presses <= maxPresses; presses += 1) {
    if (match(info)) return info;
    await page.keyboard.press(key);
    info = await focused(page);
  }
  throw new Error(`keyboard focus never reached ${description}; last focus: ${JSON.stringify(info)}`);
}

export function tabUntil(
  page: Page,
  match: (info: FocusInfo) => boolean,
  description: string,
  maxPresses = 400,
): Promise<FocusInfo> {
  return cycleFocus(page, 'Tab', match, description, maxPresses);
}

export function shiftTabUntil(
  page: Page,
  match: (info: FocusInfo) => boolean,
  description: string,
  maxPresses = 400,
): Promise<FocusInfo> {
  return cycleFocus(page, 'Shift+Tab', match, description, maxPresses);
}

export async function optionInputId(page: Page, questionId: string, value: string): Promise<string> {
  const id = await page
    .locator(`[data-sv-id="${questionId}"] label[data-sv-value="${value}"] input`)
    .first()
    .getAttribute('id');
  if (id === null) throw new Error(`missing option input for ${questionId}=${value}`);
  return id;
}

export async function gridInputId(
  page: Page,
  questionId: string,
  rowValue: string,
  columnValue: string,
): Promise<string> {
  const id = await page
    .locator(`[data-sv-id="${questionId}"] [data-sv-row="${rowValue}"] label[data-sv-value="${columnValue}"] input`)
    .first()
    .getAttribute('id');
  if (id === null) throw new Error(`missing grid input for ${questionId} ${rowValue}/${columnValue}`);
  return id;
}

export async function chooseRadioKey(page: Page, radioId: string): Promise<void> {
  const group = await page.evaluate((id) => {
    const element = document.getElementById(id);
    return element instanceof HTMLInputElement ? element.name : null;
  }, radioId);
  if (group === null) throw new Error(`missing radio ${radioId}`);
  await tabUntil(page, (info) => info.type === 'radio' && info.name === group, `radio group ${group}`);
  let direction: 'ArrowRight' | 'ArrowLeft' = 'ArrowRight';
  for (let presses = 0; presses < 20; presses += 1) {
    const current = await focused(page);
    if (current.id === radioId) {
      await page.keyboard.press('Space');
      return;
    }
    await page.keyboard.press(direction);
    const next = await focused(page);
    if (next.id === current.id) {
      direction = direction === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
    }
  }
  throw new Error(`radio ${radioId} not reachable in group ${group}`);
}

export async function toggleCheckboxKey(page: Page, checkboxId: string): Promise<void> {
  await tabUntil(page, (info) => info.type === 'checkbox' && info.id === checkboxId, `checkbox ${checkboxId}`);
  await page.keyboard.press('Space');
}

export async function typeIntoKey(page: Page, inputId: string, text: string): Promise<void> {
  await tabUntil(
    page,
    (info) => (info.tag === 'input' || info.tag === 'textarea') && info.id === inputId,
    `field ${inputId}`,
  );
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.keyboard.press('Backspace');
  await page.keyboard.type(text);
}

export async function pressActionKey(page: Page, action: 'next' | 'back' | 'submit' | 'retry'): Promise<void> {
  await tabUntil(page, (info) => info.tag === 'button' && info.action === action, `button ${action}`);
  await page.keyboard.press('Enter');
}

export async function pressSummaryLinkKey(page: Page, text: string): Promise<void> {
  await tabUntil(
    page,
    (info) => info.tag === 'a' && info.className.includes('sv-error-summary-link') && info.text.includes(text),
    `error summary link "${text}"`,
  );
  await page.keyboard.press('Enter');
}

export async function expectPageHeadingFocused(page: Page, text: string): Promise<void> {
  const heading = page.locator('[data-sv-page-heading]');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveText(text);
}

export async function expectScreen(page: Page, heading: string, snapshot: string, leavingText?: string): Promise<void> {
  await expectPageHeadingFocused(page, heading);
  await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: snapshot });
  if (leavingText !== undefined) {
    await expect(page.locator('.sv-root')).not.toContainText(leavingText);
  }
  await expectNoHorizontalScroll(page, `screen "${heading}"`);
}

export async function expectInitialScreen(
  page: Page,
  heading: string,
  snapshot = 'sample-about-aria.txt',
): Promise<void> {
  const headingLocator = page.locator('[data-sv-page-heading]');
  await expect(headingLocator).toHaveText(heading);
  await expect(page.locator('.sv-root')).toMatchAriaSnapshot({ name: snapshot });
  await expectNoHorizontalScroll(page, `initial screen "${heading}"`);
}

export async function waitForSubmission(page: Page): Promise<unknown> {
  const output = page.locator('#submission');
  await expect(output).toBeVisible();
  await expect(output).toContainText('"definitionHash"');
  return output.evaluate((element) => JSON.parse(element.textContent ?? ''));
}

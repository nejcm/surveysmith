import { expect, test, type Page } from '@playwright/test';
import {
  checkA11y,
  chooseRadioKey,
  expectNoHorizontalScroll,
  focused,
  optionInputId,
  pressActionKey,
  pressSummaryLinkKey,
  tabUntil,
  waitForSubmission,
} from './helpers';

const prefix = 'sv-types-8b';

let loadCounter = 0;

async function loadTypes(page: Page, fragment = ''): Promise<void> {
  loadCounter += 1;
  await page.goto(
    `/e2e/harness.html?def=${encodeURIComponent('fixtures/valid/types-8b.yaml')}&load=${loadCounter}${fragment}`,
  );
  await page.waitForFunction(() => (globalThis as unknown as Record<string, unknown>).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(
    () => (globalThis as unknown as Record<string, unknown>).surveysmithE2eMountError ?? null,
  );
  expect(mountError).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

function encoded(value: unknown): string {
  return `#prefill=${encodeURIComponent(JSON.stringify(value))}`;
}

test.describe('phase 8b types', () => {
  test('renders, validates and completes keyboard-only with ranking moves, announcements and focus retained', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadTypes(page);
    expect(pageErrors).toEqual([]);
    await checkA11y(page, '8b initial');
    await expectNoHorizontalScroll(page, '8b initial');

    const nps = page.locator('[data-sv-id="recommend"]');
    await expect(nps.locator('input[type="radio"]')).toHaveCount(11);
    await expect(page.locator(`#${prefix}-recommend-opt-0`)).not.toBeChecked();
    const stars = page.locator('[data-sv-id="stars"]');
    await expect(stars.locator('input[type="radio"]')).toHaveCount(5);
    await expect(stars.getByRole('radio', { name: '3 of 5', exact: true })).toHaveCount(1);
    await expect(
      stars
        .locator('input[type="radio"]')
        .evaluateAll((nodes) => nodes.every((node) => !(node as HTMLInputElement).checked)),
    ).resolves.toBe(true);

    const priorities = page.locator('[data-sv-id="priorities"]');
    await expect(priorities.locator('ol li')).toHaveCount(3);
    await expect(
      priorities.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['speed', 'quality', 'cost']);
    await expect(page.locator(`#${prefix}-priorities-opt-0-up`)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator(`#${prefix}-priorities-opt-2-down`)).toHaveAttribute('aria-disabled', 'true');
    await expect(page.locator(`#${prefix}-priorities-opt-0-down`)).not.toHaveAttribute('aria-disabled', 'true');
    const status = priorities.locator('[role="status"]');
    await expect(status).toHaveText('');

    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    const links = page.locator('a.sv-error-summary-link');
    await expect(links).toHaveCount(3);
    await expect(links.nth(0)).toContainText('How likely are you to recommend us?: Answer this question.');
    await expect(links.nth(1)).toContainText('Rate your experience: Answer this question.');
    await expect(links.nth(2)).toContainText('Rank these priorities: Answer this question.');
    await checkA11y(page, '8b required errors');
    await expectNoHorizontalScroll(page, '8b required errors');

    await pressSummaryLinkKey(page, 'Rank these priorities: Answer this question.');
    expect((await focused(page)).id).toBe(`${prefix}-priorities-opt-0-down`);
    await expect(page.locator(`#${prefix}-priorities-opt-0-down`)).not.toHaveAttribute('aria-disabled', 'true');

    await chooseRadioKey(page, await optionInputId(page, 'recommend', '9'));
    await chooseRadioKey(page, await optionInputId(page, 'stars', '4'));

    const speedDown = `${prefix}-priorities-opt-0-down`;
    await tabUntil(page, (info) => info.tag === 'button' && info.id === speedDown, 'Speed move down');
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Item "Speed" moved to position 2 of 3');
    expect((await focused(page)).id).toBe(speedDown);
    await expect(
      priorities.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['quality', 'speed', 'cost']);

    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Item "Speed" moved to position 3 of 3');
    expect((await focused(page)).id).toBe(speedDown);
    await expect(page.locator(`#${speedDown}`)).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Item "Speed" moved to position 3 of 3');
    expect((await focused(page)).id).toBe(speedDown);
    await expect(
      priorities.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['quality', 'cost', 'speed']);

    const speedUp = `${prefix}-priorities-opt-0-up`;
    await tabUntil(page, (info) => info.tag === 'button' && info.id === speedUp, 'Speed move up');
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Item "Speed" moved to position 2 of 3');
    expect((await focused(page)).id).toBe(speedUp);
    await expect(
      priorities.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['quality', 'speed', 'cost']);
    await checkA11y(page, '8b ranking moved');

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('More detail');
    await checkA11y(page, '8b followup');
    await expectNoHorizontalScroll(page, '8b followup');
    await expect(page.locator(`#${prefix}-five_star-opt-6`)).toHaveAttribute('aria-label', '7 of 7');

    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      meta: { outcome: string };
    };
    expect(submission.meta.outcome).toBe('complete');
    expect(submission.answers).toEqual({
      recommend: 9,
      stars: 4,
      priorities: ['quality', 'speed', 'cost'],
    });
    for (const key of ['optional_nps', 'five_star', 'optional_rank']) {
      expect(submission.answers).not.toHaveProperty(key);
    }
    expect(pageErrors).toEqual([]);
  });

  test('nps 0 is answered, untouched optional types are absent, and prefills mark and reject values', async ({
    page,
  }) => {
    const valid = {
      recommend: 9,
      stars: 3,
      priorities: ['cost', 'speed', 'quality'],
      optional_nps: 7,
      five_star: 6,
      optional_rank: ['c', 'a', 'b'],
    };
    await loadTypes(page, encoded(valid));
    await expect(page.locator('[data-sv-notice="prefilled"]')).toContainText('6 answers were prefilled');
    await expect(page.locator(`#${prefix}-recommend-opt-9`)).toBeChecked();
    await expect(page.locator(`#${prefix}-recommend-opt-9`)).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(page.locator(`#${prefix}-stars-opt-2`)).toBeChecked();
    await expect(page.locator(`#${prefix}-stars-opt-2`)).toHaveAttribute('data-sv-prefilled', 'true');
    const priorities = page.locator('[data-sv-id="priorities"]');
    await expect(priorities).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(priorities.locator('ol')).toHaveAttribute('data-sv-prefilled', 'true');
    await expect(
      priorities.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['cost', 'speed', 'quality']);
    await checkA11y(page, '8b prefilled');

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('More detail');
    await expect(page.locator(`#${prefix}-optional_nps-opt-7`)).toBeChecked();
    await expect(page.locator(`#${prefix}-five_star-opt-5`)).toHaveAttribute('aria-label', '6 of 7');
    await expect(page.locator(`#${prefix}-five_star-opt-5`)).toBeChecked();
    const optionalRank = page.locator('[data-sv-id="optional_rank"]');
    await expect(
      optionalRank.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['c', 'a', 'b']);
    await pressActionKey(page, 'submit');
    const prefilledSubmission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(prefilledSubmission.answers).toEqual(valid);

    await loadTypes(
      page,
      encoded({ recommend: 11, stars: 8, priorities: ['cost', 'cost', 'quality'], optional_nps: 7 }),
    );
    await expect(page.locator('[data-sv-notice="prefill-rejected"]')).toContainText(
      '3 prefilled answers were invalid and ignored.',
    );
    await expect(page.locator('[data-sv-notice="prefilled"]')).toHaveText('1 answers were prefilled, please review');
    await expect(page.locator(`#${prefix}-recommend-opt-0`)).not.toBeChecked();
    await checkA11y(page, '8b rejected prefills');

    await loadTypes(page, encoded({ recommend: 0, stars: 1, priorities: ['speed', 'quality', 'cost'] }));
    await expect(page.locator(`#${prefix}-recommend-opt-0`)).toBeChecked();
    await expect(page.locator(`#${prefix}-recommend-opt-0`)).toHaveAttribute('data-sv-prefilled', 'true');
    await pressActionKey(page, 'submit');
    const zeroSubmission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(zeroSubmission.answers).toEqual({ recommend: 0, stars: 1, priorities: ['speed', 'quality', 'cost'] });
  });

  test('hidden branch answers stay in state and are dropped from the submission', async ({ page }) => {
    await loadTypes(
      page,
      encoded({
        recommend: 9,
        stars: 5,
        priorities: ['quality', 'speed', 'cost'],
        optional_nps: 7,
        five_star: 6,
        optional_rank: ['c', 'a', 'b'],
      }),
    );
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('More detail');
    await pressActionKey(page, 'back');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Feedback');
    await chooseRadioKey(page, await optionInputId(page, 'recommend', '8'));
    const retained = await page.evaluate(
      () =>
        (
          globalThis as unknown as {
            survey: { getState(): { answers: Record<string, unknown> } };
          }
        ).survey.getState().answers,
    );
    expect(retained).toMatchObject({ optional_nps: 7, five_star: 6, optional_rank: ['c', 'a', 'b'] });
    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submission.answers).toEqual({
      recommend: 8,
      stars: 5,
      priorities: ['quality', 'speed', 'cost'],
    });
  });

  test('scale options stay inside their boxes in LTR and RTL', async ({ page }) => {
    await loadTypes(page);
    const check = async (dir: 'ltr' | 'rtl') => {
      const { count, offenders } = await page.evaluate((direction) => {
        document.documentElement.dir = direction;
        const boxes = Array.from(document.querySelectorAll<HTMLElement>('.sv-scale .sv-option'));
        const found: Array<Record<string, unknown>> = [];
        for (const box of boxes) {
          const rect = box.getBoundingClientRect();
          const parentRect = box.parentElement?.getBoundingClientRect();
          const style = getComputedStyle(box);
          const inner = {
            left: rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft),
            right: rect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight),
            top: rect.top + parseFloat(style.borderTopWidth) + parseFloat(style.paddingTop),
            bottom: rect.bottom - parseFloat(style.borderBottomWidth) - parseFloat(style.paddingBottom),
          };
          if (
            parentRect &&
            (rect.left < parentRect.left - 0.5 ||
              rect.right > parentRect.right + 0.5 ||
              rect.top < parentRect.top - 0.5 ||
              rect.bottom > parentRect.bottom + 0.5)
          ) {
            found.push({ type: 'box-outside-parent', value: box.getAttribute('data-sv-value') });
          }
          if (box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1) {
            found.push({ type: 'scroll-overflow', value: box.getAttribute('data-sv-value') });
          }
          for (const child of Array.from(box.querySelectorAll<HTMLElement>('input, .sv-agree-value'))) {
            const childRect = child.getBoundingClientRect();
            if (
              childRect.left < inner.left - 0.5 ||
              childRect.right > inner.right + 0.5 ||
              childRect.top < inner.top - 0.5 ||
              childRect.bottom > inner.bottom + 0.5 ||
              childRect.left < rect.left - 0.5 ||
              childRect.right > rect.right + 0.5 ||
              childRect.top < rect.top - 0.5 ||
              childRect.bottom > rect.bottom + 0.5
            ) {
              found.push({
                type: 'child-outside-box',
                value: box.getAttribute('data-sv-value'),
                child: child.tagName.toLowerCase(),
                childRect: [childRect.left, childRect.top, childRect.right, childRect.bottom],
                boxRect: [rect.left, rect.top, rect.right, rect.bottom],
              });
            }
          }
        }
        return { count: boxes.length, offenders: found };
      }, dir);
      expect(count).toBeGreaterThanOrEqual(16);
      expect(offenders, `scale option overflow in ${dir}`).toEqual([]);
    };
    await check('ltr');
    await check('rtl');
    await page.evaluate(() => {
      document.documentElement.dir = '';
    });
  });

  test('ranking live region clears across Back/Next and visibleIf hide/show', async ({ page }) => {
    const prefilled = {
      recommend: 9,
      stars: 4,
      priorities: ['speed', 'quality', 'cost'],
      optional_nps: 7,
      five_star: 6,
      optional_rank: ['c', 'a', 'b'],
    };
    await loadTypes(page, encoded(prefilled));
    const prioritiesStatus = page.locator('[data-sv-id="priorities"] [role="status"]');
    await tabUntil(
      page,
      (info) => info.tag === 'button' && info.id === `${prefix}-priorities-opt-0-down`,
      'priorities Speed move down',
    );
    await page.keyboard.press('Enter');
    await expect(prioritiesStatus).toHaveText('Item "Speed" moved to position 2 of 3');
    await chooseRadioKey(page, await optionInputId(page, 'stars', '5'));
    await expect(prioritiesStatus).toHaveText('');
    const speedUp = page.locator(`#${prefix}-priorities-opt-0-up`);
    await speedUp.focus();
    await page.keyboard.press('Enter');
    await expect(prioritiesStatus).toHaveText('Item "Speed" moved to position 1 of 3');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('More detail');
    const optionalStatus = page.locator('[data-sv-id="optional_rank"] [role="status"]');
    await tabUntil(
      page,
      (info) => info.tag === 'button' && info.id === `${prefix}-optional_rank-opt-0-down`,
      'optional_rank Alpha move down',
    );
    await page.keyboard.press('Enter');
    await expect(optionalStatus).toHaveText('Item "Alpha" moved to position 3 of 3');
    await pressActionKey(page, 'back');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Feedback');
    await expect(prioritiesStatus).toHaveText('');
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('More detail');
    await expect(optionalStatus).toHaveText('');
    await pressActionKey(page, 'back');
    await chooseRadioKey(page, await optionInputId(page, 'recommend', '8'));
    await chooseRadioKey(page, await optionInputId(page, 'recommend', '9'));
    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('More detail');
    await expect(optionalStatus).toHaveText('');
  });

  test('programmatic setAnswer clears the live region so a repeated move mutates it', async ({ page }) => {
    await loadTypes(
      page,
      encoded({
        recommend: 9,
        stars: 4,
        priorities: ['speed', 'quality', 'cost'],
        optional_nps: 7,
        five_star: 6,
        optional_rank: ['c', 'a', 'b'],
      }),
    );
    const status = page.locator('[data-sv-id="priorities"] [role="status"]');
    await tabUntil(
      page,
      (info) => info.tag === 'button' && info.id === `${prefix}-priorities-opt-0-down`,
      'priorities Speed move down',
    );
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Item "Speed" moved to position 2 of 3');
    await page.evaluate(() => {
      (globalThis as unknown as { survey: { setAnswer(id: string, value: unknown): void } }).survey.setAnswer(
        'priorities',
        ['speed', 'quality', 'cost'],
      );
    });
    await expect(status).toHaveText('');
    await expect(
      page
        .locator('[data-sv-id="priorities"] ol li')
        .evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value'))),
    ).resolves.toEqual(['speed', 'quality', 'cost']);
    await page.evaluate(() => {
      const element = document.querySelector('[data-sv-id="priorities"] [role="status"]');
      const root = globalThis as unknown as { statusMutations: number };
      root.statusMutations = 0;
      if (element) {
        const observer = new MutationObserver((records) => {
          root.statusMutations += records.length;
        });
        observer.observe(element, { subtree: true, childList: true, characterData: true });
      }
    });
    await tabUntil(
      page,
      (info) => info.tag === 'button' && info.id === `${prefix}-priorities-opt-0-down`,
      'priorities Speed move down again',
    );
    await page.keyboard.press('Enter');
    await expect(status).toHaveText('Item "Speed" moved to position 2 of 3');
    expect(
      await page.evaluate(() => (globalThis as unknown as { statusMutations: number }).statusMutations),
    ).toBeGreaterThan(0);
  });

  test('destroy tears down ranking live state without remounting or throwing', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadTypes(page);
    await tabUntil(
      page,
      (info) => info.tag === 'button' && info.id === `${prefix}-priorities-opt-0-down`,
      'priorities Speed move down',
    );
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-sv-id="priorities"] [role="status"]')).toHaveText(
      'Item "Speed" moved to position 2 of 3',
    );
    await page.evaluate(() => {
      (globalThis as unknown as { mounted: { destroy(): void } }).mounted.destroy();
    });
    await expect(page.locator('.sv-root')).toHaveCount(0);
    await page.evaluate(() => {
      (globalThis as unknown as { survey: { setAnswer(id: string, value: unknown): void } }).survey.setAnswer(
        'priorities',
        ['cost', 'quality', 'speed'],
      );
    });
    expect(pageErrors).toEqual([]);
    await expect(page.locator('.sv-root')).toHaveCount(0);
  });
});

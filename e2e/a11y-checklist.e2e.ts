import { expect, test, type Page } from '@playwright/test';
import { pressActionKey, pressSummaryLinkKey, tabUntil } from './helpers';

type PageGlobals = {
  surveysmithE2eMounted?: boolean;
  surveysmithE2eMountError?: string;
  survey: { getState(): { answers: Record<string, unknown> } };
};

test.beforeEach(async ({ page: _page }, testInfo) => {
  test.skip(!testInfo.project.name.endsWith('-desktop'), 'checklist semantics run once per engine and adapter');
});

async function loadHarness(page: Page, defPath: string): Promise<void> {
  await page.goto(`/e2e/harness.html?def=${encodeURIComponent(defPath)}`);
  await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
  expect(await page.evaluate(() => (globalThis as unknown as PageGlobals).surveysmithE2eMountError ?? null)).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

function answer(page: Page, id: string): Promise<unknown> {
  return page.evaluate((key) => (globalThis as unknown as PageGlobals).survey.getState().answers[key], id);
}

function question(page: Page, id: string) {
  return page.locator(`[data-sv-id="${id}"]`);
}

test.describe('manual a11y checklist, mechanical part', () => {
  test('single Other, multi None and grid rows expose names and states', async ({ page }) => {
    await loadHarness(page, 'fixtures/valid/choice-questions.yaml');

    const single = question(page, 'pick_one');
    const otherField = single.locator('[data-sv-other-input="pick_one"]');
    await expect(otherField).toBeHidden();
    await expect(otherField).toBeDisabled();
    await single.getByRole('radio', { name: 'Alpha', exact: true }).check();
    await single.getByRole('radio', { name: 'Other', exact: true }).check();
    await expect(single.getByRole('radio', { name: 'Other', exact: true })).toBeChecked();
    await expect(single.getByRole('radio', { checked: true })).toHaveCount(1);
    const otherText = single.getByRole('textbox', { name: 'Other (please specify)' });
    await expect(otherText).toBeVisible();
    await expect(otherText).toBeEnabled();

    const multi = question(page, 'pick_many');
    await multi.getByRole('checkbox', { name: 'One', exact: true }).check();
    await multi.getByRole('checkbox', { name: 'Two', exact: true }).check();
    await expect(multi.getByRole('checkbox', { checked: true })).toHaveCount(2);
    await multi.getByRole('checkbox', { name: 'None', exact: true }).check();
    await expect(multi.getByRole('checkbox', { name: 'None', exact: true })).toBeChecked();
    await expect(multi.getByRole('checkbox', { name: 'One', exact: true })).not.toBeChecked();
    await expect(multi.getByRole('checkbox', { name: 'Two', exact: true })).not.toBeChecked();

    const singleGrid = page.getByRole('group', { name: 'Single grid' });
    const speed = singleGrid.getByRole('group', { name: 'Speed', exact: true });
    const quality = singleGrid.getByRole('group', { name: 'Quality', exact: true });
    await expect(speed.getByRole('radio')).toHaveCount(2);
    await speed.getByRole('radio', { name: 'High', exact: true }).check();
    await quality.getByRole('radio', { name: 'Low', exact: true }).check();
    await speed.getByRole('radio', { name: 'Low', exact: true }).check();
    await expect(speed.getByRole('radio', { name: 'High', exact: true })).not.toBeChecked();
    await expect(quality.getByRole('radio', { name: 'Low', exact: true })).toBeChecked();
    expect(await answer(page, 'matrix_single')).toEqual({ speed: 'low', quality: 'low' });

    const read = page.getByRole('group', { name: 'Multi grid' }).getByRole('group', { name: 'Read', exact: true });
    await read.getByRole('checkbox', { name: 'Write', exact: true }).check();
    await read.getByRole('checkbox', { name: 'Review', exact: true }).check();
    await expect(read.getByRole('checkbox', { checked: true })).toHaveCount(2);
  });

  test('info, text, longtext and agree expose headings, labels and values', async ({ page }) => {
    await loadHarness(page, 'fixtures/valid/text-and-scale.yaml');

    const info = question(page, 'intro');
    await expect(info.getByRole('heading', { name: 'Before you start' })).toBeVisible();
    await expect(info).toContainText('This block has no answer.');
    await expect(info.locator('input, select, textarea, button')).toHaveCount(0);

    const name = page.getByRole('textbox', { name: /^Short answer/ });
    await name.fill('Ada');
    await expect(name).toHaveValue('Ada');

    const comments = page.getByRole('textbox', { name: /^Anything else\?/ });
    expect(await comments.evaluate((element) => element.tagName)).toBe('TEXTAREA');
    await comments.fill('line one\nline two');
    await expect(comments).toHaveValue('line one\nline two');
    expect(await answer(page, 'comments')).toBe('line one\nline two');

    const agree = question(page, 'agreement');
    for (const label of ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree', "Don't know"]) {
      await expect(agree.getByRole('radio', { name: label, exact: true })).toHaveCount(1);
    }
    await agree.getByRole('radio', { name: 'Neutral', exact: true }).check();
    await expect(agree.getByRole('radio', { checked: true })).toHaveCount(1);
    await expect(agree.getByRole('radio', { name: 'Neutral', exact: true })).toBeChecked();
  });

  test('dropdown, number, boolean, date and slider expose names, values and error recovery', async ({ page }) => {
    await loadHarness(page, 'fixtures/valid/types-8a.yaml');

    const country = page.getByRole('combobox', { name: /^Country/ });
    await expect(country).toHaveValue('');
    expect(await country.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.text)).toBe(
      'Select an option',
    );
    await country.selectOption({ label: 'Slovenia' });
    expect(await country.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.text)).toBe(
      'Slovenia',
    );

    const visited = page.locator('#sv-types-8a-visited-input');
    await expect(visited).toHaveAccessibleName(/^When did you last visit\?/);
    await visited.fill('2024-02-29');
    await expect(visited).toHaveValue('2024-02-29');

    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await pressSummaryLinkKey(page, 'Age: ');
    const age = page.getByRole('spinbutton', { name: /^Age/ });
    await expect(age).toBeFocused();
    await expect(age).toBeInViewport();
    await expect(age).toHaveAttribute('aria-invalid', 'true');
    await expect(age).toHaveAccessibleDescription(/Answer this question\./);
    await age.fill('42');
    await expect(age).toHaveValue('42');
    await pressActionKey(page, 'submit');
    await expect(page.locator('a.sv-error-summary-link', { hasText: 'Age: ' })).toHaveCount(0);
    await expect(age).not.toHaveAttribute('aria-invalid', 'true');

    const subscribed = page.getByRole('group', { name: /^Subscribe to updates/ });
    await subscribed.getByRole('radio', { name: 'Yes', exact: true }).check();
    await subscribed.getByRole('radio', { name: 'No', exact: true }).check();
    await expect(subscribed.getByRole('radio', { name: 'No', exact: true })).toBeChecked();
    await expect(subscribed.getByRole('radio', { name: 'Yes', exact: true })).not.toBeChecked();

    const slider = page.getByRole('slider', { name: /^Satisfaction/ });
    const output = page.locator('#sv-types-8a-satisfaction-value');
    const none = page.getByRole('checkbox', { name: /^No answer Satisfaction/ });
    await expect(slider).toHaveAttribute('aria-valuetext', 'No answer');
    await none.uncheck();
    await expect(slider).toHaveValue('0');
    await expect(output).toHaveText('0');
    expect(await answer(page, 'satisfaction')).toBe(0);
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', '5');
    await expect(output).toHaveText('5');
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuetext', '10');
    await expect(output).toHaveText('10');
    await none.check();
    await expect(slider).toHaveAttribute('aria-valuetext', 'No answer');
    await expect(output).toHaveText('No answer');
    expect(await answer(page, 'satisfaction')).toBeUndefined();
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link', { hasText: 'Satisfaction: ' })).toHaveCount(1);
  });

  test('NPS zero counts as an answer, rating names its choice and ranking boundary buttons keep order', async ({
    page,
  }) => {
    await loadHarness(page, 'fixtures/valid/types-8b.yaml');

    const stars = question(page, 'stars');
    await stars.getByRole('radio', { name: '3 of 5', exact: true }).check();
    await expect(stars.getByRole('radio', { checked: true })).toHaveCount(1);
    await expect(stars.getByRole('radio', { name: '3 of 5', exact: true })).toBeChecked();

    const priorities = question(page, 'priorities');
    for (const label of ['Speed', 'Quality', 'Cost']) {
      await expect(priorities.getByRole('button', { name: `Move up ${label}`, exact: true })).toHaveCount(1);
      await expect(priorities.getByRole('button', { name: `Move down ${label}`, exact: true })).toHaveCount(1);
    }
    const order = () =>
      priorities.locator('ol li').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-sv-value')));
    const firstUp = priorities.getByRole('button', { name: 'Move up Speed', exact: true });
    await expect(firstUp).toHaveAttribute('aria-disabled', 'true');
    const firstUpId = await firstUp.getAttribute('id');
    await tabUntil(page, (info) => info.tag === 'button' && info.id === firstUpId, 'Move up Speed');
    await page.keyboard.press('Enter');
    await expect(firstUp).toBeFocused();
    expect(await order()).toEqual(['speed', 'quality', 'cost']);
    expect(await answer(page, 'priorities')).toBeUndefined();

    const nps = question(page, 'recommend');
    const zero = nps.getByRole('radio', { name: '0', exact: true });
    const npsError = page.locator('a.sv-error-summary-link', { hasText: 'How likely are you to recommend us?: ' });
    await expect(nps.getByRole('radio')).toHaveCount(11);
    await expect(nps.getByRole('radio', { checked: true })).toHaveCount(0);
    await pressActionKey(page, 'submit');
    await expect(npsError).toHaveCount(1);
    await zero.check();
    await expect(zero).toBeChecked();
    await expect(nps.getByRole('radio', { checked: true })).toHaveCount(1);
    expect(await answer(page, 'recommend')).toBe(0);
    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(npsError).toHaveCount(0);
  });

  test('without an exit hook Next reaches the next heading with no inert page or skip animations toggle', async ({
    page,
  }) => {
    await loadHarness(page, 'e2e/fixtures/exit-survey.json');
    await expect(page.getByRole('checkbox', { name: 'Skip animations' })).toHaveCount(0);
    await question(page, 'q1').getByRole('radio', { name: 'A', exact: true }).check();
    await pressActionKey(page, 'next');
    const heading = page.locator('[data-sv-page-heading]');
    await expect(heading).toBeFocused();
    await expect(heading).toHaveText('Two');
    await expect(page.locator('[inert], [aria-hidden="true"][data-sv-page]')).toHaveCount(0);
  });
});

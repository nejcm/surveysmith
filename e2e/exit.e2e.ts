import { expect, test, type Page } from '@playwright/test';
import {
  checkA11y,
  chooseRadioKey,
  expectNoHorizontalScroll,
  expectPageHeadingFocused,
  gridInputId,
  optionInputId,
  pressActionKey,
  toggleCheckboxKey,
  typeIntoKey,
  waitForSubmission,
} from './helpers';

type ExitLogEntry = {
  type: string;
  from?: number;
  to?: number;
  direction?: string;
  tag?: string;
  className?: string;
  inert?: boolean;
  inertProperty?: boolean;
  ariaHidden?: string | null;
  containsActive?: boolean;
  questionId?: string | null;
  id?: string;
  time?: number;
};

type PageGlobals = {
  exitLog?: ExitLogEntry[];
  fadeEvents?: string[];
  exitPendingTimeouts?: () => number;
  survey?: {
    getState(): {
      page: { sections: string[]; questions: string[] };
      answers: Record<string, unknown>;
      errors?: Record<string, unknown>;
      status: string;
    };
  };
  mounted?: { setMotion(enabled: boolean): void; destroy(): void };
};

async function loadExit(page: Page, query = ''): Promise<void> {
  await page.goto(`/e2e/exit.html${query === '' ? '' : `?${query}`}`);
  await expect(page.locator('.sv-root')).toBeVisible();
  await expect.poll(() => page.evaluate(() => (globalThis as unknown as PageGlobals).exitLog !== undefined)).toBe(true);
}

async function exitLog(page: Page): Promise<ExitLogEntry[]> {
  return page.evaluate(() => (globalThis as unknown as PageGlobals).exitLog ?? []);
}

async function choose(page: Page, questionId: string, value: string): Promise<void> {
  const id = await optionInputId(page, questionId, value);
  await page.locator(`#${id}`).check();
}

async function watchFade(page: Page): Promise<void> {
  await page.evaluate(() => {
    const globals = globalThis as unknown as PageGlobals;
    globals.fadeEvents = [];
    document.addEventListener('animationstart', (event) => {
      if (event.target instanceof Element && event.target.classList.contains('sv-root')) {
        globals.fadeEvents?.push(event.animationName);
      }
    });
  });
}

async function fadeEvents(page: Page): Promise<string[]> {
  return page.evaluate(() => (globalThis as unknown as PageGlobals).fadeEvents ?? []);
}

test.describe('exit hook', () => {
  test('commits first, marks leaving inert and skips a never-resolving onExit after the timeout', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'mode=never&timeout=400');
    await choose(page, 'q1', 'a');
    const started = await page.evaluate(() => performance.now());
    await page.locator('button[data-sv-action="next"]').click();

    const pending = await exitLog(page);
    const onExit = pending.filter((entry) => entry.type === 'onExit');
    expect(onExit).toHaveLength(1);
    expect(onExit[0]).toMatchObject({
      from: 0,
      to: 1,
      direction: 'next',
      tag: 'section',
      className: 'sv-page',
      inert: true,
      inertProperty: true,
      ariaHidden: 'true',
      containsActive: false,
      questionId: 'q1',
    });
    const types = pending.map((entry) => entry.type);
    const committedIndex = types.indexOf('answer-committed');
    const stepIndex = types.indexOf('step-changed');
    const exitIndex = types.indexOf('onExit');
    expect(committedIndex).toBeGreaterThanOrEqual(0);
    expect(committedIndex).toBeLessThan(stepIndex);
    expect(stepIndex).toBeLessThan(exitIndex);

    const stored = await page.evaluate(() => {
      const state = (globalThis as unknown as PageGlobals).survey?.getState();
      return state === undefined ? null : { sections: state.page.sections, answers: state.answers };
    });
    expect(stored).toEqual({ sections: ['two'], answers: { q1: 'a' } });

    const leaving = page.locator('[data-sv-page]');
    await expect(leaving).toHaveAttribute('inert', '');
    await expect(leaving).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('One');
    await checkA11y(page, 'during exit timeout wait');

    await expectPageHeadingFocused(page, 'Two');
    const finished = await page.evaluate(() => performance.now());
    expect(finished - started).toBeGreaterThanOrEqual(350);
    await expect(leaving).not.toHaveAttribute('inert', '');
    await expect(leaving).not.toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('.sv-root')).not.toContainText('First?');
    await page.evaluate(() => {
      const stale = (globalThis as unknown as { lastExitEl?: Element }).lastExitEl;
      stale?.setAttribute('data-stale', 'true');
    });
    await expect(page.locator('[data-sv-page]')).not.toHaveAttribute('data-stale', 'true');
    await checkA11y(page, 'after exit timeout');
    await expectNoHorizontalScroll(page, 'after exit timeout');
    expect(pageErrors).toEqual([]);
  });

  test('a rejecting onExit moves on at once without an unhandled rejection', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'mode=reject&timeout=5000');
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    const log = await exitLog(page);
    expect(log.filter((entry) => entry.type === 'onExit')).toHaveLength(1);
    await checkA11y(page, 'after rejected exit');
    expect(pageErrors).toEqual([]);
  });

  test('destroying mid-exit keeps committed state and cancels the pending exit', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'mode=never&timeout=100');
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    const result = await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const state = globals.survey?.getState();
      const log = globals.exitLog ?? [];
      globals.mounted?.destroy();
      return {
        sections: state?.page.sections ?? [],
        answers: state?.answers ?? {},
        hasOnExit: log.some((entry) => entry.type === 'onExit'),
      };
    });
    expect(result).toEqual({ sections: ['two'], answers: { q1: 'a' }, hasOnExit: true });
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 150)));
    await expect(page.locator('.sv-root')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('reduced motion skips onExit and runs the plain CSS fade; unstyled mode has no fade', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loadExit(page, 'mode=never&timeout=5000');
    await watchFade(page);
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toEqual([]);
    await expect.poll(() => fadeEvents(page)).toContain('sv-fade');
    await expect(page.locator('.sv-root')).not.toHaveClass(/sv-fade/);
    await checkA11y(page, 'reduced motion after fade');

    await loadExit(page, 'mode=never&timeout=5000&unstyled=1');
    await watchFade(page);
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toEqual([]);
    expect(await fadeEvents(page)).toEqual([]);
    await expect(page.locator('.sv-root')).not.toHaveClass(/sv-fade/);
    await expect(page.locator('.sv-root')).toHaveClass(/sv-unstyled/);
  });

  test('the skip animations toggle and setMotion(false) avoid onExit and fade', async ({ page }) => {
    await loadExit(page, 'mode=never&timeout=5000');
    const toggle = page.getByRole('checkbox', { name: 'Skip animations' });
    await expect(toggle).not.toBeChecked();
    await page.evaluate(() => (globalThis as unknown as PageGlobals).mounted?.setMotion(false));
    await expect(toggle).toBeChecked();
    await page.evaluate(() => (globalThis as unknown as PageGlobals).mounted?.setMotion(true));
    await expect(toggle).not.toBeChecked();
    await toggle.check();
    await expect(toggle).toBeChecked();
    await watchFade(page);
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toEqual([]);
    await expect.poll(() => fadeEvents(page)).toContain('sv-fade');
    await expect(page.getByRole('checkbox', { name: 'Skip animations' })).toBeChecked();
    await expect(page.locator('.sv-root')).not.toHaveClass(/sv-fade/);
    await checkA11y(page, 'after skipping animations');

    await page.evaluate(() => (globalThis as unknown as PageGlobals).mounted?.setMotion(true));
    await expect(page.getByRole('checkbox', { name: 'Skip animations' })).not.toBeChecked();
    await choose(page, 'q2', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(1);
    await page.evaluate(() => (globalThis as unknown as PageGlobals).mounted?.setMotion(false));
    await expectPageHeadingFocused(page, 'Three');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(1);
    await expect(page.getByRole('checkbox', { name: 'Skip animations' })).toBeChecked();
  });

  test('Back during an exit cancels the wait and returns to the previous screen with answers kept', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'mode=quick&timeout=5000');
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    await choose(page, 'q2', 'b');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('never');
    });
    await page.locator('button[data-sv-action="next"]').click();
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(2);

    await page.getByRole('button', { name: 'Back' }).click();
    await expectPageHeadingFocused(page, 'Two');
    await expect(page.locator(`#${await optionInputId(page, 'q2', 'b')}`)).toBeChecked();
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(2);
    const stored = await page.evaluate(() => {
      const state = (globalThis as unknown as PageGlobals).survey?.getState();
      return state === undefined ? null : { sections: state.page.sections, answers: state.answers };
    });
    expect(stored).toEqual({ sections: ['two'], answers: { q1: 'a', q2: 'b' } });
    await expect(page.locator('[data-sv-page]')).not.toHaveAttribute('inert', '');
    await checkA11y(page, 'after Back during exit');

    await page.locator('button[data-sv-action="next"]').click();
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(3);
    await page.evaluate(() => {
      const survey = (globalThis as unknown as PageGlobals).survey as unknown as { back(): void } | undefined;
      survey?.back();
    });
    await expectPageHeadingFocused(page, 'Two');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(3);
    expect(pageErrors).toEqual([]);
  });

  test('a click during an exit skips the effect at once', async ({ page }) => {
    await loadExit(page, 'mode=quick&timeout=5000');
    await choose(page, 'q1', 'a');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('never');
    });
    await page.locator('button[data-sv-action="next"]').click();
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(1);
    const started = await page.evaluate(() => performance.now());
    await page.locator('.sv-title').click();
    await expectPageHeadingFocused(page, 'Two');
    const finished = await page.evaluate(() => performance.now());
    expect(finished - started).toBeLessThan(1000);
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(1);
  });

  test('Enter and Tab during an exit are not swallowed', async ({ page }) => {
    await loadExit(page, 'mode=quick&timeout=5000');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('never');
    });
    await choose(page, 'q1', 'a');
    const next = page.locator('button[data-sv-action="next"]');
    await next.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(1);
    await page.keyboard.press('Enter');
    await expectPageHeadingFocused(page, 'Two');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(1);
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);

    await choose(page, 'q2', 'a');
    await next.focus();
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(2);
    await page.keyboard.press('Tab');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Three');
    await expect(page.locator(`#${await optionInputId(page, 'q3', 'a')}`)).toBeFocused();
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(2);
  });

  test('Back during the final Submit exit still submits the response', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'mode=quick&timeout=5000');
    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    await choose(page, 'q2', 'b');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Three');
    await choose(page, 'q3', 'a');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('never');
    });
    await page.locator('button[data-sv-action="submit"]').click();
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(3);
    await page.getByRole('button', { name: 'Back' }).click();
    await expectPageHeadingFocused(page, 'Thank you');
    const submission = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      meta: { outcome: string };
    };
    expect(submission.answers).toEqual({ q1: 'a', q2: 'b', q3: 'a' });
    expect(submission.meta.outcome).toBe('complete');
    await checkA11y(page, 'after Back during final Submit exit');
    expect(pageErrors).toEqual([]);
  });

  test('synchronous destroy or survey.back inside onExit cancels the timer and suppresses stale reveals', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'mode=quick&timeout=1000');
    await choose(page, 'q1', 'a');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('sync-destroy');
    });
    await page.locator('button[data-sv-action="next"]').click();
    await expect(page.locator('.sv-root')).toHaveCount(0);
    const pendingAfterDestroy = await page.evaluate(() =>
      (globalThis as unknown as PageGlobals).exitPendingTimeouts?.(),
    );
    expect(pendingAfterDestroy).toBe(0);

    await loadExit(page, 'mode=quick&timeout=200');
    await choose(page, 'q1', 'a');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('sync-back');
    });
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'One');
    const optionB = await optionInputId(page, 'q1', 'b');
    await page.locator(`#${optionB}`).check();
    await expect(page.locator(`#${optionB}`)).toBeFocused();
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 350)));
    await expect(page.locator(`#${optionB}`)).toBeFocused();
    const pendingAfterBack = await page.evaluate(() => (globalThis as unknown as PageGlobals).exitPendingTimeouts?.());
    expect(pendingAfterBack).toBe(0);
    expect(pageErrors).toEqual([]);
  });

  test('Enter on the focused skip animations checkbox during an exit skips it', async ({ page }) => {
    await loadExit(page, 'mode=quick&timeout=5000');
    await choose(page, 'q1', 'a');
    await page.evaluate(() => {
      const globals = globalThis as unknown as { setExitMode?: (mode: string) => void };
      globals.setExitMode?.('never');
    });
    await page.locator('button[data-sv-action="next"]').click();
    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(1);
    const toggle = page.getByRole('checkbox', { name: 'Skip animations' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expectPageHeadingFocused(page, 'Two');
    await expect(toggle).not.toBeChecked();
  });

  test('sample survey keyboard-only paths pass with an onExit timed out on every step', async ({ page }) => {
    const prefix = 'sv-sample-survey';
    const fieldId = (suffix: string): string => `${prefix}-${suffix}`;
    const chooseOption = async (questionId: string, value: string): Promise<void> => {
      await chooseRadioKey(page, await optionInputId(page, questionId, value));
    };
    const loadSample = async (): Promise<void> => {
      await page.goto('/e2e/exit.html?def=examples/sample-survey/survey.yaml&mode=never&timeout=120');
      await expect(page.locator('.sv-root')).toBeVisible();
    };

    await loadSample();
    await checkA11y(page, 'exit about initial');
    await chooseOption('transport', 'car');
    await chooseOption('visits', 'never');
    await typeIntoKey(page, fieldId('email-input'), 'never@example.com');
    await pressActionKey(page, 'next');
    await expectPageHeadingFocused(page, 'Future visits');
    await checkA11y(page, 'exit future visits page');
    await expectNoHorizontalScroll(page, 'exit future visits page');
    await chooseOption('incentive', 'parking');
    await typeIntoKey(page, fieldId('final_note-input'), 'shopping section was skipped');
    await pressActionKey(page, 'next');
    await expectPageHeadingFocused(page, 'Before you go');
    await checkA11y(page, 'exit closing page');
    await typeIntoKey(page, fieldId('note-input'), 'path A closing note');
    await pressActionKey(page, 'submit');
    await expectPageHeadingFocused(page, 'Thanks for the feedback');
    await checkA11y(page, 'exit ending screen');
    const submissionA = (await waitForSubmission(page)) as {
      answers: Record<string, unknown>;
      meta: { outcome: string };
    };
    expect(submissionA.answers).toEqual({
      transport: 'car',
      visits: 'never',
      email: 'never@example.com',
      incentive: 'parking',
      final_note: 'shopping section was skipped',
      note: 'path A closing note',
    });
    expect(submissionA.meta.outcome).toBe('complete');
    expect((await exitLog(page)).filter((entry) => entry.type === 'onExit')).toHaveLength(3);

    await loadSample();
    await chooseOption('transport', 'walk');
    await chooseOption('visits', 'rarely');
    await pressActionKey(page, 'next');
    await expectPageHeadingFocused(page, 'Before you go');
    await checkA11y(page, 'exit closing page jump');
    await typeIntoKey(page, fieldId('note-input'), 'path B closing note');
    await pressActionKey(page, 'submit');
    await expectPageHeadingFocused(page, 'Thanks for the feedback');
    await waitForSubmission(page);

    await loadSample();
    await chooseOption('transport', 'bicycle');
    await chooseOption('visits', 'weekly');
    await pressActionKey(page, 'next');
    await expectPageHeadingFocused(page, 'Shopping at the market');
    await checkA11y(page, 'exit shopping page');
    await toggleCheckboxKey(page, await optionInputId(page, 'stalls', 'bakery'));
    await chooseRadioKey(page, await gridInputId(page, 'ratings', 'variety', 'good'));
    await chooseRadioKey(page, await gridInputId(page, 'ratings', 'freshness', 'ok'));
    await chooseRadioKey(page, await gridInputId(page, 'ratings', 'prices', 'great'));
    await chooseRadioKey(page, fieldId('hours_fit-3'));
    await typeIntoKey(page, fieldId('shopping_note-input'), 'More shade');
    await pressActionKey(page, 'next');
    await expectPageHeadingFocused(page, 'Future visits');
    await checkA11y(page, 'exit future visits page full');
    await chooseOption('incentive', 'hours');
    await typeIntoKey(page, fieldId('followup-input'), 'Open until noon');
    await typeIntoKey(page, fieldId('final_note-input'), 'path C closing note');
    await pressActionKey(page, 'next');
    await expectPageHeadingFocused(page, 'Before you go');
    await checkA11y(page, 'exit closing page full');
    await typeIntoKey(page, fieldId('note-input'), 'path C closing note');
    await pressActionKey(page, 'submit');
    await expectPageHeadingFocused(page, 'Thanks for the feedback');
    await checkA11y(page, 'exit ending full');
    const submissionC = (await waitForSubmission(page)) as { answers: Record<string, unknown> };
    expect(submissionC.answers).toEqual({
      transport: 'bicycle',
      visits: 'weekly',
      stalls: ['bakery'],
      ratings: { variety: 'good', freshness: 'ok', prices: 'great' },
      hours_fit: 3,
      shopping_note: 'More shade',
      incentive: 'hours',
      followup: 'Open until noon',
      final_note: 'path C closing note',
      note: 'path C closing note',
    });
    const fullLog = await exitLog(page);
    const exits = fullLog.filter((entry) => entry.type === 'onExit');
    expect(exits.length).toBe(4);
    expect(exits.every((entry) => entry.inert === true && entry.ariaHidden === 'true')).toBe(true);
  });

  test('fade ignores bubbled animationend events and detaches prior pending listeners', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await loadExit(page, 'mode=never&timeout=5000');
    await page.addStyleTag({ content: '.sv-fade { animation: none !important; }' });
    await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('.sv-root');
      if (!root) throw new Error('missing .sv-root');
      const active = new Set<EventListenerOrEventListenerObject>();
      const origAdd = EventTarget.prototype.addEventListener;
      const origRemove = EventTarget.prototype.removeEventListener;
      root.addEventListener = function (
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | AddEventListenerOptions,
      ) {
        if (type === 'animationend' && listener !== null) active.add(listener);
        origAdd.call(this, type, listener, options);
      };
      root.removeEventListener = function (
        type: string,
        listener: EventListenerOrEventListenerObject | null,
        options?: boolean | EventListenerOptions,
      ) {
        if (type === 'animationend' && listener !== null) active.delete(listener);
        origRemove.call(this, type, listener, options);
      };
      (globalThis as unknown as { fadeListenerCount?: () => number }).fadeListenerCount = () => active.size;
    });

    const listenerCount = () =>
      page.evaluate(() => (globalThis as unknown as { fadeListenerCount: () => number }).fadeListenerCount());

    await choose(page, 'q1', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Two');
    await expect(page.locator('.sv-root')).toHaveClass(/sv-fade/);
    expect(await listenerCount()).toBe(1);

    await page.evaluate(() => {
      const heading = document.querySelector('[data-sv-page-heading]');
      heading?.dispatchEvent(new Event('animationend', { bubbles: true }));
    });
    await expect(page.locator('.sv-root')).toHaveClass(/sv-fade/);
    expect(await listenerCount()).toBe(1);

    await choose(page, 'q2', 'a');
    await page.locator('button[data-sv-action="next"]').click();
    await expectPageHeadingFocused(page, 'Three');
    await expect(page.locator('.sv-root')).toHaveClass(/sv-fade/);
    expect(await listenerCount()).toBe(1);

    await page.evaluate(() => {
      const root = document.querySelector('.sv-root');
      root?.dispatchEvent(new Event('animationend', { bubbles: true }));
    });
    await expect(page.locator('.sv-root')).not.toHaveClass(/sv-fade/);
    expect(await listenerCount()).toBe(0);
  });

  test('blocked bad input on Next runs no onExit, focuses the error summary and recovers on valid input', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(error.message));
    await loadExit(page, 'def=fixtures%2Fvalid%2Ftypes-8a.yaml&mode=never&timeout=250');
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Details');

    await page.locator('#sv-types-8a-country-input').selectOption('si');
    await page.locator('[data-sv-id="subscribed"] input[type="radio"][value="true"]').check();
    await page.locator('#sv-types-8a-visited-input').fill('2024-02-29');
    await page.locator('#sv-types-8a-satisfaction-none').uncheck();

    const ageInput = page.locator('#sv-types-8a-age-input');
    await ageInput.focus();
    await page.keyboard.type('1e');
    expect(await ageInput.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    await pressActionKey(page, 'next');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('[data-sv-page-heading]')).toHaveText('Details');
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toContainText('Age: Enter a valid answer.');
    await expect(page.locator('[data-sv-page]')).not.toHaveAttribute('inert', '');
    await expect(page.locator('[data-sv-page]')).not.toHaveAttribute('aria-hidden', 'true');

    const logAfterBlocked = await exitLog(page);
    expect(logAfterBlocked.filter((entry) => entry.type === 'onExit')).toHaveLength(0);
    expect(logAfterBlocked.filter((entry) => entry.type === 'step-changed')).toHaveLength(0);
    expect(logAfterBlocked.filter((entry) => entry.type === 'answer-committed')).toHaveLength(0);
    expect(await page.evaluate(() => (globalThis as unknown as PageGlobals).exitPendingTimeouts?.())).toBe(0);
    expect(await page.evaluate(() => (globalThis as unknown as PageGlobals).survey?.getState().errors)).toEqual({
      age: [{ code: 'submission/wrong-shape', severity: 'error', path: '/answers/age', message: 'wrong-shape' }],
    });

    await ageInput.focus();
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
    await page.keyboard.press('Backspace');
    await ageInput.fill('30');
    await pressActionKey(page, 'next');

    await expect.poll(async () => (await exitLog(page)).filter((entry) => entry.type === 'onExit').length).toBe(1);
    await expect(page.locator('[data-sv-id="visits"]')).toBeVisible();
    await expect(page.locator('[data-sv-page-heading]')).toBeFocused();
    expect(pageErrors).toEqual([]);
  });
});

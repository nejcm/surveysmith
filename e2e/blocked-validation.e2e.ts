import { expect, test, type Page } from '@playwright/test';
import type { AnswerCommittedEvent, State, StepChangedEvent, Submission, Survey } from '../packages/core/dist/index.js';
import { pressActionKey, waitForSubmission } from './helpers';

type BlockedSnapshot = Pick<State, 'status' | 'errors'>;
type BlockedLog = {
  snapshots: BlockedSnapshot[];
  steps: StepChangedEvent[];
  commits: AnswerCommittedEvent[];
};
type CorrectionCall = { optNum: unknown; errorKeys: string[] };
type PageGlobals = {
  surveysmithE2eMounted?: boolean;
  surveysmithE2eMountError?: string;
  survey: Survey;
  blockedLog?: BlockedLog;
  correctionCalls?: CorrectionCall[];
};

async function loadInputValidity(page: Page): Promise<void> {
  await page.goto('/e2e/harness.html?def=e2e%2Ffixtures%2Finput-validity.json');
  await page.waitForFunction(() => (globalThis as unknown as PageGlobals).surveysmithE2eMounted === true);
  const mountError = await page.evaluate(() => (globalThis as unknown as PageGlobals).surveysmithE2eMountError ?? null);
  expect(mountError).toBeNull();
  await expect(page.locator('.sv-root')).toBeVisible();
}

test.describe('blocked input delegation through core', () => {
  test('blocked submit delegates to core state.errors, notifies subscribers and recovers', async ({ page }) => {
    await loadInputValidity(page);
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');

    const input = page.locator('#sv-input-validity-opt_num-input');
    await input.focus();
    await page.keyboard.type('1e');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const log: BlockedLog = { snapshots: [], steps: [], commits: [] };
      globals.blockedLog = log;
      globals.survey.subscribe((next) => {
        log.snapshots.push({ status: next.status, errors: next.errors });
      });
      globals.survey.on('step-changed', (event) => log.steps.push(event));
      globals.survey.on('answer-committed', (event) => log.commits.push(event));
    });

    await pressActionKey(page, 'submit');
    await expect(page.locator('[data-sv-error-summary]')).toBeFocused();
    await expect(page.locator('a.sv-error-summary-link')).toHaveCount(1);
    await expect(page.locator('a.sv-error-summary-link')).toContainText('Optional number: Enter a valid answer.');
    await expect(page.locator('#submission')).toBeHidden();

    const blockedReport = await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const current = globals.survey.getState();
      const log = globals.blockedLog!;
      return {
        status: current.status,
        errors: current.errors,
        snapshots: log.snapshots,
        steps: log.steps,
        commits: log.commits,
      };
    });
    const expectedErrors = {
      opt_num: [
        { code: 'submission/wrong-shape', severity: 'error', path: '/answers/opt_num', message: 'wrong-shape' },
      ],
    };
    expect(blockedReport.status).toBe('in-progress');
    expect(blockedReport.errors).toEqual(expectedErrors);
    expect(blockedReport.snapshots).toEqual([{ status: 'in-progress', errors: expectedErrors }]);
    expect(blockedReport.steps).toEqual([]);
    expect(blockedReport.commits).toEqual([]);

    await input.focus();
    await page.keyboard.press('Control+A');
    await page.keyboard.press('Backspace');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await input.fill('5');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);
    expect(await page.evaluate(() => (globalThis as unknown as PageGlobals).survey.getState().errors)).toEqual({});

    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as Submission;
    expect(submission.answers).toEqual({ opt_num: 5, req_num: 7, req_date: '2024-02-29' });
    const recoveredReport = await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const log = globals.blockedLog!;
      return {
        status: globals.survey.getState().status,
        steps: log.steps,
        commits: log.commits,
      };
    });
    expect(recoveredReport.status).toBe('complete');
    expect(recoveredReport.steps).toEqual([{ from: 0, to: 1, direction: 'next' }]);
    expect(recoveredReport.commits).toEqual([
      { id: 'opt_num', value: 5 },
      { id: 'req_num', value: 7 },
      { id: 'req_date', value: '2024-02-29' },
    ]);
  });

  test('synchronous subscriber correction on blocked submit repaints input, clears validity and allows retry', async ({
    page,
  }) => {
    await loadInputValidity(page);
    await page.locator('#sv-input-validity-req_num-input').fill('7');
    await page.locator('#sv-input-validity-req_date-input').fill('2024-02-29');

    const input = page.locator('#sv-input-validity-opt_num-input');
    await input.focus();
    await page.keyboard.type('1e');
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(true);

    await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const calls: CorrectionCall[] = [];
      globals.correctionCalls = calls;
      globals.survey.subscribe((next) => {
        calls.push({ optNum: next.answers.opt_num ?? null, errorKeys: Object.keys(next.errors) });
        if (next.errors.opt_num) globals.survey.setAnswer('opt_num', 4);
      });
    });

    await pressActionKey(page, 'submit');
    await expect(input).toHaveValue('4');
    await expect(input).not.toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('[data-sv-error-summary]')).toHaveCount(0);
    await expect(page.locator('#submission')).toBeHidden();
    expect(await input.evaluate((element) => (element as HTMLInputElement).validity.badInput)).toBe(false);

    const afterCorrection = await page.evaluate(() => {
      const globals = globalThis as unknown as PageGlobals;
      const current = globals.survey.getState();
      return {
        status: current.status,
        answers: current.answers,
        errors: current.errors,
        calls: globals.correctionCalls!,
      };
    });
    expect(afterCorrection).toEqual({
      status: 'in-progress',
      answers: { opt_num: 4, req_num: 7, req_date: '2024-02-29' },
      errors: {},
      calls: [
        { optNum: null, errorKeys: ['opt_num'] },
        { optNum: 4, errorKeys: [] },
      ],
    });

    await pressActionKey(page, 'submit');
    const submission = (await waitForSubmission(page)) as Submission;
    expect(submission.answers).toEqual({ opt_num: 4, req_num: 7, req_date: '2024-02-29' });
  });
});

import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';
import { parseCsv } from '../examples/sample-survey/scripts/analyze';

const root = fileURLToPath(new URL('..', import.meta.url));
const exampleDir = join(root, 'examples/sample-survey');
const stateDir = join(exampleDir, '.wrangler/e2e-state');
const wranglerBin = join(exampleDir, 'node_modules/.bin/wrangler');
const PREFILL_EMAIL = 'prefilled@example.com';

test.describe.configure({ mode: 'serial' });

type QuestionLike = {
  id: string;
  type: string;
  other?: boolean;
  options?: Array<{ value: string }>;
  rows?: Array<{ value: string }>;
};

type DefinitionLike = {
  id: string;
  sections: Array<{ questions: QuestionLike[] }>;
  hidden?: Array<{ id: string }>;
};

function expectedColumns(definition: DefinitionLike): string[] {
  const columns = [
    'response_id',
    'submitted_at',
    'duration_seconds',
    'survey_id',
    'definition_hash',
    'outcome',
    'prefilled',
    'client',
  ];
  for (const section of definition.sections) {
    for (const question of section.questions) {
      if (question.type === 'info') continue;
      if (question.type === 'single') {
        columns.push(question.id);
        if (question.other === true) columns.push(`${question.id}.other`);
      } else if (question.type === 'multi') {
        for (const option of question.options ?? []) columns.push(`${question.id}.${option.value}`);
        if (question.other === true) columns.push(`${question.id}.other`);
      } else if (question.type === 'grid') {
        for (const row of question.rows ?? []) columns.push(`${question.id}.${row.value}`);
      } else {
        columns.push(question.id);
      }
    }
  }
  for (const field of definition.hidden ?? []) columns.push(`hidden.${field.id}`);
  return columns;
}

function d1Query<T>(sql: string): T[] {
  const result = spawnSync(
    wranglerBin,
    ['d1', 'execute', 'DB', '--local', '--json', '--persist-to', stateDir, '--command', sql],
    {
      cwd: exampleDir,
      encoding: 'utf8',
      env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
    },
  );
  expect(result.status, result.stderr).toBe(0);
  const parsed = JSON.parse(result.stdout) as Array<{ results: T[] }>;
  return parsed[0]?.results ?? [];
}

function minute(): number {
  return Math.floor(Date.now() / 60_000);
}

async function readBootstrap(request: APIRequestContext): Promise<{ definitionHash: string; startToken: string }> {
  const html = await (await request.get('/')).text();
  const match = /<script type="application\/json" id="survey-bootstrap">([\s\S]*?)<\/script>/.exec(html);
  expect(match).not.toBeNull();
  return JSON.parse(match![1]!) as { definitionHash: string; startToken: string };
}

async function waitForReady(page: Page, url = '/'): Promise<void> {
  await page.goto(url);
  await expect(page.locator('.sv-root')).toBeVisible();
  await page.waitForFunction(
    () => {
      const input = document.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]');
      return input !== null && input.value.length > 0;
    },
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(3_200);
}

async function choose(page: Page, questionId: string, value: string): Promise<void> {
  await page.locator(`[data-sv-id="${questionId}"] label[data-sv-value="${value}"] input`).check();
}

async function chooseGrid(page: Page, questionId: string, row: string, column: string): Promise<void> {
  await page
    .locator(`[data-sv-id="${questionId}"] [data-sv-row="${row}"] label[data-sv-value="${column}"] input`)
    .check();
}

async function expectHeading(page: Page, text: string): Promise<void> {
  await expect(page.locator('[data-sv-page-heading]')).toHaveText(text);
}

async function clickAndWaitForSubmit(page: Page, action: 'next' | 'submit', heading: string): Promise<void> {
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/submit') && response.request().method() === 'POST',
  );
  await page.locator(`[data-sv-action="${action}"]`).click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expectHeading(page, heading);
}

async function fillFullPath(page: Page): Promise<void> {
  await expect(page.locator('#sv-sample-survey-email-input')).toHaveValue(PREFILL_EMAIL);
  await choose(page, 'transport', 'car');
  await choose(page, 'visits', 'weekly');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Shopping at the market');

  await page.locator('[data-sv-id="stalls"] label[data-sv-value="bakery"] input').check();
  await chooseGrid(page, 'ratings', 'variety', 'good');
  await chooseGrid(page, 'ratings', 'freshness', 'ok');
  await chooseGrid(page, 'ratings', 'prices', 'great');
  await choose(page, 'hours_fit', '3');
  await page.locator('#sv-sample-survey-shopping_note-input').fill('More shade');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Future visits');

  await choose(page, 'incentive', 'hours');
  await page.locator('#sv-sample-survey-followup-input').fill('Open until noon');
  await page.locator('#sv-sample-survey-final_note-input').fill('Full path note');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Before you go');
  await page.locator('#sv-sample-survey-note-input').fill('Full path closing');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for the feedback');
}

async function fillJumpPath(page: Page): Promise<void> {
  await choose(page, 'transport', 'walk');
  await choose(page, 'visits', 'rarely');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Before you go');
  await page.locator('#sv-sample-survey-note-input').fill('Jump path closing');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for the feedback');
}

async function fillSkippedPath(page: Page): Promise<void> {
  await choose(page, 'transport', 'car');
  await choose(page, 'visits', 'never');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Future visits');
  await choose(page, 'incentive', 'parking');
  await page.locator('#sv-sample-survey-final_note-input').fill('Skipped path note');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Before you go');
  await page.locator('#sv-sample-survey-note-input').fill('Skipped path closing');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for the feedback');
}

async function fillScreenOutPath(page: Page): Promise<void> {
  await choose(page, 'transport', 'car');
  await choose(page, 'visits', 'monthly');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for stopping by');
}

for (const system of ['dark', 'light'] as const) {
  test(`follows the system theme and remembers an override from ${system}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js', (route) =>
      route.fulfill({ contentType: 'application/javascript', body: '' }),
    );

    const card = page.locator('.sv-root');
    const toggle = page.getByRole('button', { name: /^Switch to (light|dark) theme$/ });
    async function expectTheme(theme: 'light' | 'dark') {
      const dark = theme === 'dark';
      await expect(page.locator('body')).toHaveCSS('background-color', dark ? 'rgb(9, 9, 11)' : 'rgb(244, 244, 245)');
      await expect(card).toHaveCSS('background-color', dark ? 'rgb(24, 24, 27)' : 'rgb(255, 255, 255)');
      await expect(toggle).toHaveAccessibleName(dark ? 'Switch to light theme' : 'Switch to dark theme');
    }

    const choice = system === 'dark' ? 'light' : 'dark';
    await page.emulateMedia({ colorScheme: system });
    await page.goto('/');
    await expect(card).toBeVisible();
    await expectTheme(system);
    await page.emulateMedia({ colorScheme: choice });
    await expectTheme(choice);
    await page.emulateMedia({ colorScheme: system });
    await expectTheme(system);
    await toggle.press('Enter');
    await expectTheme(choice);
    await expect(card).toHaveCSS('color-scheme', choice);
    await page.reload();
    await expectTheme(choice);
    expect(errors).toEqual([]);
  });
}

test('submits all paths, dumps, exports and analyzes rows', async ({ page }, testInfo) => {
  const prefill = encodeURIComponent(JSON.stringify({ email: PREFILL_EMAIL }));
  await waitForReady(page, `/#prefill=${prefill}`);
  await fillFullPath(page);

  await waitForReady(page);
  await fillJumpPath(page);

  await waitForReady(page);
  await fillSkippedPath(page);

  await waitForReady(page, '/?src=referral');
  await fillScreenOutPath(page);

  const jsonlPath = testInfo.outputPath('responses.jsonl');
  const dump = spawnSync(
    'bun',
    ['examples/sample-survey/scripts/dump.ts', '--persist-to', stateDir, '--out', jsonlPath],
    { cwd: root, encoding: 'utf8' },
  );
  expect(dump.status, dump.stderr).toBe(0);
  const records = (await readFile(jsonlPath, 'utf8'))
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  expect(records).toHaveLength(4);

  const definition = JSON.parse(await readFile(join(exampleDir, 'survey.json'), 'utf8')) as DefinitionLike;
  const byVisits = (visits: string): Record<string, unknown> =>
    records.find((record) => (record.answers as Record<string, unknown>).visits === visits) as Record<string, unknown>;
  const full = byVisits('weekly');
  const jump = byVisits('rarely');
  const skipped = byVisits('never');
  const screenedOut = records.find((record) => (record.meta as Record<string, unknown>).outcome === 'screen-out') as
    | Record<string, unknown>
    | undefined;
  expect(full).toBeDefined();
  expect(jump).toBeDefined();
  expect(skipped).toBeDefined();
  expect(screenedOut).toBeDefined();

  expect((full.answers as Record<string, unknown>).transport).toBe('car');
  expect(full.answers).not.toHaveProperty('email');
  expect(full.meta).toEqual({ outcome: 'complete', prefilled: {}, client: {} });
  expect(full.hidden).toEqual({});
  expect((jump.answers as Record<string, unknown>).transport).toBe('walk');
  expect((skipped.answers as Record<string, unknown>).transport).toBe('car');
  expect(skipped.answers).not.toHaveProperty('stalls');
  expect(skipped.answers).not.toHaveProperty('shopping_note');
  expect(skipped.answers).not.toHaveProperty('hours_fit');
  expect(skipped.meta).toEqual({ outcome: 'complete', prefilled: {}, client: {} });
  expect(screenedOut!.hidden).toEqual({ src: 'referral' });
  expect((screenedOut!.answers as Record<string, unknown>).transport).toBe('car');
  expect(screenedOut!.meta).toMatchObject({ outcome: 'screen-out' });
  for (const record of records) {
    expect(record.surveyId).toBe('sample-survey');
    expect(record.definitionHash).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(Number.isInteger(record.durationSeconds)).toBe(true);
    expect(record.durationSeconds as number).toBeGreaterThanOrEqual(3);
  }

  const responseColumns = d1Query<{ name: string }>('PRAGMA table_info(responses)').map((column) => column.name);
  expect(responseColumns).toEqual([
    'id',
    'survey_id',
    'definition_hash',
    'outcome',
    'duration_seconds',
    'answers',
    'hidden',
    'meta',
  ]);
  const contactColumns = d1Query<{ name: string }>('PRAGMA table_info(contacts)').map((column) => column.name);
  expect(contactColumns).toEqual(['email']);
  const contactSql = d1Query<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'contacts'",
  )[0]?.sql;
  expect(contactSql).toContain('WITHOUT ROWID');
  expect(d1Query<{ email: string }>('SELECT email FROM contacts')).toEqual([{ email: PREFILL_EMAIL }]);
  const rawResponses = d1Query<{ answers: string; hidden: string; meta: string }>(
    'SELECT answers, hidden, meta FROM responses',
  );
  expect(JSON.stringify(rawResponses)).not.toContain(PREFILL_EMAIL);
  expect(d1Query<{ count: number }>('SELECT count(*) AS count FROM responses')).toEqual([{ count: 4 }]);

  const csvPath = testInfo.outputPath('responses.csv');
  const exported = spawnSync(
    'bun',
    ['packages/cli/dist/cli.js', 'export', 'examples/sample-survey/survey.json', jsonlPath, '--out', csvPath],
    { cwd: root, encoding: 'utf8' },
  );
  expect(exported.status, exported.stderr).toBe(0);
  const csvText = await readFile(csvPath, 'utf8');
  const csvRows = parseCsv(csvText);
  expect(csvRows[0]).toEqual(expectedColumns(definition));
  expect(csvRows).toHaveLength(5);
  expect(csvText).not.toContain(PREFILL_EMAIL);
  const header = csvRows[0]!;
  const outcomeIndex = header.indexOf('outcome');
  const transportIndex = header.indexOf('transport');
  const visitsIndex = header.indexOf('visits');
  const incentiveIndex = header.indexOf('incentive');
  const hiddenSrcIndex = header.indexOf('hidden.src');
  const emailIndex = header.indexOf('email');
  const durationIndex = header.indexOf('duration_seconds');
  const workflowBakeryIndex = header.indexOf('stalls.bakery');
  const ratingsVarietyIndex = header.indexOf('ratings.variety');
  const rows = csvRows.slice(1);
  expect(rows.map((row) => row[outcomeIndex]).toSorted()).toEqual(['complete', 'complete', 'complete', 'screen-out']);
  expect(rows.map((row) => row[transportIndex]).toSorted()).toEqual(['car', 'car', 'car', 'walk']);
  expect(rows.filter((row) => row[emailIndex] !== '')).toEqual([]);
  expect(rows.map((row) => row[hiddenSrcIndex]).toSorted()).toEqual(['', '', '', 'referral']);
  for (const row of rows) expect(Number(row[durationIndex])).toBeGreaterThanOrEqual(3);
  const skippedRow = rows.find((row) => row[visitsIndex] === 'never');
  expect(skippedRow).toBeDefined();
  expect(skippedRow![incentiveIndex]).toBe('parking');
  expect(skippedRow![workflowBakeryIndex]).toBe('0');
  expect(skippedRow![ratingsVarietyIndex]).toBe('');

  const analyzed = spawnSync(
    'bun',
    ['examples/sample-survey/scripts/analyze.ts', 'examples/sample-survey/survey.json', csvPath],
    { cwd: root, encoding: 'utf8' },
  );
  expect(analyzed.status, analyzed.stderr).toBe(0);
  expect(analyzed.stdout).toContain('Weekend farmers market visitor feedback (sample-survey)');
  expect(analyzed.stdout).toContain('Responses: 4');
  expect(analyzed.stdout).toContain('Outcomes: complete=3, screen-out=1');
  expect(analyzed.stdout).toContain(
    'How did you get here today? (transport): Car=3, On foot=1, Bicycle=0; other selected=0, other written=0',
  );
  expect(analyzed.stdout).toContain('hidden.src: website=0, newsletter=0, referral=1');
});

test('rejects a stale definitionHash with 409 and a hidden answer with 400', async ({ request }) => {
  const bootstrap = await readBootstrap(request);
  const base = {
    schemaVersion: 1,
    surveyId: 'sample-survey',
    answers: { transport: 'car', visits: 'never', incentive: 'parking', shopping_note: 'smuggled' },
    hidden: {},
    meta: { outcome: 'complete', prefilled: {} },
  };

  const stale = await request.post('/submit', {
    data: { ...base, definitionHash: `sha256:${'0'.repeat(64)}` },
  });
  expect(stale.status()).toBe(409);
  const staleBody = (await stale.json()) as { ok: boolean; issues: Array<{ code: string; path: string }> };
  expect(staleBody).toMatchObject({
    ok: false,
    issues: [{ code: 'submission/hash-mismatch', path: '/definitionHash' }],
  });

  const hidden = await request.post('/submit', {
    data: { ...base, definitionHash: bootstrap.definitionHash },
  });
  expect(hidden.status()).toBe(400);
  const hiddenBody = (await hidden.json()) as { ok: boolean; issues: Array<{ code: string; path: string }> };
  expect(hiddenBody.ok).toBe(false);
  expect(hiddenBody.issues).toContainEqual(
    expect.objectContaining({ code: 'submission/hidden-answer', path: '/answers/shopping_note' }),
  );
});

test('keeps answers and retry UI while refreshing expired tokens and resetting Turnstile', async ({ page }) => {
  let submitCalls = 0;
  let startTokenRequests = 0;
  let rewroteBootstrap = false;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/start-token') startTokenRequests += 1;
  });
  await page.route(
    (url) => url.pathname === '/' && url.search === '?src=referral',
    async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const rewritten = html.replace(/"startToken":"v1\.\d+\.([0-9a-f]{64})"/, '"startToken":"v1.0.$1"');
      if (rewritten !== html) rewroteBootstrap = true;
      await route.fulfill({ response, body: rewritten });
    },
  );
  const outcomes: Array<{ status: number; code: string } | 'abort'> = [
    { status: 400, code: 'submission/min-time' },
    { status: 400, code: 'submission/turnstile-failed' },
    { status: 429, code: 'submission/rate-limited' },
    { status: 500, code: 'submission/internal-error' },
    'abort',
  ];
  await page.route('**/submit', async (route) => {
    const outcome = outcomes[submitCalls];
    submitCalls += 1;
    if (outcome === undefined) {
      await route.continue();
      return;
    }
    if (outcome === 'abort') {
      await route.abort('failed');
      return;
    }
    await route.fulfill({
      status: outcome.status,
      contentType: 'application/json',
      body: JSON.stringify({
        ok: false,
        issues: [{ code: outcome.code, severity: 'error', path: '', message: 'failed', hint: 'Retry' }],
      }),
    });
  });
  await page.goto('/?src=referral');
  await expect(page.locator('.sv-root')).toBeVisible();
  expect(rewroteBootstrap).toBe(true);
  await page.waitForFunction(
    () => {
      const input = document.querySelector<HTMLInputElement>('[name="cf-turnstile-response"]');
      return input !== null && input.value.length > 0;
    },
    undefined,
    { timeout: 30_000 },
  );
  await choose(page, 'transport', 'car');
  await choose(page, 'visits', 'monthly');
  await page.evaluate(() => {
    const w = window as unknown as {
      keptMarker: boolean;
      resetCalls: number;
      turnstile: { reset: () => void };
    };
    w.keptMarker = true;
    w.resetCalls = 0;
    w.turnstile = {
      reset: () => {
        w.resetCalls += 1;
      },
    };
  });
  const marker = (): Promise<boolean> =>
    page.evaluate(() => (window as unknown as { keptMarker?: boolean }).keptMarker === true);
  const resets = (): Promise<number> =>
    page.evaluate(() => (window as unknown as { resetCalls?: number }).resetCalls ?? 0);
  const assertRetryUi = async (
    expectedCalls: number,
    expectedResets: number,
    expectedRefreshes: number,
  ): Promise<void> => {
    expect(await marker()).toBe(true);
    const summary = page.locator('[data-sv-error-summary]');
    await expect(summary).toBeFocused();
    await expect(summary).toContainText('Your answers could not be submitted. Please try again.');
    await expect(page.locator('[data-sv-action="retry"]')).toBeVisible();
    expect(submitCalls).toBe(expectedCalls);
    expect(await resets()).toBe(expectedResets);
    expect(startTokenRequests).toBe(expectedRefreshes);
  };

  await page.locator('[data-sv-action="submit"]').click();
  await assertRetryUi(1, 0, 1);

  await page.locator('[data-sv-action="retry"]').click();
  await assertRetryUi(2, 1, 1);

  await page.locator('[data-sv-action="retry"]').click();
  await assertRetryUi(3, 1, 1);

  await page.locator('[data-sv-action="retry"]').click();
  await assertRetryUi(4, 2, 1);

  await page.locator('[data-sv-action="retry"]').click();
  await assertRetryUi(5, 3, 1);

  await page.unroute('**/submit');
  await page.waitForTimeout(3_200);
  const responsePromise = page.waitForResponse(
    (response) => response.url().endsWith('/submit') && response.request().method() === 'POST',
  );
  await page.locator('[data-sv-action="retry"]').click();
  const response = await responsePromise;
  expect(response.status()).toBe(200);
  await expectHeading(page, 'Thanks for stopping by');
  expect(await marker()).toBe(true);

  const latest = d1Query<{ answers: string }>('SELECT answers FROM responses ORDER BY rowid DESC LIMIT 1')[0];
  expect(latest).toBeDefined();
  expect(JSON.parse(latest!.answers)).toEqual({ transport: 'car', visits: 'monthly' });
});

test('enforces honeypot, min-time, fail-closed turnstile and rate limit', async ({ request }) => {
  const bootstrap = await readBootstrap(request);
  const tokenResponse = await request.get('/start-token');
  expect(tokenResponse.status()).toBe(200);
  expect(tokenResponse.headers()['content-type']).toContain('application/json');
  expect(tokenResponse.headers()['cache-control']).toBe('no-store');
  const tokenBody = (await tokenResponse.json()) as { startToken?: unknown };
  expect(tokenBody.startToken).toMatch(/^v1\.\d+\.[0-9a-f]{64}$/);

  const valid = {
    schemaVersion: 1,
    surveyId: 'sample-survey',
    definitionHash: bootstrap.definitionHash,
    answers: { transport: 'car', visits: 'never', incentive: 'parking' },
    hidden: {},
    meta: { outcome: 'complete', prefilled: {} },
  };

  const minTimeResponse = await request.post('/submit', {
    data: {
      ...valid,
      meta: {
        ...valid.meta,
        startToken: bootstrap.startToken,
        client: { 'cf-turnstile-response': 'XXXX.DUMMY.TOKEN.XXXX' },
      },
    },
  });
  expect(minTimeResponse.status()).toBe(400);
  const minTimeBody = (await minTimeResponse.json()) as { issues: Array<{ code: string; path: string }> };
  expect(minTimeBody.issues).toContainEqual(
    expect.objectContaining({ code: 'submission/min-time', path: '/meta/startToken' }),
  );

  await new Promise((resolve) => setTimeout(resolve, 3_200));

  const honeypotResponse = await request.post('/submit', {
    data: {
      ...valid,
      meta: {
        ...valid.meta,
        startToken: bootstrap.startToken,
        client: { honeypot: 'gotcha', 'cf-turnstile-response': 'XXXX.DUMMY.TOKEN.XXXX' },
      },
    },
  });
  expect(honeypotResponse.status()).toBe(400);
  const honeypotBody = (await honeypotResponse.json()) as { issues: Array<{ code: string }> };
  expect(honeypotBody.issues).toContainEqual(expect.objectContaining({ code: 'submission/honeypot' }));

  const turnstileResponse = await request.post('/submit', {
    data: { ...valid, meta: { ...valid.meta, startToken: bootstrap.startToken, client: {} } },
  });
  expect(turnstileResponse.status()).toBe(400);
  const turnstileBody = (await turnstileResponse.json()) as { issues: Array<{ code: string }> };
  expect(turnstileBody.issues).toContainEqual(expect.objectContaining({ code: 'submission/turnstile-failed' }));

  let limited: APIResponse | undefined;
  const headers = { 'CF-Connecting-IP': '203.0.113.77' };
  // wrangler.jsonc allows 30 per wall-clock minute; a request sent and answered in different minutes may count in either.
  const rateLimit = 30;
  let currentMinute = minute();
  let minCount = 0;
  let maxCount = 0;
  for (let attempt = 0; attempt <= 2 * rateLimit; attempt += 1) {
    const sentIn = minute();
    if (sentIn !== currentMinute) [currentMinute, minCount, maxCount] = [sentIn, 0, 0];
    const response = await request.post('/submit', {
      headers,
      data: { ...valid, meta: { ...valid.meta, startToken: bootstrap.startToken, client: {} } },
    });
    const receivedIn = minute();
    const sameMinute = receivedIn === currentMinute;
    if (response.status() === 429) {
      expect(maxCount, 'only the 31st request in one minute should hit the rate limit').toBeGreaterThanOrEqual(
        rateLimit,
      );
      limited = response;
      break;
    }
    expect(sameMinute ? minCount : 0, 'the 31st request in one minute should hit the rate limit').toBeLessThan(
      rateLimit,
    );
    expect(response.status(), 'requests under the rate limit should pass it and fail turnstile').toBe(400);
    const body = (await response.json()) as { issues: Array<{ code: string }> };
    expect(body.issues).toContainEqual(expect.objectContaining({ code: 'submission/turnstile-failed' }));
    if (sameMinute) [minCount, maxCount] = [minCount + 1, maxCount + 1];
    else [currentMinute, minCount, maxCount] = [receivedIn, 0, 1];
  }
  expect(limited).toBeDefined();
  expect(limited!.headers()['retry-after']).toBe('60');
  const limitedBody = (await limited!.json()) as { issues: Array<{ code: string }> };
  expect(limitedBody.issues).toContainEqual(expect.objectContaining({ code: 'submission/rate-limited' }));
});

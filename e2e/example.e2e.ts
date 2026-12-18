import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';

const root = fileURLToPath(new URL('..', import.meta.url));
const exampleDir = join(root, 'examples/sample-survey');
const stateDir = join(exampleDir, '.wrangler/e2e-state');
const wranglerBin = join(exampleDir, 'node_modules/.bin/wrangler');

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

async function waitForReady(page: Page): Promise<void> {
  await page.goto('/');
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
  await choose(page, 'role', 'developer');
  await choose(page, 'usage', 'daily');
  await page.locator('#sv-sample-survey-email-input').fill('full@example.com');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Your team workflow');

  await page.locator('[data-sv-id="workflow"] label[data-sv-value="testing"] input').check();
  await chooseGrid(page, 'review', 'speed', 'good');
  await chooseGrid(page, 'review', 'clarity', 'ok');
  await chooseGrid(page, 'review', 'reliability', 'great');
  await choose(page, 'explainable', '3');
  await page.locator('#sv-sample-survey-team_note-input').fill('More automation');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Decision making');

  await choose(page, 'friction', 'trust');
  await page.locator('#sv-sample-survey-followup-input').fill('Faster setup');
  await page.locator('#sv-sample-survey-final_note-input').fill('Full path note');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Before you go');
  await page.locator('#sv-sample-survey-note-input').fill('Full path closing');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for the feedback');
}

async function fillJumpPath(page: Page): Promise<void> {
  await choose(page, 'role', 'lead');
  await choose(page, 'usage', 'rarely');
  await page.locator('[data-sv-action="next"]').click();
  await expectHeading(page, 'Before you go');
  await page.locator('#sv-sample-survey-note-input').fill('Jump path closing');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for the feedback');
}

async function fillScreenOutPath(page: Page): Promise<void> {
  await page.goto('/?src=referral');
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
  await choose(page, 'role', 'developer');
  await choose(page, 'usage', 'weekly');
  await clickAndWaitForSubmit(page, 'submit', 'Thanks for stopping by');
}

test('submits complete, jump and screen-out paths, dumps, exports and analyzes rows', async ({ page }, testInfo) => {
  await waitForReady(page);
  await fillFullPath(page);

  await waitForReady(page);
  await fillJumpPath(page);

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
  expect(records).toHaveLength(3);

  const definition = JSON.parse(await readFile(join(exampleDir, 'survey.json'), 'utf8')) as DefinitionLike;
  const full = records.find((record) => (record.answers as Record<string, unknown>).usage === 'daily') as Record<
    string,
    unknown
  >;
  const jump = records.find((record) => (record.answers as Record<string, unknown>).usage === 'rarely') as Record<
    string,
    unknown
  >;
  const screenedOut = records.find((record) => (record.meta as Record<string, unknown>).outcome === 'screen-out') as
    | Record<string, unknown>
    | undefined;
  expect(full).toBeDefined();
  expect(jump).toBeDefined();
  expect(screenedOut).toBeDefined();

  expect((full.answers as Record<string, unknown>).role).toBe('developer');
  expect(full.answers).not.toHaveProperty('email');
  expect(full.hidden).toEqual({});
  expect((full.meta as Record<string, Record<string, unknown>>).client).toEqual({});
  expect(full.meta).not.toHaveProperty('startToken');
  expect((jump.answers as Record<string, unknown>).role).toBe('lead');
  expect(screenedOut!.hidden).toEqual({ src: 'referral' });
  expect((screenedOut!.answers as Record<string, unknown>).role).toBe('developer');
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
  expect(d1Query<{ email: string }>('SELECT email FROM contacts')).toEqual([{ email: 'full@example.com' }]);
  const rawResponses = d1Query<{ answers: string; hidden: string; meta: string }>(
    'SELECT answers, hidden, meta FROM responses',
  );
  expect(JSON.stringify(rawResponses)).not.toContain('full@example.com');
  expect(d1Query<{ count: number }>('SELECT count(*) AS count FROM responses')).toEqual([{ count: 3 }]);

  const csvPath = testInfo.outputPath('responses.csv');
  const exported = spawnSync(
    'bun',
    ['packages/cli/dist/cli.js', 'export', 'examples/sample-survey/survey.json', jsonlPath, '--out', csvPath],
    { cwd: root, encoding: 'utf8' },
  );
  expect(exported.status, exported.stderr).toBe(0);
  const csvText = await readFile(csvPath, 'utf8');
  const csvRows = csvText
    .trimEnd()
    .split('\n')
    .map((line) => line.split(','));
  expect(csvRows[0]).toEqual(expectedColumns(definition));
  expect(csvRows).toHaveLength(4);
  expect(csvText).not.toContain('full@example.com');
  const header = csvRows[0]!;
  const outcomeIndex = header.indexOf('outcome');
  const roleIndex = header.indexOf('role');
  const hiddenSrcIndex = header.indexOf('hidden.src');
  const emailIndex = header.indexOf('email');
  const durationIndex = header.indexOf('duration_seconds');
  const rows = csvRows.slice(1);
  expect(rows.map((row) => row[outcomeIndex]).toSorted()).toEqual(['complete', 'complete', 'screen-out']);
  expect(rows.map((row) => row[roleIndex]).toSorted()).toEqual(['developer', 'developer', 'lead']);
  expect(rows.filter((row) => row[emailIndex] !== '')).toEqual([]);
  expect(rows.map((row) => row[hiddenSrcIndex]).toSorted()).toEqual(['', '', 'referral']);
  for (const row of rows) expect(Number(row[durationIndex])).toBeGreaterThanOrEqual(3);

  const analyzed = spawnSync(
    'bun',
    ['examples/sample-survey/scripts/analyze.ts', 'examples/sample-survey/survey.json', csvPath],
    { cwd: root, encoding: 'utf8' },
  );
  expect(analyzed.status, analyzed.stderr).toBe(0);
  expect(analyzed.stdout).toContain('Developer tooling feedback (sample-survey)');
  expect(analyzed.stdout).toContain('Responses: 3');
  expect(analyzed.stdout).toContain('Outcomes: complete=2, screen-out=1');
  expect(analyzed.stdout).toContain('hidden.src: website=0, newsletter=0, referral=1');
});

test('rejects a stale definitionHash with 409 and a hidden answer with 400', async ({ request }) => {
  const html = await (await request.get('/')).text();
  const match = /<script type="application\/json" id="survey-bootstrap">([\s\S]*?)<\/script>/.exec(html);
  expect(match).not.toBeNull();
  const bootstrap = JSON.parse(match![1]!) as { definitionHash: string; startToken: string };
  const base = {
    schemaVersion: 1,
    surveyId: 'sample-survey',
    answers: { role: 'developer', usage: 'never', friction: 'setup', team_note: 'smuggled' },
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
    expect.objectContaining({ code: 'submission/hidden-answer', path: '/answers/team_note' }),
  );
});

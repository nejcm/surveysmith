import { hashDefinition, type SurveyDefinition } from '@nejcm/surveysmith-core';
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { lstatSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_EXPORT_WARNINGS, MAX_RESPONSE_LINE_BYTES } from '../src/export/export-file';
import { runCli } from '../src/run';

const rootDir = join(import.meta.dir, '../../..');
const lintFixtureDir = join(rootDir, 'fixtures/cli/lint');
const exportFixtureDir = join(rootDir, 'fixtures/cli/export');

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'surveysmith-cli-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function lintFixtureNames(): string[] {
  return readdirSync(lintFixtureDir)
    .filter((name) => name.endsWith('.yaml'))
    .toSorted();
}

function recordLine(record: Record<string, unknown>): string {
  return `${JSON.stringify(record)}\n`;
}

describe('lint command', () => {
  test('--json matches the committed golden output for every lint fixture', async () => {
    const names = lintFixtureNames();
    expect(names.length).toBe(6);
    const goldenNames = (await readdir(lintFixtureDir)).filter((name) => name.endsWith('.json')).toSorted();
    expect(goldenNames).toEqual(names.map((name) => `${name.slice(0, name.lastIndexOf('.'))}.json`).toSorted());
    for (const name of names) {
      const relative = `fixtures/cli/lint/${name}`;
      const result = await runCli(['lint', relative, '--json'], { cwd: rootDir });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      const golden = await readFile(join(lintFixtureDir, `${name.slice(0, name.lastIndexOf('.'))}.json`), 'utf8');
      expect(result.stdout).toBe(golden);
      const parsed = JSON.parse(result.stdout) as {
        file: string;
        ok: boolean;
        issues: { code: string; severity: string; path: string; line: number; column: number; hint?: string }[];
      };
      expect(parsed.file).toBe(relative);
      expect(parsed.ok).toBe(true);
      expect(parsed.issues.length).toBeGreaterThan(0);
      for (const issue of parsed.issues) {
        expect(issue.severity).toBe('warning');
        expect(issue.code.startsWith('lint/')).toBe(true);
        expect(typeof issue.hint).toBe('string');
        expect(issue.line).toBeGreaterThanOrEqual(1);
        expect(issue.column).toBeGreaterThanOrEqual(1);
      }
    }
  });

  test('the sample survey has 0 errors and 0 warnings; valid fixtures match documented warnings', async () => {
    const sample = await runCli(['lint', 'examples/sample-survey/survey.yaml', '--json'], { cwd: rootDir });
    expect(sample.code).toBe(0);
    expect(sample.stderr).toBe('');
    expect(JSON.parse(sample.stdout)).toEqual({
      file: 'examples/sample-survey/survey.yaml',
      ok: true,
      issues: [],
    });
    const sampleText = await runCli(['lint', 'examples/sample-survey/survey.yaml'], { cwd: rootDir });
    expect(sampleText).toEqual({ code: 0, stdout: '', stderr: '' });

    const documented: Record<string, string[]> = {
      'ai-team-practices.yaml': ['lint/grid-too-wide'],
      'basic.json': ['logic/branch-on-optional-question'],
      'choice-questions.yaml': [],
      'condition-depth.yaml': [],
      'developer-tooling.yaml': [],
      'hidden-and-pagination.yaml': [],
      'info-and-endings.yaml': [],
      'logic.yaml': Array.from({ length: 9 }, () => 'logic/branch-on-optional-question'),
      'schema-reference.json': [],
      'text-and-scale.yaml': ['logic/branch-on-optional-question'],
      'types-8a.yaml': [],
      'types-8b.yaml': [],
      'underscore-id.yaml': [],
    };
    expect(Object.keys(documented).toSorted()).toEqual(readdirSync(join(rootDir, 'fixtures/valid')).toSorted());
    for (const [name, codes] of Object.entries(documented)) {
      const result = await runCli(['lint', `fixtures/valid/${name}`, '--json'], { cwd: rootDir });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      const parsed = JSON.parse(result.stdout) as { ok: boolean; issues: { code: string; severity: string }[] };
      expect(parsed.ok).toBe(true);
      expect(parsed.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
      expect(parsed.issues.map((issue) => issue.code).toSorted()).toEqual(codes.toSorted());
    }
  });

  test('text output uses the shared diagnostic format with an indented hint', async () => {
    const result = await runCli(['lint', 'fixtures/cli/lint/grid-too-wide.yaml'], { cwd: rootDir });
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(/^fixtures\/cli\/lint\/grid-too-wide\.yaml:15:11 warning lint\/grid-too-wide /);
    expect(result.stdout).toContain('\n  hint: ');
  });

  test('lint runs validate first and reports validation errors with exit 1', async () => {
    for (const relative of [
      'fixtures/invalid/logic/logic-unknown-question.yaml',
      'fixtures/invalid/schema/unknown-question-type.yaml',
    ]) {
      const lint = await runCli(['lint', relative, '--json'], { cwd: rootDir });
      const validate = await runCli(['validate', relative, '--json'], { cwd: rootDir });
      expect(lint.code).toBe(1);
      expect(lint.stderr).toBe('');
      expect(lint.stdout).toBe(validate.stdout);
      const parsed = JSON.parse(lint.stdout) as { ok: boolean; issues: { code: string; severity: string }[] };
      expect(parsed.ok).toBe(false);
      expect(parsed.issues.some((issue) => issue.severity === 'error')).toBe(true);
      expect(parsed.issues.some((issue) => issue.code.startsWith('lint/'))).toBe(false);
    }

    const warningOnly = await runCli(['lint', 'fixtures/invalid/logic/logic-rule-never-fires.yaml', '--json'], {
      cwd: rootDir,
    });
    expect(warningOnly.code).toBe(0);
    expect(JSON.parse(warningOnly.stdout)).toMatchObject({
      ok: true,
      issues: [expect.objectContaining({ code: 'logic/rule-never-fires', severity: 'warning' })],
    });
  });

  test('lint thresholds, quoting detection and tagged scalars', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'thresholds',
        title: { en: 'Thresholds' },
        sections: [
          {
            id: 'main',
            title: 'Main',
            questions: [
              {
                id: 'twelve',
                type: 'single',
                title: 'Twelve',
                options: Array.from({ length: 12 }, (_, index) => ({ value: `o${index}`, label: `O${index}` })),
              },
              {
                id: 'five',
                type: 'grid',
                title: 'Five',
                mode: 'single',
                rows: [{ value: 'r', label: 'R' }],
                columns: Array.from({ length: 5 }, (_, index) => ({ value: `c${index}`, label: `C${index}` })),
              },
            ],
          },
        ],
      };
      await writeFile(join(dir, 'thresholds.json'), JSON.stringify(definition));
      const clean = await runCli(['lint', 'thresholds.json', '--json'], { cwd: dir });
      expect(clean.code).toBe(0);
      expect((JSON.parse(clean.stdout) as { issues: unknown[] }).issues).toEqual([]);

      await writeFile(
        join(dir, 'quoted.yaml'),
        [
          'schemaVersion: 1',
          'id: quoted',
          "title: 'Yes'",
          'sections:',
          '  - id: main',
          "    title: 'Main'",
          '    questions:',
          '      - id: pick',
          '        type: single',
          "        title: 'Pick'",
          '        options:',
          "          - { value: 'yes', label: 'Yes' }",
          '          - { value: "no", label: "No" }',
          '          - { value: !!str on, label: !!str Off }',
          '          - value: |-',
          '              y',
          "            label: 'N'",
          '',
        ].join('\n'),
      );
      const quoted = await runCli(['lint', 'quoted.yaml', '--json'], { cwd: dir });
      expect(quoted.code).toBe(0);
      expect((JSON.parse(quoted.stdout) as { issues: unknown[] }).issues).toEqual([]);

      await writeFile(
        join(dir, 'boundary.yaml'),
        [
          'schemaVersion: 1',
          'id: boundary',
          "title: 'Boundary'",
          'sections:',
          '  - id: main',
          "    title: 'Main'",
          '    questions:',
          ...Array.from({ length: 15 }, (_, index) => [
            `      - id: q${index}`,
            '        type: longtext',
            `        title: 'Q${index}'`,
          ]).flat(),
          '',
        ].join('\n'),
      );
      const atLimit = await runCli(['lint', 'boundary.yaml', '--json'], { cwd: dir });
      expect(atLimit.code).toBe(0);
      expect((JSON.parse(atLimit.stdout) as { issues: unknown[] }).issues).toEqual([]);

      await writeFile(
        join(dir, 'over.yaml'),
        [
          'schemaVersion: 1',
          'id: over',
          "title: 'Over'",
          'sections:',
          '  - id: main',
          "    title: 'Main'",
          '    questions:',
          ...Array.from({ length: 15 }, (_, index) => [
            `      - id: q${index}`,
            '        type: longtext',
            `        title: 'Q${index}'`,
          ]).flat(),
          '      - id: q15',
          '        type: text',
          "        title: 'Q15'",
          '',
        ].join('\n'),
      );
      const over = await runCli(['lint', 'over.yaml', '--json'], { cwd: dir });
      expect(over.code).toBe(0);
      const overParsed = JSON.parse(over.stdout) as {
        issues: { code: string; message: string; path: string }[];
      };
      expect(overParsed.issues).toHaveLength(1);
      expect(overParsed.issues[0]).toMatchObject({ code: 'lint/estimated-completion-time', path: '' });
      expect(overParsed.issues[0]?.message).toContain('930 seconds');
      expect(overParsed.issues[0]?.message).toContain('16 questions');
    });
  });

  test('lint usage errors exit 2 and help prints usage', async () => {
    const help = await runCli(['lint', '--help'], { cwd: rootDir });
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('surveysmith lint <file> [--json]');
    for (const args of [
      ['lint'],
      ['lint', '--bogus'],
      ['lint', 'fixtures/valid/basic.json', 'extra'],
      ['lint', 'does-not-exist.yaml'],
    ]) {
      const result = await runCli(args, { cwd: rootDir });
      expect(result.code).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toStartWith('surveysmith: ');
    }
  });
});

describe('export command', () => {
  test('worked example matches the committed golden CSV', async () => {
    const result = await runCli(
      ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl'],
      { cwd: rootDir },
    );
    expect(result.code).toBe(0);
    expect(result.stderr).toBe('');
    expect(result.stdout).toBe(await readFile(join(exportFixtureDir, 'expected.csv'), 'utf8'));
    expect(result.stdout).toContain('\n');
    expect(result.stdout.includes('\r')).toBe(false);
  });

  test('--out writes the golden CSV atomically and prints nothing on stdout', async () => {
    await withTempDir(async (dir) => {
      const out = join(dir, 'out.csv');
      const result = await runCli(
        ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl', '--out', out],
        { cwd: rootDir },
      );
      expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
      expect(await readFile(out, 'utf8')).toBe(await readFile(join(exportFixtureDir, 'expected.csv'), 'utf8'));
      expect((await readdir(dir)).filter((name) => name.startsWith('.surveysmith-'))).toEqual([]);
    });
  });

  test('handles .other, screen-out, incomplete answers, multi grid, ranking and phase 8 types', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'full-types',
        title: 'Full types',
        hidden: [{ id: 'src' }],
        sections: [
          {
            id: 'main',
            title: 'Main',
            questions: [
              { id: 'role', type: 'single', title: 'Role', other: true, options: [{ value: 'dev', label: 'Dev' }] },
              {
                id: 'tools',
                type: 'multi',
                title: 'Tools',
                other: true,
                options: [
                  { value: 'a', label: 'A' },
                  { value: 'b', label: 'B' },
                ],
              },
              {
                id: 'pick',
                type: 'dropdown',
                title: 'Pick',
                options: [
                  { value: 'x', label: 'X' },
                  { value: 'y', label: 'Y' },
                ],
              },
              { id: 'num', type: 'number', title: 'Num' },
              { id: 'bool', type: 'boolean', title: 'Bool' },
              { id: 'np', type: 'nps', title: 'NPS' },
              { id: 'rating', type: 'rating', title: 'Rating' },
              { id: 'day', type: 'date', title: 'Day' },
              { id: 'slide', type: 'slider', title: 'Slide', min: 0, max: 10 },
              {
                id: 'rank',
                type: 'ranking',
                title: 'Rank',
                options: [
                  { value: 'one', label: 'One' },
                  { value: 'two', label: 'Two' },
                  { value: 'three', label: 'Three' },
                ],
              },
              {
                id: 'grid_multi',
                type: 'grid',
                title: 'Grid',
                mode: 'multi',
                rows: [
                  { value: 'r1', label: 'R1' },
                  { value: 'r2', label: 'R2' },
                ],
                columns: [
                  { value: 'c1', label: 'C1' },
                  { value: 'c2', label: 'C2' },
                  { value: 'c3', label: 'C3' },
                ],
              },
              { id: 'intro', type: 'info', title: 'Info' },
            ],
          },
        ],
      };
      const definitionPath = join(dir, 'full.json');
      await writeFile(definitionPath, JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const line1 = recordLine({
        id: 'r1',
        surveyId: 'full-types',
        definitionHash: hash,
        answers: {
          role: 'other',
          'role.other': '  Designer  ',
          tools: ['b', 'other'],
          'tools.other': ' Script ',
          pick: 'y',
          num: 12.5,
          bool: true,
          np: 9,
          rating: 4,
          day: '2026-12-19',
          slide: 7,
          rank: ['three', 'one', 'two'],
          grid_multi: { r1: ['c3', 'c1'], r2: [] },
        },
        hidden: { src: 'web' },
        meta: { outcome: 'complete' },
      });
      const line2 = recordLine({
        id: 'r2',
        surveyId: 'full-types',
        definitionHash: hash,
        answers: {},
        meta: { outcome: 'screen-out' },
      });
      const responses = join(dir, 'responses.jsonl');
      await writeFile(responses, `${line1}${line2}`);

      const result = await runCli(['export', 'full.json', 'responses.jsonl'], { cwd: dir });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      const header =
        'response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,role,role.other,tools.a,tools.b,tools.other,pick,num,bool,np,rating,day,slide,rank,grid_multi.r1,grid_multi.r2,hidden.src';
      const first = `r1,,,full-types,${hash},complete,{},{},other,Designer,0,1,Script,y,12.5,true,9,4,2026-12-19,7,"[""three"",""one"",""two""]","[""c1"",""c3""]",,web`;
      const second = `r2,,,full-types,${hash},screen-out,{},{},,,0,0,,,,,,,,,,,,`;
      expect(result.stdout).toBe(`${header}\n${first}\n${second}\n`);
    });
  });

  test('--exclude removes question, hidden and meta columns; --no-meta drops all meta', async () => {
    const base = ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl'];
    const excluded = await runCli([...base, '--exclude', 'role,src'], { cwd: rootDir });
    expect(excluded.code).toBe(0);
    expect(excluded.stderr).toBe('');
    const lines = excluded.stdout.trimEnd().split('\n');
    expect(lines[0]).toBe(
      'response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,tools.a,tools.b,tools.other,rating,checks.r1,checks.r2,note',
    );
    expect(lines[1]).toBe(
      'r1,2026-12-18T10:00:00.000Z,42,csv-example,sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5,complete,{},"{""screen"":12}",1,0,Script,na,yes,no,"Line one, with comma"',
    );
    expect(lines[2]).toBe(
      'r2,2026-12-18T10:05:00.000Z,8,csv-example,sha256:950b018da1bdadce315ce2aefa4f2bae8ed29bf491608c98c19fddcef5422ba5,screen-out,{},{},0,0,,4,no,,',
    );

    const metaExcluded = await runCli([...base, '--exclude', 'submitted_at,client'], { cwd: rootDir });
    expect(metaExcluded.code).toBe(0);
    const metaHeader = metaExcluded.stdout.split('\n')[0];
    expect(metaHeader).toBe(
      'response_id,duration_seconds,survey_id,definition_hash,outcome,prefilled,role,role.other,tools.a,tools.b,tools.other,rating,checks.r1,checks.r2,note,hidden.src',
    );

    const noMeta = await runCli([...base, '--no-meta', '--exclude=tools'], { cwd: rootDir });
    expect(noMeta.code).toBe(0);
    expect(noMeta.stdout.split('\n')[0]).toBe('role,role.other,rating,checks.r1,checks.r2,note,hidden.src');

    const repeated = await runCli([...base, '--exclude=role', '--exclude', 'tools'], { cwd: rootDir });
    expect(repeated.stdout.split('\n')[0]).toBe(
      'response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,rating,checks.r1,checks.r2,note,hidden.src',
    );

    for (const id of ['nope', 'role,', '']) {
      const bad = await runCli([...base, '--exclude', id], { cwd: rootDir });
      expect(bad.code).toBe(2);
      expect(bad.stdout).toBe('');
      expect(bad.stderr).toStartWith('surveysmith: ');
    }
  });

  test('--exclude scrubs excluded question and hidden ids from prefilled and client meta cells', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'priv',
        title: 'Priv',
        hidden: [{ id: 'contact_hidden' }],
        sections: [
          {
            id: 'main',
            title: 'Main',
            questions: [
              {
                id: 'role',
                type: 'single',
                title: 'Role',
                other: true,
                options: [{ value: 'dev', label: 'Dev' }],
              },
              { id: 'contact', type: 'text', title: 'Contact' },
            ],
          },
        ],
      };
      await writeFile(join(dir, 'priv.json'), JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const first = recordLine({
        id: 'resp-1',
        submittedAt: '2026-12-19T10:00:00.000Z',
        durationSeconds: 10,
        surveyId: 'priv',
        definitionHash: hash,
        answers: {
          role: 'other',
          'role.other': 'Designer',
          contact: 'SECRET_EMAIL@example.com',
        },
        hidden: { contact_hidden: 'SECRET_HIDDEN' },
        meta: {
          outcome: 'complete',
          prefilled: {
            contact: 'SECRET_PREFILLED_EMAIL@example.com',
            'contact.other': 'SECRET_PREFILLED_OTHER',
            role: 'dev',
          },
          client: {
            contact: 'SECRET_CLIENT',
            nested: { contact: 'SECRET_NESTED', keep: 1 },
            answers: { contact: 'SECRET_CLIENT_ANSWER' },
            arr: [{ contact: 'SECRET_CLIENT_ARR' }],
            screen: 12,
          },
        },
      });
      const second = recordLine({
        id: 'resp-2',
        surveyId: 'priv',
        definitionHash: hash,
        answers: { role: 'dev' },
        meta: { outcome: 'complete', prefilled: 'SECRET_PREFILLED_STRING', client: {} },
      });
      await writeFile(join(dir, 'responses.jsonl'), `${first}${second}`);
      const result = await runCli(['export', 'priv.json', 'responses.jsonl', '--exclude', 'contact,contact_hidden'], {
        cwd: dir,
      });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      const csv = result.stdout;
      expect(csv).not.toContain('SECRET_');
      expect(csv).not.toContain('contact');
      expect(csv).toContain('"{""role"":""dev""}"');
      expect(csv).toContain('""nested"":{""keep"":1}');
      expect(csv).toContain('""screen"":12');
      expect(csv.split('\n')[0]).toBe(
        'response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,role,role.other',
      );
    });
  });

  test('export accepts --def and --in alongside positional arguments', async () => {
    const expected = await readFile(join(exportFixtureDir, 'expected.csv'), 'utf8');
    const definition = 'fixtures/cli/export/csv-example.yaml';
    const responses = 'fixtures/cli/export/responses.jsonl';
    for (const args of [
      ['export', '--def', definition, '--in', responses],
      ['export', `--def=${definition}`, `--in=${responses}`],
      ['export', '--def', definition, responses],
      ['export', '--in', responses, definition],
    ]) {
      const result = await runCli(args, { cwd: rootDir });
      expect(result).toEqual({ code: 0, stdout: expected, stderr: '' });
    }
    for (const args of [
      ['export', '--def', definition, '--def', definition, '--in', responses],
      ['export', definition, responses, '--in', responses],
      ['export', definition, responses, '--def', definition],
      ['export', '--def'],
      ['export', '--def', '', '--in', responses],
      ['export', '--in'],
    ]) {
      const result = await runCli(args, { cwd: rootDir });
      expect(result.code).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toStartWith('surveysmith: ');
    }
  });

  test('CSV quoting and formula-injection defense', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'injection',
        title: 'Injection',
        hidden: [{ id: 'src' }],
        sections: [
          {
            id: 'main',
            title: 'Main',
            questions: [
              { id: 'note', type: 'text', title: 'Note' },
              { id: 'count', type: 'number', title: 'Count' },
              { id: 'flag', type: 'boolean', title: 'Flag' },
              {
                id: 'pick',
                type: 'multi',
                title: 'Pick',
                options: [
                  { value: 'a,b', label: 'Comma' },
                  { value: 'q"v', label: 'Quote' },
                  { value: 'line\nbreak', label: 'Newline' },
                ],
              },
            ],
          },
        ],
      };
      await writeFile(join(dir, 'injection.json'), JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const record = (id: string, note: string, count: number, src: string) =>
        recordLine({
          id,
          surveyId: 'injection',
          definitionHash: hash,
          answers: { note, count, flag: false, pick: ['a,b', 'q"v'] },
          hidden: { src },
          meta: { outcome: 'complete' },
        });
      await writeFile(
        join(dir, 'responses.jsonl'),
        [
          record('r1', '=SUM(A1:A2)', -3, '@cmd'),
          record('r2', '\tTabbed', 5, 'safe'),
          record('r3', '=HYPERLINK("x","y")', 0, 'safe'),
          record('r4', 'say "hi", next\r\nline', 1, 'safe'),
        ].join(''),
      );
      const result = await runCli(['export', 'injection.json', 'responses.jsonl'], { cwd: dir });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      const header = `response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,note,count,flag,"pick.a,b","pick.q""v","pick.line\nbreak",hidden.src`;
      const quotedHyperlink = `"'=HYPERLINK(""x"",""y"")"`;
      const quotedMultiline = `"say ""hi"", next\r\nline"`;
      const rows = [
        `r1,,,injection,${hash},complete,{},{},'=SUM(A1:A2),'-3,false,1,1,0,'@cmd`,
        `r2,,,injection,${hash},complete,{},{},'\tTabbed,5,false,1,1,0,safe`,
        `r3,,,injection,${hash},complete,{},{},${quotedHyperlink},0,false,1,1,0,safe`,
        `r4,,,injection,${hash},complete,{},{},${quotedMultiline},1,false,1,1,0,safe`,
      ];
      expect(result.stdout).toBe(`${header}\n${rows.join('\n')}\n`);
    });
  });

  test('warnings for hash, surveyId and unknown ids go to stderr and keep going', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'warn',
        title: 'Warn',
        hidden: [{ id: 'src' }],
        sections: [{ id: 'main', title: 'Main', questions: [{ id: 'note', type: 'text', title: 'Note' }] }],
      };
      await writeFile(join(dir, 'warn.json'), JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const records = [
        recordLine({
          id: 'r1',
          surveyId: 'other',
          definitionHash: 'sha256:not-it',
          answers: { note: 'ok', 'bad\u001b[31m\r\nid': 'x' },
          hidden: { src: 'web', extra: 'x' },
          meta: { outcome: 'complete' },
        }),
        recordLine({ id: 'r2', definitionHash: hash, answers: { note: 'ok' }, meta: { outcome: 'complete' } }),
      ];
      await writeFile(join(dir, 'responses.jsonl'), records.join(''));
      const result = await runCli(['export', 'warn.json', 'responses.jsonl'], { cwd: dir });
      expect(result.code).toBe(0);
      expect(result.stdout.split('\n')[0]).toBe(
        'response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,note,hidden.src',
      );
      expect(result.stdout).toContain('r1,,,other,sha256:not-it,complete,{},{}');
      expect(result.stdout).toContain('r2,,,,' + hash);
      expect(result.stderr).toContain('line 1: definitionHash does not match the definition');
      expect(result.stderr).toContain('line 1: surveyId does not match "warn"');
      expect(result.stderr).toContain('line 1: unknown hidden id "extra"');
      expect(result.stderr).toContain('line 2: surveyId is missing; expected "warn"');
      expect(result.stderr).not.toContain('\u001b');
      expect(result.stderr).toContain('\\x1b');
      expect(result.stderr).toContain('\\r');
      expect(result.stderr).toContain('\\n');
    });
  });

  test('bounds warning output with a summary line', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'cap',
        title: 'Cap',
        sections: [{ id: 'main', title: 'Main', questions: [{ id: 'note', type: 'text', title: 'Note' }] }],
      };
      await writeFile(join(dir, 'cap.json'), JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const line = recordLine({
        surveyId: 'other',
        definitionHash: hash,
        answers: { note: 'ok' },
        meta: { outcome: 'complete' },
      });
      await writeFile(join(dir, 'responses.jsonl'), line.repeat(150));
      const result = await runCli(['export', 'cap.json', 'responses.jsonl', '--no-meta'], { cwd: dir });
      expect(result.code).toBe(0);
      expect(result.stdout.split('\n')[0]).toBe('note');
      const stderrLines = result.stderr.trimEnd().split('\n');
      expect(stderrLines).toHaveLength(MAX_EXPORT_WARNINGS + 1);
      expect(stderrLines.filter((l) => l.startsWith('line '))).toHaveLength(MAX_EXPORT_WARNINGS);
      expect(stderrLines.at(-1)).toBe(`... ${150 - MAX_EXPORT_WARNINGS} more warnings`);
    });
  });

  test('deeply nested JSONL lines exit 1 with a line number and no partial CSV', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'deep',
        title: 'Deep',
        sections: [{ id: 'main', title: 'Main', questions: [{ id: 'note', type: 'text', title: 'Note' }] }],
      };
      await writeFile(join(dir, 'deep.json'), JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const nested = `${'['.repeat(80000)}${']'.repeat(80000)}`;
      const deepLine = `{"surveyId":"deep","definitionHash":"${hash}","answers":{"note":${nested}},"meta":{"outcome":"complete"}}\n`;
      expect(Buffer.byteLength(deepLine)).toBeLessThan(MAX_RESPONSE_LINE_BYTES);
      await writeFile(join(dir, 'responses.jsonl'), deepLine);
      const result = await runCli(['export', 'deep.json', 'responses.jsonl'], { cwd: dir });
      expect(result.code).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain('line 1: record nested too deeply');

      const out = join(dir, 'out.csv');
      await writeFile(out, 'keep\n');
      const withOut = await runCli(['export', 'deep.json', 'responses.jsonl', '--out', out], { cwd: dir });
      expect(withOut.code).toBe(1);
      expect(withOut.stdout).toBe('');
      expect(withOut.stderr).toContain('line 1: record nested too deeply');
      expect(await readFile(out, 'utf8')).toBe('keep\n');
      expect((await readdir(dir)).filter((name) => name.startsWith('.surveysmith-'))).toEqual([]);
    });
  });

  test('malformed records abort with line number and exit 1 without touching output', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'def.json'),
        JSON.stringify({
          schemaVersion: 1,
          id: 'malformed',
          title: 'Malformed',
          sections: [{ id: 'main', title: 'Main', questions: [{ id: 'note', type: 'text', title: 'Note' }] }],
        }),
      );
      const hash = await hashDefinition(JSON.parse(await readFile(join(dir, 'def.json'), 'utf8')) as SurveyDefinition);
      const valid = JSON.stringify({
        surveyId: 'malformed',
        definitionHash: hash,
        answers: { note: 'ok' },
        meta: { outcome: 'complete' },
      });
      const cases: [string, string][] = [
        ['not json', 'line 2: invalid JSON'],
        ['[]', 'line 2: expected a JSON object'],
        ['{"answers":{},"meta":{}}', 'line 2: missing string "definitionHash"'],
        ['{"definitionHash":"x","meta":{}}', 'line 2: missing object "answers"'],
        ['{"definitionHash":"x","answers":{},"meta":[]}', 'line 2: missing object "meta"'],
        ['{"definitionHash":"x","answers":{},"meta":{},"hidden":[]}', 'line 2: "hidden" must be an object'],
      ];
      for (const [bad, expected] of cases) {
        await writeFile(join(dir, 'responses.jsonl'), `${valid}\n${bad}\n`);
        const result = await runCli(['export', 'def.json', 'responses.jsonl'], { cwd: dir });
        expect(result.code).toBe(1);
        expect(result.stderr).toContain(expected);
      }

      const existing = join(dir, 'existing.csv');
      await writeFile(existing, 'keep me\n');
      await writeFile(join(dir, 'responses.jsonl'), `${valid}\nnot json\n`);
      const withOut = await runCli(['export', 'def.json', 'responses.jsonl', '--out', existing], { cwd: dir });
      expect(withOut.code).toBe(1);
      expect(withOut.stdout).toBe('');
      expect(withOut.stderr).toContain('line 2: invalid JSON');
      expect(await readFile(existing, 'utf8')).toBe('keep me\n');
      expect((await readdir(dir)).filter((name) => name.startsWith('.surveysmith-'))).toEqual([]);
    });
  });

  test('line cap, invalid UTF-8, CRLF and empty input handling', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'def.json'),
        JSON.stringify({
          schemaVersion: 1,
          id: 'edge',
          title: 'Edge',
          sections: [{ id: 'main', title: 'Main', questions: [{ id: 'note', type: 'text', title: 'Note' }] }],
        }),
      );
      const hash = await hashDefinition(JSON.parse(await readFile(join(dir, 'def.json'), 'utf8')) as SurveyDefinition);
      const valid = JSON.stringify({
        surveyId: 'edge',
        definitionHash: hash,
        answers: { note: 'ok' },
        meta: { outcome: 'complete' },
      });

      await writeFile(join(dir, 'empty.jsonl'), '');
      const empty = await runCli(['export', 'def.json', 'empty.jsonl'], { cwd: dir });
      expect(empty.code).toBe(0);
      expect(empty.stdout).toBe(
        'response_id,submitted_at,duration_seconds,survey_id,definition_hash,outcome,prefilled,client,note\n',
      );

      await writeFile(join(dir, 'crlf.jsonl'), `${valid}\r\n${valid}`);
      const crlf = await runCli(['export', 'def.json', 'crlf.jsonl', '--no-meta'], { cwd: dir });
      expect(crlf.code).toBe(0);
      expect(crlf.stdout).toBe('note\nok\nok\n');

      await writeFile(join(dir, 'blank.jsonl'), `${valid}\n\n${valid}\n`);
      const blank = await runCli(['export', 'def.json', 'blank.jsonl'], { cwd: dir });
      expect(blank.code).toBe(1);
      expect(blank.stderr).toContain('line 2: invalid JSON');

      await writeFile(join(dir, 'utf8.jsonl'), Buffer.from([0xff, 0xfe, 0x0a]));
      const utf8 = await runCli(['export', 'def.json', 'utf8.jsonl'], { cwd: dir });
      expect(utf8.code).toBe(1);
      expect(utf8.stderr).toContain('line 1: invalid UTF-8');

      await writeFile(join(dir, 'long.jsonl'), 'x'.repeat(MAX_RESPONSE_LINE_BYTES + 1));
      const long = await runCli(['export', 'def.json', 'long.jsonl'], { cwd: dir });
      expect(long.code).toBe(1);
      expect(long.stderr).toContain(`line 1: line exceeds ${MAX_RESPONSE_LINE_BYTES} bytes`);
    });
  });

  test('--out refuses to overwrite either input, replaces atomically and validates definition first', async () => {
    await withTempDir(async (dir) => {
      const definition = await readFile(join(exportFixtureDir, 'csv-example.yaml'), 'utf8');
      const responses = await readFile(join(exportFixtureDir, 'responses.jsonl'), 'utf8');
      await writeFile(join(dir, 'def.yaml'), definition);
      await writeFile(join(dir, 'responses.jsonl'), responses);
      const sameDefinition = await runCli(['export', 'def.yaml', 'responses.jsonl', '--out', 'def.yaml'], {
        cwd: dir,
      });
      expect(sameDefinition.code).toBe(2);
      expect(sameDefinition.stderr).toContain('refusing to overwrite input file');
      expect(await readFile(join(dir, 'def.yaml'), 'utf8')).toBe(definition);
      const sameResponses = await runCli(['export', 'def.yaml', 'responses.jsonl', '--out', 'responses.jsonl'], {
        cwd: dir,
      });
      expect(sameResponses.code).toBe(2);
      expect(sameResponses.stderr).toContain('refusing to overwrite input file');
      expect(await readFile(join(dir, 'responses.jsonl'), 'utf8')).toBe(responses);
      symlinkSync('def.yaml', join(dir, 'link.yaml'));
      const linked = await runCli(['export', 'def.yaml', 'responses.jsonl', '--out', 'link.yaml'], { cwd: dir });
      expect(linked.code).toBe(2);
      expect(await readFile(join(dir, 'def.yaml'), 'utf8')).toBe(definition);
      expect(lstatSync(join(dir, 'link.yaml')).isSymbolicLink()).toBe(true);

      const outDir = join(dir, 'outdir');
      await mkdir(outDir);
      const failed = await runCli(['export', 'def.yaml', 'responses.jsonl', '--out', outDir], { cwd: dir });
      expect(failed.code).toBe(2);
      expect((await readdir(dir)).filter((name) => name.startsWith('.surveysmith-'))).toEqual([]);
      expect((await readdir(outDir)).length).toBe(0);

      const invalid = await runCli(
        ['export', 'fixtures/invalid/logic/logic-unknown-question.yaml', 'fixtures/cli/export/responses.jsonl'],
        { cwd: rootDir },
      );
      expect(invalid.code).toBe(1);
      expect(invalid.stdout).toBe('');
      expect(invalid.stderr).toContain('logic/unknown-question');
    });
  });

  test('usage errors exit 2 and help prints usage', async () => {
    const help = await runCli(['--help'], { cwd: rootDir });
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('surveysmith lint <file> [--json]');
    expect(help.stdout).toContain('surveysmith export <definition> <responses.jsonl>');
    expect(help.stdout).toContain('--def');
    expect(help.stdout).toContain('--in');
    const exportHelp = await runCli(['export', '--help'], { cwd: rootDir });
    expect(exportHelp.code).toBe(0);
    expect(exportHelp.stdout).toContain('surveysmith export <definition> <responses.jsonl>');
    expect(exportHelp.stdout).toContain('surveysmith export --def <definition> --in <responses.jsonl>');

    for (const args of [
      ['export'],
      ['export', 'fixtures/cli/export/csv-example.yaml'],
      ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl', 'extra'],
      ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl', '--bogus'],
      ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl', '--out'],
      ['export', 'fixtures/cli/export/csv-example.yaml', 'fixtures/cli/export/responses.jsonl', '--out', ''],
      ['export', 'does-not-exist.yaml', 'fixtures/cli/export/responses.jsonl'],
      ['export', 'fixtures/cli/export/csv-example.yaml', 'does-not-exist.jsonl'],
    ]) {
      const result = await runCli(args, { cwd: rootDir });
      expect(result.code).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toStartWith('surveysmith: ');
    }
  });

  test('streams a 100k-line JSONL file within a sane time budget', async () => {
    await withTempDir(async (dir) => {
      const definition = {
        schemaVersion: 1,
        id: 'perf',
        title: 'Perf',
        sections: [{ id: 'main', title: 'Main', questions: [{ id: 'note', type: 'text', title: 'Note' }] }],
      };
      await writeFile(join(dir, 'perf.json'), JSON.stringify(definition));
      const hash = await hashDefinition(definition as SurveyDefinition);
      const line = `${JSON.stringify({
        surveyId: 'perf',
        definitionHash: hash,
        answers: { note: 'ok' },
        meta: { outcome: 'complete' },
      })}\n`;
      const responsesPath = join(dir, 'many.jsonl');
      const chunks: string[] = [];
      for (let batch = 0; batch < 100; batch += 1) chunks.push(line.repeat(1000));
      await writeFile(responsesPath, chunks.join(''));
      const out = join(dir, 'many.csv');
      const started = performance.now();
      const result = await runCli(['export', 'perf.json', 'many.jsonl', '--out', out, '--no-meta'], {
        cwd: dir,
      });
      const elapsed = performance.now() - started;
      expect(result).toEqual({ code: 0, stdout: '', stderr: '' });
      expect(elapsed).toBeLessThan(15000);
      const csv = await readFile(out, 'utf8');
      expect(csv.startsWith('note\n')).toBe(true);
      expect(csv.split('\n').length).toBe(100002);
    });
  }, 30000);
});

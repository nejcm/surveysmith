import { hashDefinition } from '@surveysmith/core';
import { describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_INPUT_BYTES } from '../src/loader';
import { runCli } from '../src/run';

const rootDir = join(import.meta.dir, '../../..');
const fixtureExtensions = ['.yaml', '.yml', '.json'];

async function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), 'surveysmith-cli-'));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function fixtureNames(directory: string): string[] {
  return readdirSync(directory)
    .filter((name) => fixtureExtensions.some((extension) => name.endsWith(extension)))
    .filter((name) => !name.endsWith('.expect.json'))
    .toSorted();
}

function assertKeysSorted(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value) assertKeysSorted(item);
    return;
  }
  if (typeof value === 'object' && value !== null) {
    const keys = Object.keys(value);
    expect(keys).toEqual([...keys].toSorted());
    for (const key of keys) assertKeysSorted((value as Record<string, unknown>)[key]);
  }
}

describe('validate golden files', () => {
  for (const kind of ['schema', 'logic'] as const) {
    test(`--json matches the committed golden output for every invalid ${kind} fixture`, async () => {
      const fixtureDir = join(rootDir, 'fixtures/invalid', kind);
      const names = fixtureNames(fixtureDir);
      expect(names.length).toBeGreaterThan(0);
      const goldenDir = join(rootDir, 'fixtures/cli', kind);
      const goldenNames = (await readdir(goldenDir)).filter((name) => name.endsWith('.json')).toSorted();
      const expectedGolden = names.map((name) => `${name.slice(0, name.lastIndexOf('.'))}.json`).toSorted();
      expect(goldenNames).toEqual(expectedGolden);

      for (const name of names) {
        const relative = `fixtures/invalid/${kind}/${name}`;
        const result = await runCli(['validate', relative, '--json'], { cwd: rootDir });
        expect(result.stderr).toBe('');
        const golden = await readFile(join(goldenDir, `${name.slice(0, name.lastIndexOf('.'))}.json`), 'utf8');
        expect(result.stdout).toBe(golden);
        const parsed = JSON.parse(result.stdout) as {
          file: string;
          ok: boolean;
          issues: { code: string; severity: string; path: string; line: number; column: number; message: string }[];
        };
        const hasError = parsed.issues.some((issue) => issue.severity === 'error');
        expect(result.code).toBe(hasError ? 1 : 0);
        expect(parsed.file).toBe(relative);
        expect(parsed.ok).toBe(!hasError);
        expect(parsed.issues.length).toBeGreaterThan(0);
        for (const issue of parsed.issues) {
          expect(typeof issue.code).toBe('string');
          expect(typeof issue.path).toBe('string');
          expect(issue.line).toBeGreaterThanOrEqual(1);
          expect(issue.column).toBeGreaterThanOrEqual(1);
          expect(typeof issue.message).toBe('string');
        }
      }
    });
  }

  test('every valid fixture and the sample survey validate with 0 errors', async () => {
    const validDir = join(rootDir, 'fixtures/valid');
    const paths = [
      ...fixtureNames(validDir).map((name) => `fixtures/valid/${name}`),
      'examples/sample-survey/survey.yaml',
    ];
    expect(paths.length).toBeGreaterThan(1);
    for (const relative of paths) {
      const result = await runCli(['validate', relative, '--json'], { cwd: rootDir });
      expect(result.code).toBe(0);
      expect(result.stderr).toBe('');
      const parsed = JSON.parse(result.stdout) as {
        ok: boolean;
        issues: { severity: string }[];
      };
      expect(parsed.ok).toBe(true);
      expect(parsed.issues.filter((issue) => issue.severity === 'error')).toEqual([]);
    }
  });
});

describe('validate command', () => {
  test('text output uses file:line:col severity code message with an indented hint', async () => {
    const result = await runCli(['validate', 'fixtures/invalid/logic/logic-unknown-question.yaml'], {
      cwd: rootDir,
    });
    expect(result.code).toBe(1);
    expect(result.stderr).toBe('');
    expect(result.stdout).toMatch(
      /^fixtures\/invalid\/logic\/logic-unknown-question\.yaml:13:25 error logic\/unknown-question /,
    );
    expect(result.stdout).toContain('\n  hint: ');
  });

  test('help and version exit 0 and print usage; usage errors exit 2', async () => {
    const help = await runCli(['--help'], { cwd: rootDir });
    expect(help.code).toBe(0);
    expect(help.stdout).toContain('Usage: surveysmith validate <file>');
    const validateHelp = await runCli(['validate', '--help'], { cwd: rootDir });
    expect(validateHelp.code).toBe(0);
    expect(validateHelp.stdout).toContain('Usage: surveysmith validate <file>');
    const version = await runCli(['--version'], { cwd: rootDir });
    expect(version.code).toBe(0);
    expect(version.stdout).toMatch(/^surveysmith \d+\.\d+\.\d+\n$/);

    for (const args of [
      [],
      ['unknown-command'],
      ['validate'],
      ['validate', '--bogus'],
      ['validate', 'fixtures/valid/basic.json', 'extra.json'],
      ['validate', 'does-not-exist.yaml'],
      ['validate', 'fixtures/valid/basic.json', '--out'],
    ]) {
      const result = await runCli(args, { cwd: rootDir });
      expect(result.code).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toStartWith('surveysmith: ');
    }
  });

  test('bin entry sets the process exit code under Bun', async () => {
    const child = Bun.spawn([process.execPath, join(rootDir, 'packages/cli/src/cli.ts')], {
      cwd: rootDir,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    expect(await child.exited).toBe(2);
  });

  test('reports duplicate YAML keys with the enclosing path and duplicate line', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'duplicate.yaml'),
        [
          'schemaVersion: 1',
          'id: duplicate',
          'title: Duplicate',
          'sections:',
          '  - id: main',
          '    title: One',
          '    title: Two',
          '    questions:',
          '      - id: q1',
          '        type: text',
          '        title: Q1',
          '',
        ].join('\n'),
      );
      const result = await runCli(['validate', 'duplicate.yaml', '--json'], { cwd: dir });
      expect(result.code).toBe(1);
      const parsed = JSON.parse(result.stdout) as {
        issues: { code: string; path: string; line: number; column: number; message: string; hint?: string }[];
      };
      expect(parsed.issues).toHaveLength(1);
      expect(parsed.issues[0]).toMatchObject({
        code: 'schema/duplicate-key',
        path: '/sections/0',
        line: 7,
        column: 5,
      });
      expect(parsed.issues[0]?.message).toContain('title');
      expect(parsed.issues[0]?.hint).toContain('title');

      await writeFile(join(dir, 'duplicate.json'), '{"schemaVersion":1,"id":"dup","title":"A","title":"B"}\n');
      const jsonResult = await runCli(['validate', 'duplicate.json', '--json'], { cwd: dir });
      expect(jsonResult.code).toBe(1);
      const jsonParsed = JSON.parse(jsonResult.stdout) as {
        issues: { code: string; path: string; line: number; column: number }[];
      };
      expect(jsonParsed.issues[0]).toMatchObject({
        code: 'schema/duplicate-key',
        path: '',
        line: 1,
        column: 43,
      });
    });
  });

  test('reports an unquoted - >90% parse error at its line', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'percent.yaml'),
        [
          'schemaVersion: 1',
          'id: percent',
          'title: Percent',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: single',
          '        title: Pick',
          '        options:',
          '          - >90%',
          '',
        ].join('\n'),
      );
      const result = await runCli(['validate', 'percent.yaml', '--json'], { cwd: dir });
      expect(result.code).toBe(1);
      const parsed = JSON.parse(result.stdout) as {
        issues: { code: string; line: number; column: number; message: string }[];
      };
      expect(parsed.issues).toHaveLength(1);
      expect(parsed.issues[0]?.code).toBe('schema/parse-error');
      expect(parsed.issues[0]?.line).toBe(11);
      expect(parsed.issues[0]?.column).toBeGreaterThanOrEqual(1);
      expect(parsed.issues[0]?.message.length).toBeGreaterThan(0);
    });
  });

  test('YAML 1.2 core keeps yes/no/on/off as strings', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'booleans.yaml'),
        [
          'schemaVersion: 1',
          'id: booleans',
          'title: Yes',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: single',
          '        title: Pick',
          '        options:',
          '          - { value: yes, label: Yes }',
          '          - { value: no, label: No }',
          '          - { value: on, label: On }',
          '          - { value: off, label: Off }',
          '',
        ].join('\n'),
      );
      const result = await runCli(['validate', 'booleans.yaml', '--json'], { cwd: dir });
      expect(result.code).toBe(0);
      const parsed = JSON.parse(result.stdout) as { ok: boolean; issues: unknown[] };
      expect(parsed.ok).toBe(true);
      expect(parsed.issues).toEqual([]);
    });
  });

  test('a typo in a condition question id is reported at the value line and column', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'typo.yaml'),
        [
          'schemaVersion: 1',
          'id: typo',
          'title: Typo',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: text',
          '        title: First',
          '      - id: q2',
          '        type: text',
          '        title: Second',
          '        visibleIf:',
          '          q: q1_typo',
          '          answered: true',
          '',
        ].join('\n'),
      );
      const result = await runCli(['validate', 'typo.yaml', '--json'], { cwd: dir });
      expect(result.code).toBe(1);
      const parsed = JSON.parse(result.stdout) as {
        issues: { code: string; path: string; line: number; column: number; message: string }[];
      };
      expect(parsed.issues).toContainEqual(
        expect.objectContaining({
          code: 'logic/unknown-question',
          path: '/sections/0/questions/1/visibleIf/q',
          line: 14,
          column: 14,
        }),
      );
      expect(parsed.issues[0]?.message).toContain('q1_typo');
    });
  });

  test('--out writes canonical JSON and prints the hash matching core hashDefinition', async () => {
    await withTempDir(async (dir) => {
      const out = join(dir, 'survey.json');
      const result = await runCli(['validate', 'fixtures/valid/basic.json', '--out', out, '--json'], {
        cwd: rootDir,
      });
      expect(result.code).toBe(0);
      const parsed = JSON.parse(result.stdout) as { ok: boolean; hash: string };
      expect(parsed.ok).toBe(true);
      expect(parsed.hash).toMatch(/^sha256:[0-9a-f]{64}$/);

      const writtenText = await readFile(out, 'utf8');
      const written = JSON.parse(writtenText) as unknown;
      assertKeysSorted(written);
      expect(writtenText.endsWith('\n')).toBe(true);
      expect(parsed.hash).toBe(await hashDefinition(written as Parameters<typeof hashDefinition>[0]));

      const input = JSON.parse(await readFile(join(rootDir, 'fixtures/valid/basic.json'), 'utf8')) as unknown;
      expect(parsed.hash).toBe(await hashDefinition(input as Parameters<typeof hashDefinition>[0]));

      const sampleOut = join(dir, 'sample.json');
      const textResult = await runCli(['validate', 'examples/sample-survey/survey.yaml', '--out', sampleOut], {
        cwd: rootDir,
      });
      expect(textResult.code).toBe(0);
      expect(textResult.stdout.trim()).toMatch(/^sha256:[0-9a-f]{64}$/);
      const sampleWritten = JSON.parse(await readFile(sampleOut, 'utf8')) as unknown;
      expect(textResult.stdout.trim()).toBe(
        await hashDefinition(sampleWritten as Parameters<typeof hashDefinition>[0]),
      );
    });
  });

  test('hostile inputs fail fast with exit 1 instead of crashing', async () => {
    await withTempDir(async (dir) => {
      const huge = join(dir, 'huge.yaml');
      await writeFile(huge, 'a'.repeat(MAX_INPUT_BYTES + 1));

      const lines = ['schemaVersion: 1', 'id: bomb', 'title: Bomb', 'extra0: &a0 [x,x,x,x,x,x,x,x,x,x]'];
      let previous = 'a0';
      for (let index = 1; index <= 7; index += 1) {
        lines.push(`a${index}: &a${index} [*${previous}, *${previous}, *${previous}, *${previous}]`);
        previous = `a${index}`;
      }
      lines.push(
        'sections:',
        '  - id: main',
        '    questions:',
        '      - id: q',
        '        type: text',
        '        title: Q',
        '',
      );
      const bomb = join(dir, 'bomb.yaml');
      await writeFile(bomb, lines.join('\n'));

      const deep = join(dir, 'deep.yaml');
      await writeFile(deep, `${'['.repeat(20000)}${']'.repeat(20000)}\n`);

      for (const [name, expectedCode] of [
        ['huge.yaml', 'schema/parse-error'],
        ['bomb.yaml', 'schema/parse-error'],
        ['deep.yaml', 'schema/parse-error'],
      ] as const) {
        const started = performance.now();
        const result = await runCli(['validate', name, '--json'], { cwd: dir });
        const elapsed = performance.now() - started;
        expect(result.code).toBe(1);
        expect(elapsed).toBeLessThan(5000);
        const parsed = JSON.parse(result.stdout) as { ok: boolean; issues: { code: string }[] };
        expect(parsed.ok).toBe(false);
        expect(parsed.issues.some((issue) => issue.code === expectedCode)).toBe(true);
      }
    });
  });
});

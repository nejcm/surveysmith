import { hashDefinition } from '@nejcm/surveysmith-core';
import { describe, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { lstatSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_INPUT_BYTES } from '../src/validate/loader';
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
          issues: {
            code: string;
            severity: string;
            path: string;
            line: number;
            column: number;
            message: string;
            hint?: string;
          }[];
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
          expect(issue.message).not.toContain('undefined');
          expect(issue.message.endsWith(': .')).toBe(false);
          expect(issue.hint ?? '').not.toContain('undefined');
          expect((issue.hint ?? '').endsWith(': ')).toBe(false);
        }
      }
    });
  }

  test('enum and const diagnostics list the allowed values', async () => {
    const typeResult = await runCli(['validate', 'fixtures/invalid/schema/unknown-question-type.yaml', '--json'], {
      cwd: rootDir,
    });
    const typeIssues = (JSON.parse(typeResult.stdout) as { issues: { message: string; hint: string }[] }).issues;
    expect(typeIssues[0]?.message).toContain('single');
    expect(typeIssues[0]?.message).toContain('ranking');
    expect(typeIssues[0]?.hint).toContain('single');
    expect(typeIssues[0]?.hint).toContain('ranking');

    const versionResult = await runCli(['validate', 'fixtures/invalid/schema/schema-version-2.yaml', '--json'], {
      cwd: rootDir,
    });
    const versionIssues = (JSON.parse(versionResult.stdout) as { issues: { message: string; hint: string }[] }).issues;
    expect(versionIssues[0]?.message).toContain('1');
    expect(versionIssues[0]?.hint).toContain('1');
    expect(versionIssues[0]?.message).not.toContain('undefined');
  });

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
      ['validate', 'fixtures/valid/basic.json', '--out', '--json'],
      ['validate', 'fixtures/valid/basic.json', '--out', ''],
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

      const schemaOut = join(dir, 'schema.json');
      const schemaResult = await runCli(['validate', 'fixtures/valid/schema-reference.json', '--out', schemaOut], {
        cwd: rootDir,
      });
      expect(schemaResult.code).toBe(0);
      const schemaWritten = JSON.parse(await readFile(schemaOut, 'utf8')) as Record<string, unknown>;
      expect(Object.hasOwn(schemaWritten, '$schema')).toBe(false);
      expect(schemaResult.stdout.trim()).toBe(
        await hashDefinition(schemaWritten as unknown as Parameters<typeof hashDefinition>[0]),
      );
      const schemaInput = JSON.parse(
        await readFile(join(rootDir, 'fixtures/valid/schema-reference.json'), 'utf8'),
      ) as unknown;
      expect(schemaResult.stdout.trim()).toBe(
        await hashDefinition(schemaInput as Parameters<typeof hashDefinition>[0]),
      );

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

  test('--out refuses to overwrite the input file, replaces atomically, and cleans temp files', async () => {
    await withTempDir(async (dir) => {
      const original = await readFile(join(rootDir, 'fixtures/valid/basic.json'), 'utf8');
      const selfPath = join(dir, 'self.json');
      await writeFile(selfPath, original);
      const same = await runCli(['validate', 'self.json', '--out', 'self.json'], { cwd: dir });
      expect(same.code).toBe(2);
      expect(same.stderr).toContain('refusing to overwrite input file');
      expect(await readFile(selfPath, 'utf8')).toBe(original);

      const targetPath = join(dir, 'target.json');
      await writeFile(targetPath, original);
      const linkName = 'link.json';
      symlinkSync('target.json', join(dir, linkName));
      const linked = await runCli(['validate', 'target.json', '--out', linkName], { cwd: dir });
      expect(linked.code).toBe(2);
      expect(linked.stderr).toContain('refusing to overwrite input file');
      expect(await readFile(targetPath, 'utf8')).toBe(original);
      expect(lstatSync(join(dir, linkName)).isSymbolicLink()).toBe(true);

      const existingOut = join(dir, 'existing.json');
      await writeFile(existingOut, 'old content\n');
      const replaced = await runCli(['validate', 'fixtures/valid/basic.json', '--out', existingOut], {
        cwd: rootDir,
      });
      expect(replaced.code).toBe(0);
      expect(JSON.parse(await readFile(existingOut, 'utf8'))).toMatchObject({ id: 'basic-json' });
      expect((await readdir(dir)).filter((name) => name.startsWith('.surveysmith-'))).toEqual([]);

      const outDir = join(dir, 'outdir');
      await mkdir(outDir);
      const failed = await runCli(['validate', 'fixtures/valid/basic.json', '--out', outDir], { cwd: rootDir });
      expect(failed.code).toBe(2);
      expect((await readdir(dir)).filter((name) => name.startsWith('.surveysmith-'))).toEqual([]);
      expect((await readdir(outDir)).length).toBe(0);
    });
  });

  test('question type diagnostics do not leak child errors', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'invalid-type.yaml'),
        [
          'schemaVersion: 1',
          'id: invalid-type',
          'title: Invalid type',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: bogus',
          '        title: 123',
          '        options:',
          '          - value: a',
          '            label: 456',
          '        visibleIf: { q: q1, foo: bar }',
          '',
        ].join('\n'),
      );
      const invalid = await runCli(['validate', 'invalid-type.yaml', '--json'], { cwd: dir });
      expect(invalid.code).toBe(1);
      const invalidParsed = JSON.parse(invalid.stdout) as {
        issues: { code: string; path: string }[];
      };
      expect(invalidParsed.issues).toHaveLength(1);
      expect(invalidParsed.issues[0]).toMatchObject({
        code: 'schema/enum',
        path: '/sections/0/questions/0/type',
      });

      await writeFile(
        join(dir, 'missing-type.yaml'),
        [
          'schemaVersion: 1',
          'id: missing-type',
          'title: Missing type',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        title: 123',
          '',
        ].join('\n'),
      );
      const missing = await runCli(['validate', 'missing-type.yaml', '--json'], { cwd: dir });
      expect(missing.code).toBe(1);
      const missingParsed = JSON.parse(missing.stdout) as {
        issues: { code: string; path: string }[];
      };
      expect(missingParsed.issues).toHaveLength(1);
      expect(missingParsed.issues[0]).toMatchObject({
        code: 'schema/required',
        path: '/sections/0/questions/0',
      });

      await writeFile(
        join(dir, 'mismatched.yaml'),
        [
          'schemaVersion: 1',
          'id: mismatched',
          'title: Mismatched',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: text',
          '        title: Fine',
          '        options:',
          '          - { value: a, label: 456 }',
          '',
        ].join('\n'),
      );
      const mismatched = await runCli(['validate', 'mismatched.yaml', '--json'], { cwd: dir });
      expect(mismatched.code).toBe(1);
      const mismatchedParsed = JSON.parse(mismatched.stdout) as {
        issues: { code: string; path: string; message: string }[];
      };
      expect(mismatchedParsed.issues).toHaveLength(1);
      expect(mismatchedParsed.issues[0]).toMatchObject({
        code: 'schema/additional-properties',
        path: '/sections/0/questions/0',
      });
      expect(mismatchedParsed.issues[0]?.message).toContain('options');
    });
  });

  test('text output escapes control characters in filenames, keys, messages and usage errors', async () => {
    await withTempDir(async (dir) => {
      const evilName = 'evil\u001b[31m\r\nspoof.yaml';
      await writeFile(
        join(dir, evilName),
        [
          'schemaVersion: 1',
          'id: escape',
          'title: Escape',
          '"bad\\u001b[31m\\r\\nspoof": 1',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: text',
          '        title: Q',
          '',
        ].join('\n'),
      );

      const text = await runCli(['validate', evilName], { cwd: dir });
      expect(text.code).toBe(1);
      expect(text.stdout).not.toContain('\u001b');
      expect(text.stdout).not.toContain('\r');
      expect(text.stdout.split('\n')).toHaveLength(3);
      expect(text.stdout).toContain('\\x1b');
      expect(text.stdout).toContain('\\r');
      expect(text.stdout).toContain('\\n');

      const missingName = 'missing\u001b[31m\r\nfile.yaml';
      const usage = await runCli(['validate', missingName], { cwd: dir });
      expect(usage.code).toBe(2);
      expect(usage.stderr).not.toContain('\u001b');
      expect(usage.stderr).not.toContain('\r');
      expect(usage.stderr.split('\n')).toHaveLength(2);
      expect(usage.stderr).toContain('\\x1b');

      const json = await runCli(['validate', evilName, '--json'], { cwd: dir });
      expect(json.code).toBe(1);
      expect(json.stdout).not.toContain('\u001b');
      expect(json.stdout).not.toContain('\r');
      expect(json.stdout).toContain('\\u001b');
      const parsed = JSON.parse(json.stdout) as { file: string; issues: { message: string }[] };
      expect(parsed.file).toBe(evilName);
      expect(parsed.issues[0]?.message).toContain('\u001b');
    });
  });

  test('condition depth cap handles depth 33, cyclic aliases and depth 10,000', async () => {
    await withTempDir(async (dir) => {
      const cyclic = [
        'schemaVersion: 1',
        'id: cyclic',
        'title: Cyclic',
        'sections:',
        '  - id: main',
        '    questions:',
        '      - id: q1',
        '        type: text',
        '        title: First',
        '      - id: q2',
        '        type: text',
        '        title: Second',
        '        visibleIf: &c { not: *c }',
        '',
      ].join('\n');
      await writeFile(join(dir, 'cyclic.yaml'), cyclic);
      const cyclicResult = await runCli(['validate', 'cyclic.yaml', '--json'], { cwd: dir });
      expect(cyclicResult.code).toBe(1);
      const cyclicParsed = JSON.parse(cyclicResult.stdout) as {
        issues: { code: string; path: string }[];
      };
      expect(cyclicParsed.issues.some((issue) => issue.code === 'schema/parse-error')).toBe(false);
      expect(cyclicParsed.issues).toContainEqual(
        expect.objectContaining({
          code: 'logic/too-deep',
          path: '/sections/0/questions/1/visibleIf',
        }),
      );

      const nestedNot = `${'{ not: '.repeat(32)}{ q: q1, foo: bar }${' }'.repeat(32)}`;
      const depth33 = [
        'schemaVersion: 1',
        'id: depth33',
        'title: Depth 33',
        'sections:',
        '  - id: main',
        '    questions:',
        '      - id: q1',
        '        type: text',
        '        title: First',
        '      - id: q2',
        '        type: text',
        '        title: Second',
        `        visibleIf: ${nestedNot}`,
        '',
      ].join('\n');
      await writeFile(join(dir, 'depth33.yaml'), depth33);
      const depth33Result = await runCli(['validate', 'depth33.yaml', '--json'], { cwd: dir });
      expect(depth33Result.code).toBe(1);
      const depth33Parsed = JSON.parse(depth33Result.stdout) as {
        issues: { code: string; path: string }[];
      };
      expect(depth33Parsed.issues).toHaveLength(1);
      expect(depth33Parsed.issues[0]).toMatchObject({
        code: 'logic/too-deep',
        path: '/sections/0/questions/1/visibleIf',
      });

      const deep10000 = `${'{ not: '.repeat(10000)}{ q: q1, answered: true }${' }'.repeat(10000)}`;
      const depth10000 = [
        'schemaVersion: 1',
        'id: depth10000',
        'title: Depth 10000',
        'sections:',
        '  - id: main',
        '    questions:',
        '      - id: q1',
        '        type: text',
        '        title: First',
        '      - id: q2',
        '        type: text',
        '        title: Second',
        `        visibleIf: ${deep10000}`,
        '',
      ].join('\n');
      await writeFile(join(dir, 'depth10000.yaml'), depth10000);
      const started = performance.now();
      const depth10000Result = await runCli(['validate', 'depth10000.yaml', '--json'], { cwd: dir });
      expect(performance.now() - started).toBeLessThan(5000);
      expect(depth10000Result.code).toBe(1);
      const depth10000Parsed = JSON.parse(depth10000Result.stdout) as {
        issues: { code: string; message: string }[];
      };
      expect(depth10000Parsed.issues.length).toBeGreaterThan(0);
      expect(
        depth10000Parsed.issues.some((issue) => issue.code === 'logic/too-deep' || issue.code === 'schema/parse-error'),
      ).toBe(true);
      expect(depth10000Parsed.issues.some((issue) => /stack/i.test(issue.message))).toBe(false);
    });
  });

  test('YAML merge keys are disabled and rejected as unknown properties', async () => {
    await withTempDir(async (dir) => {
      await writeFile(
        join(dir, 'merge.yaml'),
        [
          'schemaVersion: 1',
          'id: merge',
          'title: Merge',
          '<<: &base',
          '  description: from base',
          'sections:',
          '  - id: main',
          '    questions:',
          '      - id: q1',
          '        type: text',
          '        title: Q1',
          '',
        ].join('\n'),
      );
      const result = await runCli(['validate', 'merge.yaml', '--json'], { cwd: dir });
      expect(result.code).toBe(1);
      const parsed = JSON.parse(result.stdout) as {
        issues: { code: string; path: string; message: string }[];
      };
      expect(parsed.issues).toContainEqual(
        expect.objectContaining({
          code: 'schema/additional-properties',
          path: '',
          message: expect.stringContaining('<<'),
        }),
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

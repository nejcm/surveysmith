import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { playwrightFromLock, selectJobs } from './ci-changes';

const script = join(import.meta.dir, 'ci-changes.ts');

function runCli(args: string[], cwd = import.meta.dir): string {
  const result = Bun.spawnSync(['bun', script, ...args], { cwd, stderr: 'pipe' });
  expect(result.exitCode).toBe(0);
  return result.stdout.toString();
}

describe('selectJobs', () => {
  test.each([
    ['dom source', ['packages/dom/src/render/question.ts'], { e2e: true, example: true }],
    ['core source', ['packages/core/src/survey.ts'], { e2e: true, example: true }],
    ['react source', ['packages/react/src/index.ts'], { e2e: true, example: false }],
    ['cli source', ['packages/cli/src/commands/export.ts'], { e2e: false, example: true }],
    ['server source', ['packages/server/src/index.ts'], { e2e: false, example: true }],
    [
      'docs only',
      ['docs/server.md', 'README.md', 'AGENTS.md', '.claude/skills/x/SKILL.md'],
      { e2e: false, example: false },
    ],
    ['site page', ['site/config.md'], { e2e: true, example: false }],
    ['llms.txt', ['llms.txt'], { e2e: true, example: false }],
    ['workflow', ['.github/workflows/ci.yml'], { e2e: true, example: true }],
    ['lockfile', ['bun.lock'], { e2e: true, example: true }],
    ['sample definition', ['examples/sample-survey/survey.yaml'], { e2e: true, example: true }],
    ['worker source', ['examples/sample-survey/src/worker.ts'], { e2e: false, example: true }],
    ['example spec', ['e2e/example.e2e.ts'], { e2e: false, example: true }],
    ['browser spec', ['e2e/sample.e2e.ts'], { e2e: true, example: false }],
    ['unit test only', ['packages/dom/test/render.test.ts', 'scripts/size.test.ts'], { e2e: false, example: false }],
    ['selector itself', ['scripts/ci-changes.ts'], { e2e: true, example: true }],
    ['unknown path', ['something-new/file.bin'], { e2e: true, example: true }],
    ['empty diff', [], { e2e: true, example: true }],
    ['package.json', ['package.json'], { e2e: true, example: true }],
    ['playwright config', ['playwright.config.ts'], { e2e: true, example: false }],
    ['site script', ['scripts/site.ts'], { e2e: true, example: true }],
    ['schema', ['schema/v1.json'], { e2e: true, example: true }],
    ['site logo', ['assets/surveysmith.png'], { e2e: true, example: false }],
    ['valid fixture', ['fixtures/valid/basic.json'], { e2e: true, example: false }],
    ['docs with dom source', ['docs/server.md', 'packages/dom/src/index.ts'], { e2e: true, example: true }],
  ])('%s', (_name, files, expected) => {
    expect(selectJobs(files)).toEqual(expected);
  });
});

describe('playwrightFromLock', () => {
  test('reads the resolved @playwright/test version', () => {
    const lock = '"@playwright/test": ["@playwright/test@1.2.3", "", { "dependencies": { "playwright": "1.2.3" } }],';
    expect(playwrightFromLock(lock)).toBe('1.2.3');
  });

  test('ignores the workspace range', () => {
    expect(() => playwrightFromLock('"@playwright/test": "^1.2.3",')).toThrow('@playwright/test');
  });
});

describe('ci-changes CLI', () => {
  test('runs everything for an all-zero push base', () => {
    expect(runCli(['0000000000000000000000000000000000000000', 'HEAD'])).toContain('e2e=true\nexample=true\n');
  });

  test('runs everything when the base is missing from history', () => {
    expect(runCli(['ffffffffffffffffffffffffffffffffffffffff', 'HEAD'])).toContain('e2e=true\nexample=true\n');
  });

  test('runs everything without a base', () => {
    expect(runCli([])).toContain('e2e=true\nexample=true\n');
  });

  test('prints the browser matrix', () => {
    expect(runCli([])).toContain('browsers=["chromium","webkit"]\n');
  });

  test('lists every shard up to the total', () => {
    const output = runCli([]);
    const total = Number(/^shard_total=(\d+)$/m.exec(output)?.[1]);
    const shards = JSON.parse(/^shards=(.*)$/m.exec(output)?.[1] ?? '[]') as number[];
    expect(total).toBeGreaterThan(0);
    expect(shards).toEqual(Array.from({ length: total }, (_, index) => index + 1));
  });

  test('prints the locked Playwright version', async () => {
    const lock = await Bun.file(join(import.meta.dir, '..', 'bun.lock')).text();
    expect(runCli([])).toContain(`playwright=${playwrightFromLock(lock)}\n`);
    expect(runCli([])).toMatch(/^playwright=\d+\.\d+\.\d+\S*$/m);
  });
});

describe('ci-changes over real commits', () => {
  let repo = '';

  function git(...args: string[]): string {
    const result = Bun.spawnSync(['git', ...args], { cwd: repo, stderr: 'pipe' });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    return result.stdout.toString().trim();
  }

  function write(path: string, text: string): void {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), text);
  }

  function commit(message: string): string {
    git('add', '-A');
    git('-c', 'user.name=ci', '-c', 'user.email=ci@example.invalid', 'commit', '-q', '-m', message);
    return git('rev-parse', 'HEAD');
  }

  function selection(base: string): string {
    return runCli([base, 'HEAD'], repo);
  }

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'ci-changes-'));
    git('init', '-q');
    write('packages/dom/src/render.ts', 'export const render = 1;\n');
    write('docs/server.md', '# Server\n');
  });

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  test('docs-only commit skips both e2e jobs', () => {
    const base = commit('base');
    write('docs/server.md', '# Server and guards\n');
    commit('docs');
    expect(selection(base)).toContain('e2e=false\nexample=false\n');
  });

  test('dom source commit selects both e2e jobs', () => {
    const base = commit('base');
    write('packages/dom/src/render.ts', 'export const render = 2;\n');
    commit('dom');
    expect(selection(base)).toContain('e2e=true\nexample=true\n');
  });

  test('renaming dom source into docs selects both e2e jobs', () => {
    const base = commit('base');
    git('mv', 'packages/dom/src/render.ts', 'docs/render.ts');
    commit('move');
    expect(selection(base)).toContain('e2e=true\nexample=true\n');
  });

  test('non-ASCII and space paths are matched unquoted', () => {
    const base = commit('base');
    write('docs/vodič za strežnik.md', '# Vodič\n');
    commit('docs');
    expect(selection(base)).toContain('e2e=false\nexample=false\n');
  });
});

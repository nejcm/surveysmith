import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { selectJobs } from './ci-changes';

const script = join(import.meta.dir, 'ci-changes.ts');

function runCli(args: string[]): string {
  const result = Bun.spawnSync(['bun', script, ...args], { stderr: 'pipe' });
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
  ])('%s', (_name, files, expected) => {
    expect(selectJobs(files)).toEqual(expected);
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
});

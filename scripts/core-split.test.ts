import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertSharedCoreSplit, sharedCoreChunks } from './core-split';

test('detects shared relative chunks between core main and agent', () => {
  const index = 'import { validateQuestionValue } from "./chunk-a.js";\nexport const index = 1;\n';
  const agent = 'import { validateQuestionValue } from "./chunk-a.js";\nimport { x } from "./chunk-b.js";\n';
  expect(sharedCoreChunks(agent, index)).toEqual(['./chunk-a.js']);
  expect(() => assertSharedCoreSplit(agent, index)).not.toThrow();
});

test('fails when core entries duplicate their code instead of sharing a chunk', () => {
  const index = 'function validateQuestionValue() {}\nexport { validateQuestionValue };\n';
  const agent = 'function validateQuestionValue() {}\nexport { validateQuestionValue };\n';
  expect(sharedCoreChunks(agent, index)).toEqual([]);
  expect(() => assertSharedCoreSplit(agent, index)).toThrow(
    'surveysmith: core build must split shared chunks between core main and core/agent',
  );
});

test('fails when core and agent import disjoint chunks', () => {
  const index = 'import { x } from "./chunk-index.js";\n';
  const agent = 'import { x } from "./chunk-agent.js";\n';
  expect(() => assertSharedCoreSplit(agent, index)).toThrow();
});

test('the real core build shares chunks between index and agent', async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'surveysmith-core-split-'));
  try {
    const root = join(import.meta.dir, '..');
    const result = await Bun.build({
      entrypoints: [
        join(root, 'packages/core/src/index.ts'),
        join(root, 'packages/core/src/validate.ts'),
        join(root, 'packages/core/src/agent.ts'),
      ],
      outdir,
      format: 'esm',
      target: 'browser',
      splitting: true,
    });
    expect(result.success).toBe(true);
    const [indexCode, agentCode] = await Promise.all([
      readFile(join(outdir, 'index.js'), 'utf8'),
      readFile(join(outdir, 'agent.js'), 'utf8'),
    ]);
    expect(sharedCoreChunks(agentCode, indexCode).length).toBeGreaterThan(0);
    expect(() => assertSharedCoreSplit(agentCode, indexCode)).not.toThrow();
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
});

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
        join(root, 'packages/core/src/adapter.ts'),
      ],
      outdir,
      format: 'esm',
      target: 'browser',
      splitting: true,
    });
    expect(result.success).toBe(true);
    const [indexCode, agentCode, adapter] = await Promise.all([
      readFile(join(outdir, 'index.js'), 'utf8'),
      readFile(join(outdir, 'agent.js'), 'utf8'),
      import(join(outdir, 'adapter.js')),
    ]);
    expect(sharedCoreChunks(agentCode, indexCode).length).toBeGreaterThan(0);
    expect(() => assertSharedCoreSplit(agentCode, indexCode)).not.toThrow();
    const names = Object.keys(adapter).toSorted();
    expect(names).toEqual([
      'AGREE_LABELS',
      'DEFAULT_EXIT_TIMEOUT_MS',
      'RENDERABLE_TYPES',
      'RENDERABLE_TYPE_NAMES',
      'SUBMIT_ERROR_MESSAGE',
      'SV_ATTR',
      'SV_CLASS',
      'agreeInputId',
      'answerAt',
      'arrayContains',
      'authoredOptionIndex',
      'baseErrorKeys',
      'beginTransition',
      'buildQuestionMaps',
      'createMotionController',
      'errorGroups',
      'errorMessage',
      'errorTargetId',
      'exitBackAction',
      'focusIntent',
      'gridInputId',
      'gridRowAnswer',
      'gridRowInvalid',
      'isOtherEnabled',
      'isRecord',
      'markAttr',
      'mergeGridRowAnswer',
      'moveRankingItem',
      'optionInputId',
      'orderedOptions',
      'otherInputId',
      'otherOptionId',
      'prefilledKeyMatches',
      'primaryControlId',
      'progressText',
      'questionErrors',
      'questionMessage',
      'questionPrefilled',
      'rankingMoveId',
      'rankingOrder',
      'readHiddenFields',
      'resolveLocalizedText',
      'sanitizeHidden',
      'selectsOther',
      'sliderNoneId',
      'surveyPrefix',
      'textInputId',
    ]);

    // A split build can hide adapter implementations in chunks imported by main.
    const main = await Bun.build({
      entrypoints: [join(root, 'packages/core/src/index.ts')],
      format: 'esm',
      target: 'browser',
    });
    expect(main.success).toBe(true);
    const mainCode = await main.outputs[0]!.text();
    expect(mainCode).not.toContain('packages/core/src/adapter');
    const preExistingCoreNames = new Set(['gridRowAnswer', 'isOtherEnabled', 'selectsOther']);
    expect(names.filter((name) => !preExistingCoreNames.has(name) && mainCode.includes(name))).toEqual([]);
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
});

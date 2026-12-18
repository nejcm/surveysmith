import { expect, test } from 'bun:test';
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

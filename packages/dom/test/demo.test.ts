import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashDefinition } from '../../core/src/hash';
import type { SurveyDefinition } from '../../core/src/types.generated';

const rootDir = join(import.meta.dir, '../../..');
const demoDir = join(import.meta.dir, '../demo');

test('demo survey JSON matches the sample survey golden hash', async () => {
  const demo = JSON.parse(readFileSync(join(demoDir, 'survey.json'), 'utf8')) as SurveyDefinition;
  const golden = JSON.parse(readFileSync(join(rootDir, 'fixtures/hashes.json'), 'utf8')) as Record<string, string>;
  expect(demo.id).toBe('sample-survey');
  expect(await hashDefinition(demo)).toBe(golden['examples/sample-survey/survey.yaml']!);
});

test('demo page loads the built DOM bundle, stylesheet and core import map', () => {
  const html = readFileSync(join(demoDir, 'index.html'), 'utf8');
  expect(html).toContain('<link rel="stylesheet" href="../dist/styles.css" />');
  expect(html).toContain('"@surveysmith/core": "../../core/dist/index.js"');
  expect(html).toContain('"@surveysmith/core/agent": "../../core/dist/agent.js"');
  expect(html).toContain("import { mount } from '../dist/index.js';");
  expect(html).toContain("fetch('./survey.json')");
  expect(html).toContain('white-space: pre-wrap');
  expect(html).toContain('overflow-wrap: anywhere');
});

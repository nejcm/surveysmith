import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashDefinition } from '../../core/src/hash';
import type { SurveyDefinition } from '../../core/src/types.generated';

const rootDir = join(import.meta.dir, '../../..');
const demoDir = join(import.meta.dir, '../demo');

test.each(['examples/sample-survey/survey.json', 'packages/dom/demo/survey.json', 'packages/react/demo/survey.json'])(
  '%s matches the sample survey golden hash',
  async (copy) => {
    const definition = JSON.parse(readFileSync(join(rootDir, copy), 'utf8')) as SurveyDefinition;
    const golden = JSON.parse(readFileSync(join(rootDir, 'fixtures/hashes.json'), 'utf8')) as Record<string, string>;
    expect(definition.id).toBe('sample-survey');
    expect(
      await hashDefinition(definition),
      `${copy} is out of sync with examples/sample-survey/survey.yaml; refresh all copies with: bun run build && bun run --cwd examples/sample-survey build:survey && cp examples/sample-survey/survey.json packages/dom/demo/survey.json && cp examples/sample-survey/survey.json packages/react/demo/survey.json (then update fixtures/hashes.json, see "Editing the sample survey" in docs/authoring.md)`,
    ).toBe(golden['examples/sample-survey/survey.yaml']!);
  },
);

test('demo page loads the built DOM bundle, stylesheet and core import map', () => {
  const html = readFileSync(join(demoDir, 'index.html'), 'utf8');
  expect(html).toContain('<link rel="stylesheet" href="../dist/styles.css" />');
  expect(html).toContain("new URLSearchParams(location.search).get('theme') === 'aurora'");
  expect(html.indexOf('../dist/themes/aurora.css')).toBeGreaterThan(html.indexOf('../dist/styles.css'));
  expect(html).toContain('"@nejcm/surveysmith-core": "../../core/dist/index.js"');
  expect(html).toContain('"@nejcm/surveysmith-core/adapter": "../../core/dist/adapter.js"');
  expect(html).toContain('"@nejcm/surveysmith-core/agent": "../../core/dist/agent.js"');
  expect(html).toContain("import { mount } from '../dist/index.js';");
  expect(html).toContain("fetch('./survey.json')");
  expect(html).toContain('white-space: pre-wrap');
  expect(html).toContain('overflow-wrap: anywhere');
});

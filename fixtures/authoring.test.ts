import { expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LINT_CODES, SCHEMA_CODES } from '../packages/cli/src/codes';
import { VALIDATION_CODES, VALIDATION_WARNING_CODES } from '../packages/core/src/validate';

const rootDir = join(import.meta.dir, '..');

type DocCode = { code: string; severity: 'error' | 'warning'; fix: string };

function codeSet(codes: readonly string[]): string[] {
  return [...new Set(codes)].toSorted();
}

function documentedCodes(): Map<string, DocCode> {
  const markdown = readFileSync(join(rootDir, 'docs/authoring.md'), 'utf8');
  const startMarker = '<!-- code-reference:start -->';
  const endMarker = '<!-- code-reference:end -->';
  const start = markdown.indexOf(startMarker);
  const end = markdown.indexOf(endMarker);
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('docs/authoring.md must delimit its code table with code-reference markers');
  }
  const table = markdown.slice(start + startMarker.length, end);
  const entries = new Map<string, DocCode>();
  for (const line of table.split('\n')) {
    const match = /^\|\s*`([a-z]+\/[a-z0-9-]+)`\s*\|\s*(error|warning)\s*\|\s*(.+?)\s*\|\s*$/.exec(line);
    if (!match) continue;
    const code = match[1];
    const severity = match[2];
    const fix = match[3];
    if (code === undefined || (severity !== 'error' && severity !== 'warning') || fix === undefined) continue;
    if (entries.has(code)) throw new Error(`docs/authoring.md lists code "${code}" more than once`);
    if (fix.trim() === '' || fix.trim() === '-') throw new Error(`docs/authoring.md has no fix for "${code}"`);
    entries.set(code, { code, severity, fix: fix.trim() });
  }
  return entries;
}

test('docs/authoring.md documents every validation, structural and lint code with a fix', () => {
  const documented = documentedCodes();
  const expected = codeSet([...VALIDATION_CODES, ...SCHEMA_CODES, ...LINT_CODES]);
  expect(documented.size).toBeGreaterThan(40);
  expect([...documented.keys()].toSorted()).toEqual(expected);

  for (const code of LINT_CODES) {
    expect(documented.get(code)?.severity).toBe('warning');
  }
  for (const code of SCHEMA_CODES) {
    expect(documented.get(code)?.severity).toBe('error');
  }
  for (const code of VALIDATION_CODES) {
    const expectedSeverity = VALIDATION_WARNING_CODES.includes(code) ? 'warning' : 'error';
    expect(documented.get(code)?.severity).toBe(expectedSeverity);
  }
});

test('validation, structural and lint source literals match the documented table', () => {
  const documented = documentedCodes();
  const sources = [
    'packages/core/src/validate.ts',
    'packages/core/src/validate/codes.ts',
    'packages/core/src/validate/entities.ts',
    'packages/core/src/validate/conditions.ts',
    'packages/core/src/validate/reachability.ts',
    'packages/core/src/references.ts',
    'packages/core/src/operators.ts',
    'packages/cli/src/codes.ts',
    'packages/cli/src/validate/lint-file.ts',
    'packages/cli/src/validate/ajv-errors.ts',
    'packages/cli/src/validate/schema.ts',
    'packages/cli/src/validate/structure.ts',
    'packages/cli/src/validate/loader.ts',
    'packages/cli/src/source-file.ts',
    'packages/cli/src/validate/validate-file.ts',
  ];
  const found = new Set<string>();
  for (const relative of sources) {
    const source = readFileSync(join(rootDir, relative), 'utf8');
    for (const match of source.matchAll(/['"`]((?:id|logic|type|range|schema|lint)\/[a-z0-9-]+)['"`]/g)) {
      const code = match[1];
      if (code !== undefined) found.add(code);
    }
  }
  expect([...found].filter((code) => !documented.has(code))).toEqual([]);
});

test('docs/authoring.md and llms.txt link to the schema, guide and example', () => {
  const llms = readFileSync(join(rootDir, 'llms.txt'), 'utf8');
  expect(llms).toContain('docs/authoring.md');
  expect(llms).toContain('schema/v1.json');
  expect(llms).toContain('examples/sample-survey/survey.yaml');
  expect(llms.length).toBeLessThan(4000);
  const authoring = readFileSync(join(rootDir, 'docs/authoring.md'), 'utf8');
  expect(authoring).toContain('surveysmith validate survey.yaml --json');
  expect(authoring).toContain('surveysmith lint survey.yaml');
  expect(authoring).toContain('surveysmith prompt survey.yaml --url');
  for (const relative of ['schema/v1.json', 'examples/sample-survey/survey.yaml', 'llms.txt', 'docs/spec.md']) {
    expect(existsSync(join(rootDir, relative))).toBe(true);
  }
});

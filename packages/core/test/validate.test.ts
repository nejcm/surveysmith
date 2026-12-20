import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SurveyDefinition } from '../src/types.generated';
import type { Issue } from '../src/types';
import { MAX_CONDITION_DEPTH, validateDefinition } from '../src/validate';

const rootDir = join(import.meta.dir, '../../..');
const fixtureExtensions = ['.yaml', '.yml', '.json'];

function fixtureNames(directory: string): string[] {
  return readdirSync(join(rootDir, 'fixtures', directory))
    .filter((name) => fixtureExtensions.some((extension) => name.endsWith(extension)))
    .filter((name) => !name.endsWith('.expect.json'))
    .toSorted();
}

function loadDefinition(relativePath: string): SurveyDefinition {
  const path = join(rootDir, relativePath);
  const contents = readFileSync(path, 'utf8');
  return (path.endsWith('.json') ? JSON.parse(contents) : Bun.YAML.parse(contents)) as SurveyDefinition;
}

function validationCatalogueCodes(): string[] {
  const spec = readFileSync(join(rootDir, 'docs/spec.md'), 'utf8');
  const codes = new Set<string>();
  for (const match of spec.matchAll(/^\|\s*`([a-z]+\/[a-z0-9-]+)`\s*\|\s*(error|warning)\s*\|/gm)) {
    const code = match[1];
    if (!code) continue;
    const area = code.slice(0, code.indexOf('/'));
    if (area === 'id' || area === 'logic' || area === 'type' || area === 'range') codes.add(code);
  }
  return [...codes].toSorted();
}

function summarize(issues: Issue[]): { code: string; path: string; severity: string }[] {
  return issues.map((issue) => ({ code: issue.code, path: issue.path, severity: issue.severity }));
}

function nestCondition(depth: number): Record<string, unknown> {
  let node: Record<string, unknown> = { q: 'q1', answered: true };
  for (let i = 1; i < depth; i += 1) node = { not: node };
  return node;
}

function makeDepthDef(depth: number): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'depth_test',
    title: 'Depth test',
    sections: [
      {
        id: 's1',
        questions: [
          { id: 'q1', type: 'boolean', title: 'Q1', required: true },
          { id: 'q2', type: 'text', title: 'Q2', visibleIf: nestCondition(depth) },
        ],
      },
    ],
  } as unknown as SurveyDefinition;
}

describe('validateDefinition', () => {
  test('valid fixtures and schema-only fixtures produce no errors', () => {
    const paths = [
      ...fixtureNames('valid').map((name) => `fixtures/valid/${name}`),
      ...fixtureNames('schema-only').map((name) => `fixtures/schema-only/${name}`),
    ];
    expect(paths.length).toBeGreaterThan(0);
    for (const relativePath of paths) {
      const issues = validateDefinition(loadDefinition(relativePath));
      const errors = issues.filter((issue) => issue.severity === 'error');
      if (errors.length > 0) {
        throw new Error(`${relativePath} produced errors: ${JSON.stringify(errors)}`);
      }
    }
  });

  test('the sample survey produces no errors and no warnings', () => {
    expect(validateDefinition(loadDefinition('examples/sample-survey/survey.yaml'))).toEqual([]);
  });

  test('every invalid logic fixture produces exactly its sidecar issue', () => {
    const names = fixtureNames('invalid/logic');
    expect(names.length).toBeGreaterThan(0);
    const producedCodes = new Set<string>();
    for (const name of names) {
      const stem = name.slice(0, name.lastIndexOf('.'));
      const expectation = JSON.parse(
        readFileSync(join(rootDir, 'fixtures/invalid/logic', `${stem}.expect.json`), 'utf8'),
      ) as { code: string; path: string; severity?: string };
      const issues = validateDefinition(loadDefinition(`fixtures/invalid/logic/${name}`));
      const expectedSeverity = expectation.severity === 'warning' ? 'warning' : 'error';
      expect(summarize(issues)).toEqual([
        { code: expectation.code, path: expectation.path, severity: expectedSeverity },
      ]);
      producedCodes.add(expectation.code);
    }
    expect([...producedCodes].toSorted()).toEqual(validationCatalogueCodes());
  });

  test('exports MAX_CONDITION_DEPTH = 32 and enforces it at depth 32 vs 33', () => {
    expect(MAX_CONDITION_DEPTH).toBe(32);
    expect(validateDefinition(makeDepthDef(MAX_CONDITION_DEPTH))).toEqual([]);
    const tooDeep = validateDefinition(makeDepthDef(MAX_CONDITION_DEPTH + 1));
    expect(tooDeep).toHaveLength(1);
    expect(tooDeep[0]?.code).toBe('logic/too-deep');
    expect(tooDeep[0]?.message).toContain(String(MAX_CONDITION_DEPTH));
    expect(tooDeep[0]?.hint).toContain(String(MAX_CONDITION_DEPTH));
  });
});

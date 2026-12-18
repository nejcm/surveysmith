import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(import.meta.dir, '..');
const logicDir = join(rootDir, 'fixtures/invalid/logic');
const fixtureExtensions = ['.yaml', '.yml', '.json'];

type CatalogueEntry = {
  code: string;
  severity: 'error' | 'warning';
};

type LogicExpectation = {
  code: string;
  path: string;
  severity?: string;
};

const validateAreas = new Set(['id', 'logic', 'type', 'range']);

function catalogueEntries(): Map<string, CatalogueEntry> {
  const spec = readFileSync(join(rootDir, 'docs/spec.md'), 'utf8');
  const entries = new Map<string, CatalogueEntry>();
  for (const match of spec.matchAll(/^\|\s*`([a-z]+\/[a-z0-9-]+)`\s*\|\s*(error|warning)\s*\|/gm)) {
    const code = match[1];
    const severity = match[2];
    if (code === undefined || (severity !== 'error' && severity !== 'warning')) continue;
    entries.set(code, { code, severity });
  }
  return entries;
}

function logicFixtureNames(): string[] {
  return readdirSync(logicDir)
    .filter((name) => fixtureExtensions.some((extension) => name.endsWith(extension)))
    .filter((name) => !name.endsWith('.expect.json'))
    .toSorted();
}

function isJsonPointer(value: string): boolean {
  return value.startsWith('/') && /^(?:\/(?:[^~/]|~[01])*)+$/.test(value);
}

test('the spec catalogue table lists validation codes', () => {
  const entries = catalogueEntries();
  const validationCodes = [...entries.values()].filter((entry) =>
    validateAreas.has(entry.code.slice(0, entry.code.indexOf('/'))),
  );
  expect(entries.size).toBeGreaterThan(0);
  expect(validationCodes.length).toBeGreaterThan(0);
});

test('every logic fixture has a sidecar with a catalogue code', () => {
  const names = logicFixtureNames();
  expect(names.length).toBeGreaterThan(0);
  const catalogue = catalogueEntries();
  const stems = new Set(names.map((name) => name.slice(0, name.lastIndexOf('.'))));
  const orphans = readdirSync(logicDir)
    .filter((name) => name.endsWith('.expect.json'))
    .map((name) => name.slice(0, -'.expect.json'.length))
    .filter((stem) => !stems.has(stem));
  expect(orphans).toEqual([]);

  const coveredCodes = new Map<string, string[]>();
  for (const name of names) {
    const stem = name.slice(0, name.lastIndexOf('.'));
    const sidecarPath = join(logicDir, `${stem}.expect.json`);
    let expectation: LogicExpectation;
    try {
      expectation = JSON.parse(readFileSync(sidecarPath, 'utf8')) as LogicExpectation;
    } catch {
      throw new Error(`fixtures/invalid/logic/${name} is missing its sidecar ${stem}.expect.json`);
    }
    for (const key of Object.keys(expectation)) {
      if (!['code', 'path', 'severity'].includes(key)) {
        throw new Error(`fixtures/invalid/logic/${stem}.expect.json has unknown key "${key}"`);
      }
    }
    if (typeof expectation.code !== 'string' || typeof expectation.path !== 'string') {
      throw new Error(`fixtures/invalid/logic/${stem}.expect.json must declare string code and path`);
    }
    if (!isJsonPointer(expectation.path)) {
      throw new Error(`fixtures/invalid/logic/${stem}.expect.json path must be a JSON Pointer`);
    }
    const entry = catalogue.get(expectation.code);
    if (!entry) {
      throw new Error(`fixtures/invalid/logic/${stem}.expect.json code "${expectation.code}" is not in docs/spec.md`);
    }
    const area = expectation.code.slice(0, expectation.code.indexOf('/'));
    if (!validateAreas.has(area)) {
      throw new Error(
        `fixtures/invalid/logic/${stem}.expect.json code "${expectation.code}" is not a validateDefinition code`,
      );
    }
    if (entry.severity === 'warning' && expectation.severity !== 'warning') {
      throw new Error(`fixtures/invalid/logic/${stem}.expect.json warning must declare "severity": "warning"`);
    }
    if (entry.severity === 'error' && expectation.severity !== undefined) {
      throw new Error(`fixtures/invalid/logic/${stem}.expect.json error must not declare severity`);
    }
    coveredCodes.set(expectation.code, [...(coveredCodes.get(expectation.code) ?? []), stem]);
  }

  const expectedCodes = [...catalogue.values()]
    .filter((entry) => validateAreas.has(entry.code.slice(0, entry.code.indexOf('/'))))
    .map((entry) => entry.code)
    .toSorted();
  expect([...coveredCodes.keys()].toSorted()).toEqual(expectedCodes);
  for (const [code, fixtureStems] of coveredCodes) {
    if (fixtureStems.length === 0) throw new Error(`code "${code}" has no logic fixture`);
  }
});

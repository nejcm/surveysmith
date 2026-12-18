import Ajv, { type ErrorObject } from 'ajv';
import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const rootDir = join(import.meta.dir, '..');
const ajv = new Ajv({ allErrors: true });
const validate = ajv.compile(JSON.parse(readFileSync(join(rootDir, 'schema/v1.json'), 'utf8')));
const fixtureExtensions = ['.yaml', '.yml', '.json'];

type ExpectedFailure = {
  path: string;
  keyword: string;
  params?: Record<string, unknown>;
};

function fixtureNames(directory: string): string[] {
  const names = readdirSync(join(rootDir, 'fixtures', directory))
    .filter((name) => fixtureExtensions.some((extension) => name.endsWith(extension)))
    .filter((name) => !name.endsWith('.expect.json'))
    .toSorted();
  if (names.length === 0) {
    throw new Error(`fixtures/${directory} has no fixtures`);
  }
  return names;
}

function loadFixture(path: string): unknown {
  const contents = readFileSync(path, 'utf8');
  return path.endsWith('.json') ? JSON.parse(contents) : Bun.YAML.parse(contents);
}

function describeErrors(errors: ErrorObject[] | null | undefined): string {
  return (errors ?? [])
    .map((error) =>
      `${error.instancePath || '(root)'} [${error.keyword}] ${JSON.stringify(error.params)} ${error.message ?? ''}`.trim(),
    )
    .join('\n');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function paramsMatch(actual: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  return Object.entries(expected).every(([key, expectedValue]) => {
    if (!Object.hasOwn(actual, key)) return false;
    const actualValue = actual[key];
    if (isRecord(expectedValue)) {
      return isRecord(actualValue) && paramsMatch(actualValue, expectedValue);
    }
    if (Array.isArray(expectedValue)) {
      return Array.isArray(actualValue) && JSON.stringify(actualValue) === JSON.stringify(expectedValue);
    }
    return actualValue === expectedValue;
  });
}

test('fixture directories are populated', () => {
  expect(fixtureNames('valid').length).toBeGreaterThan(0);
  expect(fixtureNames('schema-only').length).toBeGreaterThan(0);
  expect(fixtureNames('invalid/schema').length).toBeGreaterThan(0);
  expect(fixtureNames('invalid/logic').length).toBeGreaterThan(0);
});

test('every invalid fixture sidecar has a fixture', () => {
  const directory = join(rootDir, 'fixtures/invalid/schema');
  const stems = new Set(fixtureNames('invalid/schema').map((name) => name.slice(0, name.lastIndexOf('.'))));
  const orphans = readdirSync(directory)
    .filter((name) => name.endsWith('.expect.json'))
    .map((name) => name.slice(0, -'.expect.json'.length))
    .filter((stem) => !stems.has(stem));
  expect(orphans).toEqual([]);
});

for (const directory of ['valid', 'schema-only', 'invalid/logic']) {
  test(`fixtures/${directory} pass the schema`, () => {
    for (const name of fixtureNames(directory)) {
      const fixture = loadFixture(join(rootDir, 'fixtures', directory, name));
      if (!validate(fixture)) {
        throw new Error(`fixtures/${directory}/${name} failed:\n${describeErrors(validate.errors)}`);
      }
    }
  });
}

test('the sample survey passes the schema', () => {
  const fixture = loadFixture(join(rootDir, 'examples/sample-survey/survey.yaml'));
  if (!validate(fixture)) {
    throw new Error(`examples/sample-survey/survey.yaml failed:\n${describeErrors(validate.errors)}`);
  }
});

for (const name of fixtureNames('invalid/schema')) {
  test(`fixtures/invalid/schema/${name} fails at the expected error`, () => {
    const stem = name.slice(0, name.lastIndexOf('.'));
    const sidecarPath = join(rootDir, 'fixtures/invalid/schema', `${stem}.expect.json`);
    let expected: ExpectedFailure;
    try {
      expected = JSON.parse(readFileSync(sidecarPath, 'utf8')) as ExpectedFailure;
    } catch {
      throw new Error(`fixtures/invalid/schema/${name} is missing its sidecar ${stem}.expect.json`);
    }
    if (typeof expected.path !== 'string' || typeof expected.keyword !== 'string') {
      throw new Error(`fixtures/invalid/schema/${stem}.expect.json must declare string path and keyword`);
    }
    for (const key of Object.keys(expected)) {
      if (!['path', 'keyword', 'params'].includes(key)) {
        throw new Error(`fixtures/invalid/schema/${stem}.expect.json has unknown key "${key}"`);
      }
    }
    if (expected.params !== undefined) {
      if (!isRecord(expected.params)) {
        throw new Error(`fixtures/invalid/schema/${stem}.expect.json params must be an object`);
      }
      if (Object.keys(expected.params).length === 0) {
        throw new Error(`fixtures/invalid/schema/${stem}.expect.json params must not be empty`);
      }
    }
    if (expected.keyword === 'required' && typeof expected.params?.missingProperty !== 'string') {
      throw new Error(`fixtures/invalid/schema/${stem}.expect.json must declare params.missingProperty for required`);
    }
    if (expected.keyword === 'additionalProperties' && typeof expected.params?.additionalProperty !== 'string') {
      throw new Error(
        `fixtures/invalid/schema/${stem}.expect.json must declare params.additionalProperty for additionalProperties`,
      );
    }

    const fixture = loadFixture(join(rootDir, 'fixtures/invalid/schema', name));
    if (validate(fixture)) {
      throw new Error(`fixtures/invalid/schema/${name} unexpectedly passed the schema`);
    }
    const matched = (validate.errors ?? []).some(
      (error) =>
        error.instancePath === expected.path &&
        error.keyword === expected.keyword &&
        (expected.params === undefined || paramsMatch(error.params, expected.params)),
    );
    if (!matched) {
      throw new Error(
        `fixtures/invalid/schema/${name} did not fail at ${expected.path || '(root)'} [${expected.keyword}]:\n${describeErrors(validate.errors)}`,
      );
    }
  });
}

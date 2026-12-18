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

test('fixture directories are populated', () => {
  expect(fixtureNames('valid').length).toBeGreaterThan(0);
  expect(fixtureNames('schema-only').length).toBeGreaterThan(0);
  expect(fixtureNames('invalid/schema').length).toBeGreaterThan(0);
});

for (const directory of ['valid', 'schema-only']) {
  test(`fixtures/${directory} pass the schema`, () => {
    for (const name of fixtureNames(directory)) {
      const fixture = loadFixture(join(rootDir, 'fixtures', directory, name));
      if (!validate(fixture)) {
        throw new Error(`fixtures/${directory}/${name} failed:\n${describeErrors(validate.errors)}`);
      }
    }
  });
}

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

    const fixture = loadFixture(join(rootDir, 'fixtures/invalid/schema', name));
    if (validate(fixture)) {
      throw new Error(`fixtures/invalid/schema/${name} unexpectedly passed the schema`);
    }
    const matched = (validate.errors ?? []).some(
      (error) => error.instancePath === expected.path && error.keyword === expected.keyword,
    );
    if (!matched) {
      throw new Error(
        `fixtures/invalid/schema/${name} did not fail at ${expected.path || '(root)'} [${expected.keyword}]:\n${describeErrors(validate.errors)}`,
      );
    }
  });
}

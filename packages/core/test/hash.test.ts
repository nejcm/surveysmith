import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SurveyDefinition } from '../src/types.generated';
import { canonicalJson, hashDefinition } from '../src/hash';

const rootDir = join(import.meta.dir, '../../..');

function loadFile(path: string): unknown {
  const contents = readFileSync(path, 'utf8');
  return path.endsWith('.json') ? JSON.parse(contents) : Bun.YAML.parse(contents);
}

function reverseKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>).toReversed();
    return Object.fromEntries(entries.map(([key, entry]) => [key, reverseKeys(entry)]));
  }
  return value;
}

describe('hashDefinition', () => {
  test('hashing the worked example matches the spec', async () => {
    const example: SurveyDefinition = {
      $schema: 'https://nejcm.github.io/surveysmith/schema/v1.json',
      schemaVersion: 1,
      id: 'hash-example',
      title: 'Hash example',
      sections: [{ id: 'main', questions: [{ id: 'q1', type: 'text', title: 'First' }] }],
    };
    const pending = hashDefinition(example);
    expect(pending).toBeInstanceOf(Promise);
    expect(canonicalJson(example, true)).toBe(
      '{"id":"hash-example","schemaVersion":1,"sections":[{"id":"main","questions":[{"id":"q1","title":"First","type":"text"}]}],"title":"Hash example"}',
    );
    expect(await pending).toBe('sha256:cc10f5f8c370408f22d00c72627cd55fc341aecd5cec0f292e7328159a0e89c8');
  });

  test('key order, root $schema and undefined values do not change the hash', async () => {
    const fixture = loadFile(join(rootDir, 'fixtures/valid/basic.json')) as SurveyDefinition;
    const reversed = reverseKeys(fixture) as SurveyDefinition;
    const withSchema = { $schema: 'https://example.invalid/schema.json', ...fixture };
    const withUndefined = { ...fixture, description: undefined } as unknown as SurveyDefinition;
    const expected = await hashDefinition(fixture);
    expect(await hashDefinition(reversed)).toBe(expected);
    expect(await hashDefinition(withSchema)).toBe(expected);
    expect(await hashDefinition(withUndefined)).toBe(expected);
  });

  test('canonical JSON sorts keys, keeps array order and omits undefined object properties', () => {
    expect(canonicalJson({ b: 1, a: undefined, c: 2 })).toBe('{"b":1,"c":2}');
    expect(canonicalJson([1, undefined, 3])).toBe('[1,null,3]');
    expect(canonicalJson({ Z: 1, a: 2, A: 3 })).toBe('{"A":3,"Z":1,"a":2}');
    expect(canonicalJson({ $schema: 'x', schemaVersion: 1 }, true)).toBe('{"schemaVersion":1}');
    expect(canonicalJson({ nested: { $schema: 'x' } }, true)).toBe('{"nested":{"$schema":"x"}}');
    expect(canonicalJson({ a: 1, b: () => 1, c: Symbol('x') })).toBe('{"a":1}');
    const sparse: unknown[] = [];
    sparse[0] = 1;
    sparse[2] = 3;
    expect(canonicalJson(sparse)).toBe('[1,null,3]');
  });

  test('cyclic values throw instead of overflowing the stack', async () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => canonicalJson(cyclic)).toThrow(TypeError);
    expect(() => canonicalJson(cyclic)).toThrow('circular');
    await expect(hashDefinition(cyclic as unknown as SurveyDefinition)).rejects.toThrow(TypeError);
    await expect(hashDefinition(cyclic as unknown as SurveyDefinition)).rejects.toThrow('circular');
  });

  test('golden hashes for every fixture and the sample survey stay stable', async () => {
    const golden = JSON.parse(readFileSync(join(rootDir, 'fixtures/hashes.json'), 'utf8')) as Record<string, string>;
    const fixturePaths: string[] = [];
    for (const directory of ['valid', 'schema-only', 'invalid/logic', 'invalid/schema']) {
      const fullDirectory = join(rootDir, 'fixtures', directory);
      for (const name of readdirSync(fullDirectory)
        .filter((entry) => /\.(yaml|yml|json)$/.test(entry) && !entry.endsWith('.expect.json'))
        .toSorted()) {
        fixturePaths.push(`fixtures/${directory}/${name}`);
      }
    }
    fixturePaths.push('examples/sample-survey/survey.yaml');
    fixturePaths.sort();
    expect(Object.keys(golden).toSorted()).toEqual(fixturePaths);

    for (const relativePath of fixturePaths) {
      const definition = loadFile(join(rootDir, relativePath)) as SurveyDefinition;
      expect(
        await hashDefinition(definition),
        `${relativePath} hash changed; after an intended edit copy the sha256 printed by \`bun packages/cli/dist/cli.js validate ${relativePath} --out "$(mktemp)"\` into fixtures/hashes.json`,
      ).toBe(golden[relativePath]!);
    }
  });
});

import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { canonicalValue, definitionKey, normalizePrefillFragment } from '../src/definition-key';

function def(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'one',
    title: 'One',
    sections: [
      {
        id: 'main',
        questions: [{ id: 'q1', type: 'single', title: 'Q1', options: [{ value: 'a', label: 'A' }] }],
      },
    ],
  };
}

describe('definition identity', () => {
  test('is stable for structurally identical definitions regardless of key order and $schema', () => {
    const base = def();
    const clone = JSON.parse(
      JSON.stringify({ ...base, $schema: 'https://example.test/schema.json' }),
    ) as SurveyDefinition;
    const reordered = {
      sections: (clone as unknown as { sections: unknown[] }).sections,
      title: clone.title,
      id: clone.id,
      schemaVersion: 1,
    } as SurveyDefinition;
    expect(definitionKey(clone)).toBe(definitionKey(base));
    expect(definitionKey(reordered)).toBe(definitionKey(base));
  });

  test('changes when any definition content changes', () => {
    const changed = def();
    changed.sections[0]!.questions[0]!.title = 'Changed';
    expect(definitionKey(changed)).not.toBe(definitionKey(def()));
    const changedId = def();
    changedId.id = 'two';
    expect(definitionKey(changedId)).not.toBe(definitionKey(def()));
  });

  test('normalizes non-prefill fragments to empty and keeps prefill fragments', () => {
    expect(normalizePrefillFragment('')).toBe('');
    expect(normalizePrefillFragment('#section-2')).toBe('');
    expect(normalizePrefillFragment('anchor')).toBe('');
    expect(normalizePrefillFragment('#prefill=%7B%7D')).toBe('#prefill=%7B%7D');
    expect(normalizePrefillFragment('prefill=%7B%7D')).toBe('#prefill=%7B%7D');
  });

  test('canonicalValue matches JSON-style serialization for non-JSON values', () => {
    expect(canonicalValue({ b: 1, a: 2 })).toBe('{"a":2,"b":1}');
    expect(canonicalValue({ f: () => {}, s: Symbol('x'), u: undefined, n: 1 })).toBe('{"n":1}');
    expect(canonicalValue([() => {}, undefined, Symbol('x'), 1])).toBe('[null,null,null,1]');
    expect(canonicalValue(Array.from({ length: 2 }))).toBe('[null,null]');
    expect(canonicalValue(10n)).toBe('null');
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => canonicalValue(circular)).toThrow(TypeError);
    expect(() => canonicalValue(circular)).toThrow('circular');
  });
});

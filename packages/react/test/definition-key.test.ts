import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '@surveysmith/core';
import { definitionKey, normalizePrefillFragment } from '../src/definition-key';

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
});

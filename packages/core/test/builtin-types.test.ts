import { describe, expect, test } from 'bun:test';
import { BUILTIN, builtinType } from '../src/builtin-types';
import { builtinTypes, defineQuestionType } from '../src/question-types';
import { createSurvey } from '../src/state';
import { BUILTIN_TYPE_NAMES } from '../src/types';
import { RENDERABLE_TYPE_NAMES } from '../src/adapter';
import type { SurveyDefinition } from '../src/types.generated';

describe('built-in type table', () => {
  test('builtinType resolves only own table keys', () => {
    for (const name of ['constructor', '__proto__', 'hasOwnProperty', 'toString', 'valueOf', '', 'Single']) {
      expect(builtinType(name)).toBeUndefined();
    }
    expect(builtinType(['single'] as unknown as string)).toBeUndefined();
    for (const name of BUILTIN_TYPE_NAMES) expect(builtinType(name)).toBe(BUILTIN[name]);
  });

  test('the name tuple, the table, the facade and the adapter list agree', () => {
    expect(Object.isFrozen(BUILTIN_TYPE_NAMES)).toBe(true);
    expect(Object.keys(BUILTIN)).toEqual([...BUILTIN_TYPE_NAMES]);
    expect(builtinTypes.map((type) => type.type)).toEqual([...BUILTIN_TYPE_NAMES]);
    expect(RENDERABLE_TYPE_NAMES).toBe(BUILTIN_TYPE_NAMES);
  });

  test('getOptionOrder ignores custom types and non-array options', () => {
    const custom = defineQuestionType({ type: 'tag', validate: () => null });
    const def = {
      schemaVersion: 1,
      id: 'option-order-guards',
      title: 'Option order guards',
      sections: [
        {
          id: 'main',
          questions: [
            { id: 'custom_q', type: 'tag', title: 'Custom', options: [{ value: 'a', label: 'A' }] },
            { id: 'text_undef', type: 'text', title: 'Text undef', options: undefined },
            { id: 'text_str', type: 'text', title: 'Text str', options: 'bad' },
            { id: 'single_q', type: 'single', title: 'Single', options: [{ value: 'a', label: 'A' }] },
          ],
        },
      ],
    } as unknown as SurveyDefinition;
    const survey = createSurvey(def, { types: [custom] });
    expect(survey.getOptionOrder('custom_q')).toEqual([]);
    expect(survey.getOptionOrder('text_undef')).toEqual([]);
    expect(survey.getOptionOrder('text_str')).toEqual([]);
    expect(survey.getOptionOrder('single_q')).toEqual(['a']);
  });
});

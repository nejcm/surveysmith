import { describe, expect, test } from 'bun:test';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { QuestionType } from '../src/types';
import { builtinTypes, buildTypeRegistry, defineQuestionType } from '../src/question-types';
import { isQuestionAnswered, validateRequiredAnswer, type AnswerLookupContext } from '../src/answers';
import type { Answers, HiddenValues } from '../src/types';

describe('question type registry', () => {
  test('builtinTypes contains the fifteen implemented types', () => {
    expect(builtinTypes.map((type) => type.type).toSorted()).toEqual([
      'agree',
      'boolean',
      'date',
      'dropdown',
      'grid',
      'info',
      'longtext',
      'multi',
      'nps',
      'number',
      'ranking',
      'rating',
      'single',
      'slider',
      'text',
    ]);
    const single = builtinTypes.find((type) => type.type === 'single')!;
    const question: Question = {
      id: 'q',
      type: 'single',
      title: 'Q',
      options: [{ value: 'a', label: 'A' }],
    };
    const context: { def: SurveyDefinition; answers: Answers; hidden: HiddenValues } = {
      def: { schemaVersion: 1, id: 'd', title: 'D', sections: [{ id: 's', questions: [question] }] },
      answers: { q: 'a' },
      hidden: {},
    };
    expect(single.validate('a', question, context)).toBeNull();
    expect(single.validate('b', question, context)).toEqual(['submission/option-not-in-list']);
    expect(Object.isFrozen(builtinTypes)).toBe(true);
    expect(builtinTypes.every((type) => Object.isFrozen(type))).toBe(true);
    const agree = builtinTypes.find((type) => type.type === 'agree')!;
    expect(agree.isEmpty?.(undefined)).toBe(true);
    expect(agree.isEmpty?.(null)).toBe(false);
    expect(agree.isEmpty?.('')).toBe(false);
  });

  test('defineQuestionType returns the object and throws TypeError for invalid shape', () => {
    const custom = defineQuestionType({
      type: 'custom',
      validate: () => null,
      csvColumns: () => [{ header: 'c', value: () => null }],
    });
    expect(custom.type).toBe('custom');
    expect(buildTypeRegistry([custom]).get('custom')).toBe(custom);

    expect(() => defineQuestionType({ type: '', validate: () => null })).toThrow(TypeError);
    expect(() => defineQuestionType({ type: '   ', validate: () => null })).toThrow(TypeError);
    expect(() => defineQuestionType({ type: 42, validate: () => null } as unknown as QuestionType)).toThrow(TypeError);
    expect(() => defineQuestionType({ type: 'custom' } as unknown as QuestionType)).toThrow(TypeError);
    expect(() => defineQuestionType({ type: 'custom', validate: 'nope' } as unknown as QuestionType)).toThrow(
      TypeError,
    );
    expect(() => defineQuestionType(null as unknown as QuestionType)).toThrow(TypeError);
  });

  test('duplicate checks belong to the registry builder, not defineQuestionType', () => {
    const custom = defineQuestionType({ type: 'custom', validate: () => null });
    const duplicateCustom = defineQuestionType({ type: 'custom', validate: () => null });
    const shadowBuiltin = defineQuestionType({ type: 'single', validate: () => null });
    expect(custom.type).toBe('custom');
    expect(shadowBuiltin.type).toBe('single');

    expect(() => buildTypeRegistry([custom, duplicateCustom])).toThrow(TypeError);
    expect(() => buildTypeRegistry([shadowBuiltin])).toThrow(TypeError);
    expect(() => buildTypeRegistry([{ type: 'nps', validate: () => null }])).toThrow(TypeError);
    expect(buildTypeRegistry([{ type: 'other_custom', validate: () => null }]).get('other_custom')).toBeDefined();
    expect(() => buildTypeRegistry([{ type: 'x' } as unknown as QuestionType])).toThrow(TypeError);
  });

  test('custom types use validate and isEmpty for answered and required rules', () => {
    const custom = defineQuestionType({
      type: 'custom',
      validate: (value) => (value === 'ok' ? [] : ['bad value']),
      isEmpty: (value) => value === undefined || value === '',
    });
    const question = { id: 'c', type: 'custom', title: 'C', required: true } as unknown as Question;
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'custom',
      title: 'Custom',
      sections: [{ id: 's', questions: [question] }],
    };
    const context = { def, types: [custom] };
    expect(isQuestionAnswered(question, { c: 'ok' }, context)).toBe(true);
    expect(isQuestionAnswered(question, { c: 'bad' }, context)).toBe(false);
    expect(isQuestionAnswered(question, { c: '' }, context)).toBe(false);
    expect(validateRequiredAnswer(question, { c: 'ok' }, { context })).toEqual([]);
    expect(validateRequiredAnswer(question, { c: 'bad' }, { context })[0]?.code).toBe('submission/missing-required');
    expect(validateRequiredAnswer(question, {}, { context })[0]?.code).toBe('submission/missing-required');
    expect(validateRequiredAnswer(question, {}, {})[0]?.code).toBe('submission/missing-required');
    const missingDef = { types: [custom] } as unknown as AnswerLookupContext;
    expect(() => isQuestionAnswered(question, { c: 'ok' }, missingDef)).toThrow(TypeError);

    const noIsEmpty = defineQuestionType({
      type: 'custom2',
      validate: () => null,
    });
    const question2 = { id: 'c', type: 'custom2', title: 'C' } as unknown as Question;
    expect(isQuestionAnswered(question2, { c: null }, { def, types: [noIsEmpty] })).toBe(false);
    expect(isQuestionAnswered(question2, { c: [] }, { def, types: [noIsEmpty] })).toBe(false);
    expect(isQuestionAnswered(question2, { c: false }, { def, types: [noIsEmpty] })).toBe(true);
  });
});

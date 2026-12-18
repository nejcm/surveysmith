import type { Question, SurveyDefinition } from './types.generated';
import type { Answers, HiddenValues, QuestionType } from './types';
import { BUILTIN_TYPE_NAMES } from './types';
import { isEmptyValue, validateQuestionValue } from './answers';

function builtinMessages(
  value: unknown,
  question: Question,
  context: { def: SurveyDefinition; answers: Answers; hidden: HiddenValues },
): string[] | null {
  const answers: Answers = { ...context.answers, [question.id]: value };
  const issues = validateQuestionValue(question, answers);
  return issues.length === 0 ? null : issues.map((issue) => issue.code);
}

const builtinTypeEntries: QuestionType[] = [
  {
    type: 'single',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('single', value),
  },
  {
    type: 'multi',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('multi', value),
  },
  {
    type: 'grid',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('grid', value),
  },
  {
    type: 'agree',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('agree', value),
  },
  {
    type: 'text',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('text', value),
  },
  {
    type: 'longtext',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('longtext', value),
  },
  {
    type: 'info',
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue('info', value),
  },
];

export const builtinTypes: readonly QuestionType[] = Object.freeze(
  builtinTypeEntries.map((type) => Object.freeze(type)),
);

function assertQuestionTypeShape(definition: QuestionType): void {
  if (typeof definition !== 'object' || definition === null) {
    throw new TypeError('Question type must be an object');
  }
  if (typeof definition.type !== 'string' || definition.type.trim() === '') {
    throw new TypeError('Question type must have a non-empty string "type"');
  }
  if (typeof definition.validate !== 'function') {
    throw new TypeError(`Question type "${definition.type}" must provide a validate function`);
  }
}

export function defineQuestionType(definition: QuestionType): QuestionType {
  assertQuestionTypeShape(definition);
  return definition;
}

export function buildTypeRegistry(types: readonly QuestionType[] = []): Map<string, QuestionType> {
  const registry = new Map<string, QuestionType>();
  for (const type of builtinTypes) registry.set(type.type, type);
  for (const type of types) {
    assertQuestionTypeShape(type);
    if (BUILTIN_TYPE_NAMES.has(type.type) || registry.has(type.type)) {
      throw new TypeError(`Question type "${type.type}" is already registered`);
    }
    registry.set(type.type, type);
  }
  return registry;
}

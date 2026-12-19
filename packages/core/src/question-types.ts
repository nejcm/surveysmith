import type { Question, SurveyDefinition } from './types.generated.js';
import type { Answers, HiddenValues, QuestionType } from './types.js';
import { BUILTIN_TYPE_NAMES } from './types.js';
import { isEmptyValue } from './answer-state.js';
import { validateQuestionValue } from './answers.js';

function builtinMessages(
  value: unknown,
  question: Question,
  context: { def: SurveyDefinition; answers: Answers; hidden: HiddenValues },
): string[] | null {
  const answers: Answers = { ...context.answers, [question.id]: value };
  const issues = validateQuestionValue(question, answers);
  return issues.length === 0 ? null : issues.map((issue) => issue.code);
}

function builtinEntry(type: Question['type']): QuestionType {
  return {
    type,
    validate: (value, question, context) => builtinMessages(value, question, context),
    isEmpty: (value) => isEmptyValue(type, value),
  };
}

const builtinTypeEntries: QuestionType[] = (
  [
    'single',
    'multi',
    'grid',
    'agree',
    'text',
    'longtext',
    'info',
    'dropdown',
    'number',
    'boolean',
    'date',
    'slider',
    'nps',
    'rating',
    'ranking',
  ] as const
).map(builtinEntry);

export const builtinTypes: readonly QuestionType[] = Object.freeze(
  builtinTypeEntries.map((type) => Object.freeze(type)),
);

function assertQuestionTypeShape(definition: QuestionType): void {
  if (typeof definition !== 'object' || definition === null) {
    throw new TypeError('Bad question type');
  }
  if (typeof definition.type !== 'string' || definition.type.trim() === '') {
    throw new TypeError('Bad question type');
  }
  if (typeof definition.validate !== 'function') {
    throw new TypeError('Bad question type');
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
      throw new TypeError(`Duplicate type "${type.type}"`);
    }
    registry.set(type.type, type);
  }
  return registry;
}

import type { Question, SurveyDefinition } from './types.generated.js';
import type { Answers, HiddenValues, QuestionType } from './types.js';
import { ownProp } from './record.js';
import {
  answeredState,
  builtinType,
  defaultIsEmpty,
  invalidState,
  isOtherEnabled,
  missingState,
  otherTextValue,
  type AnswerState,
} from './builtin-types.js';

export { defaultIsEmpty, gridRowAnswerState, isOtherEnabled, otherTextValue } from './builtin-types.js';

export type AnswerLookupContext = {
  def: SurveyDefinition;
  hidden?: HiddenValues;
  types?: readonly QuestionType[];
};

export function findCustomType(
  question: Question,
  types: readonly QuestionType[] | undefined,
): QuestionType | undefined {
  if (!types || builtinType(question.type)) return undefined;
  return types.find((type) => type.type === question.type);
}

function customAnswerState(
  question: Question,
  answers: Answers,
  raw: unknown,
  context: AnswerLookupContext | undefined,
): AnswerState {
  const custom = findCustomType(question, context?.types);
  if (!custom) return missingState(raw);
  let empty: boolean;
  try {
    empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
  } catch {
    return missingState(raw);
  }
  if (empty) return missingState(raw);
  const def = context?.def;
  if (!def) throw new TypeError('Needs context');
  try {
    const messages = custom.validate(raw, question, { def, answers, hidden: context?.hidden ?? {} });
    if (messages === null) return answeredState(raw);
    if (!Array.isArray(messages)) return missingState(raw);
    return messages.length === 0 ? answeredState(raw) : missingState(raw);
  } catch {
    return missingState(raw);
  }
}

export function questionAnswerState(question: Question, answers: Answers, context?: AnswerLookupContext): AnswerState {
  const raw = ownProp(answers, question.id);
  const builtin = builtinType(question.type);
  if (!builtin) return customAnswerState(question, answers, raw, context);
  if (builtin.state) return builtin.state(question, answers);
  if (builtin.isEmpty(raw)) return missingState(raw);
  if (!builtin.accepts(raw, question)) return invalidState(raw);
  if (builtin.other?.(raw) && isOtherEnabled(question) && otherTextValue(answers, question.id) === undefined) {
    return missingState(raw);
  }
  return answeredState(raw);
}

export function isQuestionAnswered(question: Question, answers: Answers, context?: AnswerLookupContext): boolean {
  return questionAnswerState(question, answers, context).answered;
}

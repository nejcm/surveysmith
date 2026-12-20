import type { Question } from './types.generated.js';
import type { Answers, Issue } from './types.js';
import { answerIssue, ownProp } from './record.js';
import { basePath, builtinType, isDisplay, issue, VALIDATION_ISSUE_LIMIT } from './builtin-types.js';
import { defaultIsEmpty, findCustomType, questionAnswerState, type AnswerLookupContext } from './answer-state.js';

export { isQuestionAnswered, questionAnswerState, type AnswerLookupContext } from './answer-state.js';

export type AnswerValidationOptions = {
  root?: string;
  context?: AnswerLookupContext;
};

function validateCustom(
  question: Question,
  answers: Answers,
  root: string,
  context: AnswerLookupContext | undefined,
): Issue[] {
  const id = question.id;
  const path = basePath(root, id);
  const raw = ownProp(answers, id);
  if (raw === undefined) return [];
  const custom = findCustomType(question, context?.types);
  if (!custom) return [issue('submission/invalid-value', path)];
  if (!context) return [issue('submission/invalid-value', path)];
  try {
    const empty = custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw);
    if (empty) return [];
    const messages = custom.validate(raw, question, { def: context.def, answers, hidden: context.hidden ?? {} });
    if (messages === null) return [];
    if (!Array.isArray(messages)) {
      return [issue('submission/invalid-value', path)];
    }
    return messages
      .slice(0, VALIDATION_ISSUE_LIMIT)
      .map((message) =>
        answerIssue('submission/invalid-value', path, typeof message === 'string' ? message : String(message)),
      );
  } catch {
    return [issue('submission/invalid-value', path)];
  }
}

export function validateQuestionValue(
  question: Question,
  answers: Answers,
  options: AnswerValidationOptions = {},
): Issue[] {
  const root = options.root ?? '/answers';
  const builtin = builtinType(question.type);
  return builtin ? builtin.validate(question, answers, root) : validateCustom(question, answers, root, options.context);
}

export function validateRequiredAnswer(
  question: Question,
  answers: Answers,
  options: AnswerValidationOptions = {},
): Issue[] {
  if (question.required !== true || isDisplay(question)) return [];
  if (!questionAnswerState(question, answers, options.context).missing) return [];
  const root = options.root ?? '/answers';
  const path = basePath(root, question.id);
  return [issue('submission/missing-required', path)];
}

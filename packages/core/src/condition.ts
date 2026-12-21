import type { Condition, ConditionLeaf, SurveyDefinition } from './types.generated.js';
import type { Answers, HiddenValues, QuestionType } from './types.js';
import {
  conditionDepthExceeds,
  getOperator,
  isOperatorCompatible,
  ORDERING_OPERATORS,
  type Operator,
} from './operators.js';
import { indexDefinition, resolveReference, type DefinitionIndex, type Target } from './references.js';
import { ownProp } from './record.js';
import { gridRowAnswerState, otherTextValue, questionAnswerState } from './answer-state.js';
import { builtinType } from './builtin-types.js';

export type EvaluationContext = {
  def: SurveyDefinition;
  answers: Answers;
  hidden?: HiddenValues;
  visible: ReadonlySet<string>;
  types?: readonly QuestionType[];
  index?: DefinitionIndex;
};

type Tri = boolean | undefined;
type IsUnknown = (target: Target) => boolean;

export function evaluate(condition: Condition, context: EvaluationContext): boolean {
  return evaluatePartial(condition, context, () => false) === true;
}

export function evaluatePartial(condition: Condition, context: EvaluationContext, isUnknown: IsUnknown): Tri {
  if (conditionDepthExceeds(condition)) return false;
  const index = context.index ?? indexDefinition(context.def);
  return evaluateNode(condition, context, index, isUnknown, new WeakMap());
}

function evaluateNode(
  condition: Condition,
  context: EvaluationContext,
  index: DefinitionIndex,
  isUnknown: IsUnknown,
  memo: WeakMap<object, Tri>,
): Tri {
  if (typeof condition !== 'object' || condition === null) return false;
  if (memo.has(condition)) return memo.get(condition);
  const node = condition as unknown as Record<string, unknown>;
  let result: Tri = false;

  if (Object.hasOwn(node, 'all') && Array.isArray(node.all)) {
    result = true;
    for (const child of node.all) {
      const value = evaluateNode(child as Condition, context, index, isUnknown, memo);
      if (value === false) {
        result = false;
        break;
      }
      if (value === undefined) result = undefined;
    }
  } else if (Object.hasOwn(node, 'any') && Array.isArray(node.any)) {
    result = false;
    for (const child of node.any) {
      const value = evaluateNode(child as Condition, context, index, isUnknown, memo);
      if (value === true) {
        result = true;
        break;
      }
      if (value === undefined) result = undefined;
    }
  } else if (Object.hasOwn(node, 'not')) {
    const child = node.not;
    const value =
      typeof child === 'object' && child !== null
        ? evaluateNode(child as Condition, context, index, isUnknown, memo)
        : true;
    result = value === undefined ? undefined : !value;
  } else {
    result = evaluateLeaf(condition as ConditionLeaf, context, index, isUnknown);
  }

  memo.set(condition, result);
  return result;
}

function isTargetVisible(target: Target, visible: ReadonlySet<string>): boolean {
  switch (target.kind) {
    case 'hidden':
      return true;
    case 'question':
      return visible.has(target.question.id);
    case 'grid-row':
      return visible.has(target.grid.id);
    case 'other':
      return visible.has(target.question.id);
  }
}

type AnsweredValue = { answered: boolean; value: unknown };

function unanswered(): AnsweredValue {
  return { answered: false, value: undefined };
}

function answered(value: unknown): AnsweredValue {
  return { answered: true, value };
}

function targetAnsweredAndValue(target: Target, context: EvaluationContext): AnsweredValue {
  if (target.kind === 'hidden') {
    const raw = ownProp(context.hidden, target.id);
    return typeof raw === 'string' && raw.length > 0 ? answered(raw) : unanswered();
  }
  if (target.kind === 'other') {
    const baseState = questionAnswerState(target.question, context.answers, context);
    if (!baseState.answered || !builtinType(target.question.type)?.other?.(baseState.value)) return unanswered();
    const text = otherTextValue(context.answers, target.question.id);
    return text === undefined ? unanswered() : answered(text);
  }
  if (target.kind === 'grid-row') {
    const rowState = gridRowAnswerState(target.grid, target.rowValue, context.answers);
    return rowState.answered ? answered(rowState.value) : unanswered();
  }
  const state = questionAnswerState(target.question, context.answers, context);
  return state.answered ? answered(state.value) : unanswered();
}

function evaluateLeaf(
  leaf: ConditionLeaf,
  context: EvaluationContext,
  index: DefinitionIndex,
  isUnknown: IsUnknown,
): Tri {
  if (typeof leaf !== 'object' || leaf === null) return false;
  const parsed = getOperator(leaf);
  if (!parsed) return false;
  const { operator, value: literal } = parsed;
  if (typeof leaf.q !== 'string') return false;

  const resolved = resolveReference(index, leaf.q);
  if (!resolved.ok) {
    if (operator === 'answered') return literal === false;
    return false;
  }
  const target = resolved.target;
  if (!isOperatorCompatible(target, operator)) return false;
  if (operator === 'answered' && literal !== true && literal !== false) return false;
  if (isUnknown(target)) return undefined;

  const visible = isTargetVisible(target, context.visible);

  if (operator === 'answered') {
    if (!visible) return literal === false;
    return targetAnsweredAndValue(target, context).answered === literal;
  }
  if (!visible) return false;
  const targetState = targetAnsweredAndValue(target, context);
  if (!targetState.answered) return false;
  return applyOperator(operator, literal, targetState.value);
}

function applyOperator(operator: Operator, literal: unknown, value: unknown): boolean {
  if (operator === 'contains') {
    if (Array.isArray(value)) return value.some((item) => item === literal);
    return typeof value === 'string' && typeof literal === 'string' && value.includes(literal);
  }

  if (ORDERING_OPERATORS.has(operator)) {
    if (typeof value !== 'number' || typeof literal !== 'number') return false;
    switch (operator) {
      case 'gt':
        return value > literal;
      case 'gte':
        return value >= literal;
      case 'lt':
        return value < literal;
      case 'lte':
        return value <= literal;
      default:
        return false;
    }
  }

  if (Array.isArray(value)) {
    switch (operator) {
      case 'eq':
        return value.some((item) => item === literal);
      case 'ne':
        return !value.some((item) => item === literal);
      case 'in':
      case 'notIn': {
        if (!Array.isArray(literal)) return false;
        const literalSet = new Set(literal);
        const includes = value.some((item) => literalSet.has(item));
        return operator === 'in' ? includes : !includes;
      }
      default:
        return false;
    }
  }

  switch (operator) {
    case 'eq':
      return value === literal;
    case 'ne':
      return value !== literal;
    case 'in':
    case 'notIn': {
      if (!Array.isArray(literal)) return false;
      const literalSet = new Set(literal);
      const includes = literalSet.has(value);
      return operator === 'in' ? includes : !includes;
    }
    default:
      return false;
  }
}

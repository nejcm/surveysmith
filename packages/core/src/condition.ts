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

export type EvaluationContext = {
  def: SurveyDefinition;
  answers: Answers;
  hidden?: HiddenValues;
  visible: ReadonlySet<string>;
  types?: readonly QuestionType[];
  index?: DefinitionIndex;
};

export function evaluate(condition: Condition, context: EvaluationContext): boolean {
  if (conditionDepthExceeds(condition)) return false;
  const index = context.index ?? indexDefinition(context.def);
  return evaluateNode(condition, context, index, new WeakMap());
}

function evaluateNode(
  condition: Condition,
  context: EvaluationContext,
  index: DefinitionIndex,
  memo: WeakMap<object, boolean>,
): boolean {
  if (typeof condition !== 'object' || condition === null) return false;
  const cached = memo.get(condition);
  if (cached !== undefined) return cached;
  const node = condition as unknown as Record<string, unknown>;
  let result = false;

  if (Object.hasOwn(node, 'all') && Array.isArray(node.all)) {
    result = true;
    for (const child of node.all) {
      if (!evaluateNode(child as Condition, context, index, memo)) {
        result = false;
        break;
      }
    }
  } else if (Object.hasOwn(node, 'any') && Array.isArray(node.any)) {
    result = false;
    for (const child of node.any) {
      if (evaluateNode(child as Condition, context, index, memo)) {
        result = true;
        break;
      }
    }
  } else if (Object.hasOwn(node, 'not')) {
    const child = node.not;
    result =
      typeof child === 'object' && child !== null ? !evaluateNode(child as Condition, context, index, memo) : false;
  } else {
    result = evaluateLeaf(condition as ConditionLeaf, context, index);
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
    if (!baseState.answered) return unanswered();
    const selectsOther =
      target.question.type === 'single'
        ? baseState.value === 'other'
        : target.question.type === 'multi' && Array.isArray(baseState.value) && baseState.value.includes('other');
    if (!selectsOther) return unanswered();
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

function evaluateLeaf(leaf: ConditionLeaf, context: EvaluationContext, index: DefinitionIndex): boolean {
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

  const visible = isTargetVisible(target, context.visible);

  if (operator === 'answered') {
    if (literal !== true && literal !== false) return false;
    if (!visible) return literal === false;
    return targetAnsweredAndValue(target, context).answered === literal;
  }
  if (!visible) return false;
  const targetState = targetAnsweredAndValue(target, context);
  if (!targetState.answered) return false;
  return applyOperator(target, operator, literal, targetState.value);
}

function applyOperator(target: Target, operator: Operator, literal: unknown, value: unknown): boolean {
  if (operator === 'contains') {
    if (target.kind !== 'question') return false;
    if (target.question.type === 'multi') {
      return Array.isArray(value) && value.some((item) => item === literal);
    }
    if (target.question.type === 'text' || target.question.type === 'longtext') {
      return typeof value === 'string' && typeof literal === 'string' && value.includes(literal);
    }
    return false;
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

  const isArrayTarget =
    (target.kind === 'question' && (target.question.type === 'multi' || target.question.type === 'ranking')) ||
    (target.kind === 'grid-row' && target.grid.mode === 'multi');

  if (isArrayTarget) {
    const values = value as unknown[];
    switch (operator) {
      case 'eq':
        return values.some((item) => item === literal);
      case 'ne':
        return !values.some((item) => item === literal);
      case 'in':
      case 'notIn': {
        if (!Array.isArray(literal)) return false;
        const literalSet = new Set(literal);
        const includes = values.some((item) => literalSet.has(item));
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

import type { Condition, ConditionLeaf, SurveyDefinition } from './types.generated';
import type { Answers, HiddenValues, QuestionType } from './types';
import { BUILTIN_TYPE_NAMES } from './types';
import {
  getOperator,
  isContainsCompatible,
  isOperatorCompatible,
  ORDERING_OPERATORS,
  type Operator,
} from './operators';
import { indexDefinition, resolveReference, type DefinitionIndex, type Target } from './references';
import { isQuestionAnswered } from './answers';

export type EvaluationContext = {
  def: SurveyDefinition;
  answers: Answers;
  hidden?: HiddenValues;
  visible: ReadonlySet<string>;
  types?: readonly QuestionType[];
  index?: DefinitionIndex;
};

const MAX_CONDITION_DEPTH = 32;

export function conditionDepthExceeds(condition: Condition, maxDepth = MAX_CONDITION_DEPTH): boolean {
  const stack: { node: Condition; depth: number }[] = [{ node: condition, depth: 1 }];
  while (stack.length > 0) {
    const frame = stack.pop();
    if (!frame) break;
    if (frame.depth > maxDepth) return true;
    const node = frame.node as unknown as Record<string, unknown>;
    if (Object.hasOwn(node, 'all') && Array.isArray(node.all)) {
      for (const child of node.all) {
        stack.push({ node: child as Condition, depth: frame.depth + 1 });
      }
      continue;
    }
    if (Object.hasOwn(node, 'any') && Array.isArray(node.any)) {
      for (const child of node.any) {
        stack.push({ node: child as Condition, depth: frame.depth + 1 });
      }
      continue;
    }
    if (Object.hasOwn(node, 'not') && typeof node.not === 'object' && node.not !== null) {
      stack.push({ node: node.not as Condition, depth: frame.depth + 1 });
    }
  }
  return false;
}

export function evaluate(condition: Condition, context: EvaluationContext): boolean {
  if (conditionDepthExceeds(condition)) return false;
  const index = context.index ?? indexDefinition(context.def);
  return evaluateNode(condition, context, index);
}

function evaluateNode(condition: Condition, context: EvaluationContext, index: DefinitionIndex): boolean {
  const node = condition as unknown as Record<string, unknown>;
  if (Object.hasOwn(node, 'all') && Array.isArray(node.all)) {
    for (const child of node.all) {
      if (!evaluateNode(child as Condition, context, index)) return false;
    }
    return true;
  }
  if (Object.hasOwn(node, 'any') && Array.isArray(node.any)) {
    for (const child of node.any) {
      if (evaluateNode(child as Condition, context, index)) return true;
    }
    return false;
  }
  if (Object.hasOwn(node, 'not')) {
    const child = node.not;
    if (typeof child !== 'object' || child === null) return false;
    return !evaluateNode(child as Condition, context, index);
  }
  return evaluateLeaf(condition as ConditionLeaf, context, index);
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

function hasOtherText(answers: Answers, id: string): boolean {
  const raw = answers[`${id}.other`];
  return typeof raw === 'string' && raw.trim() !== '';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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
    const raw = context.hidden?.[target.id];
    return typeof raw === 'string' && raw.length > 0 ? answered(raw) : unanswered();
  }
  if (target.kind === 'other') {
    const question = target.question;
    const base = context.answers[question.id];
    let selects: boolean;
    if (question.type === 'single') selects = base === 'other' && question.other === true;
    else if (question.type === 'multi')
      selects = Array.isArray(base) && base.includes('other') && question.other === true;
    else selects = false;
    if (!selects) return unanswered();
    const raw = context.answers[`${question.id}.other`];
    if (typeof raw !== 'string') return unanswered();
    const trimmed = raw.trim();
    return trimmed === '' ? unanswered() : answered(trimmed);
  }
  if (target.kind === 'grid-row') {
    const raw = context.answers[target.grid.id];
    if (!isRecord(raw)) return unanswered();
    const rowValue = raw[target.rowValue];
    if (target.grid.mode === 'single') {
      return typeof rowValue === 'string' && rowValue !== '' ? answered(rowValue) : unanswered();
    }
    return Array.isArray(rowValue) && rowValue.length > 0 ? answered(rowValue) : unanswered();
  }

  const question = target.question;
  if (!BUILTIN_TYPE_NAMES.has(question.type)) {
    return isQuestionAnswered(question, context.answers, context)
      ? answered(context.answers[question.id])
      : unanswered();
  }
  const raw = context.answers[question.id];
  switch (question.type) {
    case 'info':
      return unanswered();
    case 'single':
      if (typeof raw !== 'string' || raw === '') return unanswered();
      if (raw === 'other' && question.other === true && !hasOtherText(context.answers, question.id)) {
        return unanswered();
      }
      return answered(raw);
    case 'multi':
      if (!Array.isArray(raw) || raw.length === 0) return unanswered();
      if (question.other === true && raw.includes('other') && !hasOtherText(context.answers, question.id)) {
        return unanswered();
      }
      return answered(raw);
    case 'grid':
      return gridAnswered(question.rows, question.mode, raw) ? answered(raw) : unanswered();
    case 'agree':
      return raw !== undefined && raw !== null && raw !== '' ? answered(raw) : unanswered();
    case 'number':
    case 'slider':
    case 'nps':
    case 'rating':
      return typeof raw === 'number' && Number.isFinite(raw) ? answered(raw) : unanswered();
    case 'boolean':
      return typeof raw === 'boolean' ? answered(raw) : unanswered();
    case 'date':
      return typeof raw === 'string' && raw !== '' ? answered(raw) : unanswered();
    case 'text':
    case 'longtext':
      return typeof raw === 'string' && raw.trim() !== '' ? answered(raw) : unanswered();
    case 'ranking':
      return Array.isArray(raw) && raw.length > 0 ? answered(raw) : unanswered();
    case 'dropdown':
      return typeof raw === 'string' && raw !== '' ? answered(raw) : unanswered();
  }
}

function gridAnswered(rows: { value: string }[], mode: 'single' | 'multi', raw: unknown): boolean {
  if (!isRecord(raw)) return false;
  return rows.some((row) => {
    const value = raw[row.value];
    if (mode === 'single') return typeof value === 'string' && value !== '';
    return Array.isArray(value) && value.length > 0;
  });
}

function evaluateLeaf(leaf: ConditionLeaf, context: EvaluationContext, index: DefinitionIndex): boolean {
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
  const visible = isTargetVisible(target, context.visible);
  const targetState = targetAnsweredAndValue(target, context);
  const isAnswered = visible && targetState.answered;

  if (operator === 'answered') {
    if (literal === true) return isAnswered;
    if (literal === false) return !isAnswered;
    return false;
  }
  if (!visible || !targetState.answered) return false;
  if (target.kind === 'question' && !BUILTIN_TYPE_NAMES.has(target.question.type)) return false;
  return applyOperator(target, operator, literal, targetState.value);
}

function applyOperator(target: Target, operator: Operator, literal: unknown, value: unknown): boolean {
  if (operator === 'contains') {
    if (!isContainsCompatible(target) || target.kind !== 'question') return false;
    if (target.question.type === 'multi') {
      return Array.isArray(value) && value.some((item) => item === literal);
    }
    if (target.question.type === 'text' || target.question.type === 'longtext') {
      return typeof value === 'string' && typeof literal === 'string' && value.includes(literal);
    }
    return false;
  }
  if (!isOperatorCompatible(target, operator)) return false;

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
    const values = Array.isArray(value) ? value : [];
    switch (operator) {
      case 'eq':
        return values.some((item) => item === literal);
      case 'ne':
        return values.length > 0 && !values.some((item) => item === literal);
      case 'in':
        return Array.isArray(literal) && values.some((item) => literal.some((candidate) => item === candidate));
      case 'notIn':
        return (
          values.length > 0 &&
          Array.isArray(literal) &&
          !values.some((item) => literal.some((candidate) => item === candidate))
        );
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
      return Array.isArray(literal) && literal.some((candidate) => value === candidate);
    case 'notIn':
      return Array.isArray(literal) && !literal.some((candidate) => value === candidate);
    default:
      return false;
  }
}

import type {
  Condition,
  ConditionLeaf,
  Question,
  QuestionAgree,
  QuestionNumber,
  QuestionRating,
  QuestionSlider,
} from './types.generated';
import type { Target } from './references';

export type Operator = 'eq' | 'ne' | 'in' | 'notIn' | 'gt' | 'gte' | 'lt' | 'lte' | 'contains' | 'answered';

export const OPERATORS: readonly Operator[] = [
  'eq',
  'ne',
  'in',
  'notIn',
  'gt',
  'gte',
  'lt',
  'lte',
  'contains',
  'answered',
];

export const ORDERING_OPERATORS: ReadonlySet<Operator> = new Set<Operator>(['gt', 'gte', 'lt', 'lte']);
export const LIST_OPERATORS: ReadonlySet<Operator> = new Set<Operator>(['in', 'notIn']);

export function conditionDepthExceeds(condition: Condition, maxDepth = 32): boolean {
  if (typeof condition !== 'object' || condition === null) return false;
  const memo = new WeakMap<object, Map<number, boolean>>();
  const visiting = new Set<object>();

  const exceeds = (node: unknown, remaining: number): boolean => {
    if (typeof node !== 'object' || node === null) return false;
    if (remaining < 1) return true;
    let byRemaining = memo.get(node);
    const cached = byRemaining?.get(remaining);
    if (cached !== undefined) return cached;
    if (visiting.has(node)) return true;
    visiting.add(node);

    let result = false;
    const record = node as Record<string, unknown>;
    if (Object.hasOwn(record, 'all') && Array.isArray(record.all)) {
      result = record.all.some((child) => exceeds(child, remaining - 1));
    } else if (Object.hasOwn(record, 'any') && Array.isArray(record.any)) {
      result = record.any.some((child) => exceeds(child, remaining - 1));
    } else if (Object.hasOwn(record, 'not')) {
      result = exceeds(record.not, remaining - 1);
    }
    visiting.delete(node);
    if (!byRemaining) {
      byRemaining = new Map();
      memo.set(node, byRemaining);
    }
    byRemaining.set(remaining, result);
    return result;
  };

  return exceeds(condition, maxDepth);
}

export function getOperator(leaf: ConditionLeaf): { operator: Operator; value: unknown } | null {
  for (const operator of OPERATORS) {
    if (Object.hasOwn(leaf, operator)) {
      return { operator, value: (leaf as unknown as Record<string, unknown>)[operator] };
    }
  }
  return null;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isNearInteger(value: number): boolean {
  return Math.abs(value - Math.round(value)) <= 1e-9;
}

export function isValidDateString(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1) return false;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return day <= (daysInMonth[month - 1] ?? 0);
}

const EMPTY_STRING_SET: ReadonlySet<string> = new Set();
const valueSetCache = new WeakMap<readonly { value: string }[], ReadonlySet<string>>();
const stringSetCache = new WeakMap<readonly string[], ReadonlySet<string>>();

function cachedValueSet(items: readonly { value: string }[]): ReadonlySet<string> {
  let set = valueSetCache.get(items);
  if (!set) {
    set = new Set(items.map((item) => item.value));
    valueSetCache.set(items, set);
  }
  return set;
}

function cachedStringSet(items: readonly string[]): ReadonlySet<string> {
  let set = stringSetCache.get(items);
  if (!set) {
    set = new Set(items);
    stringSetCache.set(items, set);
  }
  return set;
}

function optionValues(question: Question): ReadonlySet<string> {
  if (!Object.hasOwn(question, 'options')) return EMPTY_STRING_SET;
  const options = (question as unknown as { options?: unknown }).options;
  if (!Array.isArray(options)) return EMPTY_STRING_SET;
  return cachedValueSet(options as readonly { value: string }[]);
}

function hasOtherValue(question: Question): boolean {
  if (question.type !== 'single' && question.type !== 'multi') return false;
  return Object.hasOwn(question, 'other') && (question as unknown as { other?: unknown }).other === true;
}

function isWithinNumberDomain(question: QuestionNumber | QuestionSlider, value: number): boolean {
  if (question.type === 'number') {
    if (question.min !== undefined && value < question.min) return false;
    if (question.max !== undefined && value > question.max) return false;
    if (question.step !== undefined) {
      if (!isFiniteNumber(question.step) || question.step <= 0) return false;
      const base = question.min ?? 0;
      return isNearInteger((value - base) / question.step);
    }
    return true;
  }
  if (value < question.min || value > question.max) return false;
  const step = question.step ?? 1;
  if (!isFiniteNumber(step) || step <= 0) return false;
  return isNearInteger((value - question.min) / step);
}

function agreeEqualityLiteral(question: QuestionAgree, literal: unknown): boolean {
  if (literal === 'na') return Object.hasOwn(question, 'naOption') && question.naOption !== undefined;
  return typeof literal === 'number' && Number.isInteger(literal) && literal >= 1 && literal <= 5;
}

function ratingEqualityLiteral(question: QuestionRating, literal: unknown): boolean {
  const max = question.max ?? 5;
  return typeof literal === 'number' && Number.isInteger(literal) && literal >= 1 && literal <= max;
}

function isValidEqualityLiteral(target: Target, literal: unknown): boolean {
  if (target.kind === 'hidden') {
    if (typeof literal !== 'string' || literal.length === 0) return false;
    return target.field.values === undefined || cachedStringSet(target.field.values).has(literal);
  }
  if (target.kind === 'other') return typeof literal === 'string';
  if (target.kind === 'grid-row') {
    return typeof literal === 'string' && cachedValueSet(target.grid.columns).has(literal);
  }
  const question = target.question;
  switch (question.type) {
    case 'single':
    case 'multi':
      return (
        typeof literal === 'string' &&
        (optionValues(question).has(literal) || (literal === 'other' && hasOtherValue(question)))
      );
    case 'dropdown':
    case 'ranking':
      return typeof literal === 'string' && optionValues(question).has(literal);
    case 'agree':
      return agreeEqualityLiteral(question, literal);
    case 'number':
    case 'slider':
      return isFiniteNumber(literal) && isWithinNumberDomain(question, literal);
    case 'nps':
      return typeof literal === 'number' && Number.isInteger(literal) && literal >= 0 && literal <= 10;
    case 'rating':
      return ratingEqualityLiteral(question, literal);
    case 'boolean':
      return typeof literal === 'boolean';
    case 'date':
      return typeof literal === 'string' && isValidDateString(literal);
    default:
      return false;
  }
}

function isValidOrderingLiteral(target: Target, literal: unknown): boolean {
  if (!isFiniteNumber(literal)) return false;
  if (target.kind !== 'question') return false;
  if (target.question.type === 'agree') return Number.isInteger(literal) && literal >= 1 && literal <= 5;
  return (
    target.question.type === 'number' ||
    target.question.type === 'slider' ||
    target.question.type === 'nps' ||
    target.question.type === 'rating'
  );
}

function isValidContainsLiteral(target: Target, literal: unknown): boolean {
  if (target.kind !== 'question') return false;
  const question = target.question;
  if (question.type === 'text' || question.type === 'longtext') return typeof literal === 'string';
  if (question.type === 'multi') {
    return (
      typeof literal === 'string' &&
      (optionValues(question).has(literal) || (literal === 'other' && hasOtherValue(question)))
    );
  }
  return false;
}

export function isContainsCompatible(target: Target): boolean {
  if (target.kind !== 'question') return false;
  return target.question.type === 'multi' || target.question.type === 'text' || target.question.type === 'longtext';
}

export function isOperatorCompatible(target: Target, operator: Operator): boolean {
  if (operator === 'contains') return isContainsCompatible(target);
  if (target.kind === 'hidden' || target.kind === 'other' || target.kind === 'grid-row') {
    return operator !== 'gt' && operator !== 'gte' && operator !== 'lt' && operator !== 'lte';
  }
  const question = target.question;
  switch (question.type) {
    case 'single':
    case 'dropdown':
    case 'multi':
    case 'ranking':
    case 'boolean':
    case 'date':
      return (
        operator === 'eq' || operator === 'ne' || operator === 'in' || operator === 'notIn' || operator === 'answered'
      );
    case 'agree':
    case 'number':
    case 'slider':
    case 'nps':
    case 'rating':
      return true;
    case 'text':
    case 'longtext':
    case 'grid':
      return operator === 'answered';
    case 'info':
      return false;
    default:
      return operator === 'answered';
  }
}

export function isValidLiteral(target: Target, operator: Operator, literal: unknown): boolean {
  if (operator === 'answered') return true;
  if (ORDERING_OPERATORS.has(operator)) return isValidOrderingLiteral(target, literal);
  if (operator === 'contains') return isValidContainsLiteral(target, literal);
  return isValidEqualityLiteral(target, literal);
}

export function literalIssueCode(target: Target): 'type/unknown-hidden-value' | 'type/unknown-option' {
  return target.kind === 'hidden' ? 'type/unknown-hidden-value' : 'type/unknown-option';
}

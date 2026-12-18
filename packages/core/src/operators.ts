import type {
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

function optionValues(question: Question): string[] {
  return 'options' in question && Array.isArray(question.options) ? question.options.map((option) => option.value) : [];
}

function hasOtherValue(question: Question): boolean {
  return (question.type === 'single' || question.type === 'multi') && question.other === true;
}

function isWithinNumberDomain(question: QuestionNumber | QuestionSlider, value: number): boolean {
  if (question.type === 'number') {
    if (question.min !== undefined && value < question.min) return false;
    if (question.max !== undefined && value > question.max) return false;
    if (question.step !== undefined) {
      if (!(question.step > 0)) return false;
      const base = question.min ?? 0;
      return isNearInteger((value - base) / question.step);
    }
    return true;
  }
  if (value < question.min || value > question.max) return false;
  const step = question.step ?? 1;
  if (!(step > 0)) return false;
  return isNearInteger((value - question.min) / step);
}

function agreeEqualityLiteral(question: QuestionAgree, literal: unknown): boolean {
  if (literal === 'na') return question.naOption !== undefined;
  return typeof literal === 'number' && Number.isInteger(literal) && literal >= 1 && literal <= 5;
}

function ratingEqualityLiteral(question: QuestionRating, literal: unknown): boolean {
  const max = question.max ?? 5;
  return typeof literal === 'number' && Number.isInteger(literal) && literal >= 1 && literal <= max;
}

function isValidEqualityLiteral(target: Target, literal: unknown): boolean {
  if (target.kind === 'hidden') {
    if (typeof literal !== 'string' || literal.length === 0) return false;
    return target.field.values === undefined || target.field.values.includes(literal);
  }
  if (target.kind === 'other') return typeof literal === 'string';
  if (target.kind === 'grid-row') {
    return typeof literal === 'string' && target.grid.columns.some((column) => column.value === literal);
  }
  const question = target.question;
  switch (question.type) {
    case 'single':
    case 'multi':
      return (
        typeof literal === 'string' &&
        (optionValues(question).includes(literal) || (literal === 'other' && hasOtherValue(question)))
      );
    case 'dropdown':
    case 'ranking':
      return typeof literal === 'string' && optionValues(question).includes(literal);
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
      (optionValues(question).includes(literal) || (literal === 'other' && hasOtherValue(question)))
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
    case 'boolean':
    case 'date':
      return (
        operator === 'eq' || operator === 'ne' || operator === 'in' || operator === 'notIn' || operator === 'answered'
      );
    case 'multi':
    case 'ranking':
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
      return operator === 'answered';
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

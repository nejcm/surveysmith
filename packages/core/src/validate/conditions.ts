import type { Condition, ConditionLeaf } from '../types.generated.js';
import { resolveReference, type DefinitionIndex, type Target } from '../references.js';
import {
  conditionDepthExceeds,
  getOperator,
  isContainsCompatible,
  isOperatorCompatible,
  isValidLiteral,
  LIST_OPERATORS,
  literalIssueCode,
  literalValueSet,
  MAX_CONDITION_DEPTH,
} from '../operators.js';
import { CODE, type AddIssue } from './codes.js';

function targetTypeName(target: Target): string {
  if (target.kind === 'hidden') return 'hidden';
  if (target.kind === 'other') return 'other';
  if (target.kind === 'grid-row') return 'grid row';
  return target.question.type;
}

function describeUnknownReference(code: string, q: string): { message: string; hint: string } {
  switch (code) {
    case CODE.logicUnknownHidden:
      return {
        message: `Condition references "${q}", which is not a declared hidden field.`,
        hint: 'Declare the field in "hidden" or fix the id',
      };
    case CODE.logicUnknownGridRow:
      return {
        message: `Condition references "${q}", which is not a declared grid row.`,
        hint: `Use an existing grid row "${q}"`,
      };
    case CODE.logicUnknownOther:
      return {
        message: `Condition references "${q}", which is not Other text on a single or multi question.`,
        hint: `Set "other": true on "${q.slice(0, q.indexOf('.'))}" or remove ".other"`,
      };
    default:
      return {
        message: `Condition references "${q}", which is not a question id.`,
        hint: 'Use an existing question id (check spelling)',
      };
  }
}

function validateLeaf(
  leaf: ConditionLeaf,
  leafPath: string,
  ownerLimit: number,
  index: DefinitionIndex,
  add: AddIssue,
): void {
  const parsed = getOperator(leaf);
  if (!parsed) return;
  const { operator, value: literal } = parsed;
  if (typeof leaf.q !== 'string') return;

  const resolved = resolveReference(index, leaf.q);
  if (!resolved.ok) {
    const details = describeUnknownReference(resolved.code, leaf.q);
    add(resolved.code, `${leafPath}/q`, details.message, details.hint);
    return;
  }
  const target = resolved.target;
  const entry = target.kind === 'hidden' ? null : target.entry;

  if (entry && entry.index >= ownerLimit) {
    add(
      CODE.logicForwardReference,
      `${leafPath}/q`,
      `Condition references "${leaf.q}" before it is available.`,
      'Reference only earlier questions or hidden fields; reorder or split',
    );
    return;
  }

  const operatorPath = `${leafPath}/${operator}`;
  let incompatible = false;
  if (operator === 'contains') {
    if (!isContainsCompatible(target)) {
      add(
        CODE.typeContainsIncompatible,
        operatorPath,
        `"contains" is not allowed for ${targetTypeName(target)}.`,
        'Use "contains" only on multi or text/longtext; use equality for choices',
      );
      incompatible = true;
    }
  } else if (!isOperatorCompatible(target, operator)) {
    add(
      CODE.typeOperatorIncompatible,
      operatorPath,
      `Operator "${operator}" is not allowed for ${targetTypeName(target)}.`,
      `Use an operator allowed for "${targetTypeName(target)}"; see condition tables`,
    );
    incompatible = true;
  }

  if (!incompatible && operator !== 'answered') {
    const code = literalIssueCode(target);
    const allowed = literalValueSet(target);
    const allowedList = allowed?.size
      ? `: ${[...allowed, ...(target.kind === 'question' && 'other' in target.question && target.question.other === true ? ['other'] : [])].join(', ')}`
      : '';
    const literalHint =
      code === CODE.typeUnknownHiddenValue && target.kind === 'hidden'
        ? `Use a declared value for "hidden.${target.id}"${allowedList}`
        : allowedList
          ? `Use one of${allowedList}`
          : `Use a value from "${leaf.q}"'s options/scale or the right literal type`;
    const message = `Literal is not an allowed value for "${leaf.q}".`;
    const valueSet = LIST_OPERATORS.has(operator) ? allowed : undefined;
    if (LIST_OPERATORS.has(operator)) {
      if (!Array.isArray(literal)) {
        add(code, operatorPath, message, literalHint);
      } else {
        for (let itemIndex = 0; itemIndex < literal.length; itemIndex += 1) {
          if (!isValidLiteral(target, operator, literal[itemIndex], valueSet)) {
            add(code, `${operatorPath}/${itemIndex}`, message, literalHint);
          }
        }
      }
    } else if (!isValidLiteral(target, operator, literal)) {
      add(code, operatorPath, message, literalHint);
    }
  }

  if (entry && entry.question.type !== 'info' && entry.question.required !== true) {
    add(
      CODE.logicBranchOnOptional,
      `${leafPath}/q`,
      `Condition branches on optional question "${entry.question.id}".`,
      `Mark "${entry.question.id}" required or accept that unanswered is false`,
    );
  }
}

function walkCondition(
  condition: Condition,
  path: string,
  ownerLimit: number,
  visited: WeakSet<object>,
  index: DefinitionIndex,
  add: AddIssue,
): void {
  if (typeof condition !== 'object' || condition === null) return;
  if (visited.has(condition)) return;
  visited.add(condition);
  const node = condition as unknown as Record<string, unknown>;
  if (Object.hasOwn(node, 'all') && Array.isArray(node.all)) {
    node.all.forEach((child, childIndex) => {
      walkCondition(child as Condition, `${path}/all/${childIndex}`, ownerLimit, visited, index, add);
    });
    return;
  }
  if (Object.hasOwn(node, 'any') && Array.isArray(node.any)) {
    node.any.forEach((child, childIndex) => {
      walkCondition(child as Condition, `${path}/any/${childIndex}`, ownerLimit, visited, index, add);
    });
    return;
  }
  if (Object.hasOwn(node, 'not')) {
    const child = node.not;
    if (typeof child === 'object' && child !== null) {
      walkCondition(child as Condition, `${path}/not`, ownerLimit, visited, index, add);
    }
    return;
  }
  validateLeaf(condition as ConditionLeaf, path, ownerLimit, index, add);
}

export function validateConditionRoot(
  condition: Condition,
  rootPath: string,
  ownerLimit: number,
  index: DefinitionIndex,
  add: AddIssue,
): void {
  if (conditionDepthExceeds(condition)) {
    add(
      CODE.logicTooDeep,
      rootPath,
      `Condition nesting exceeds the maximum depth of ${MAX_CONDITION_DEPTH}.`,
      `Flatten the condition; maximum nesting is ${MAX_CONDITION_DEPTH}`,
    );
    return;
  }
  walkCondition(condition, rootPath, ownerLimit, new WeakSet<object>(), index, add);
}

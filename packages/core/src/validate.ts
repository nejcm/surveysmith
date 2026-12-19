import type { Condition, ConditionLeaf, Option, SurveyDefinition } from './types.generated.js';
import type { Issue } from './types.js';
import { indexDefinition, resolveReference, type Target } from './references.js';
import {
  conditionDepthExceeds,
  getOperator,
  isContainsCompatible,
  isOperatorCompatible,
  isValidLiteral,
  LIST_OPERATORS,
  literalIssueCode,
  literalValueSet,
} from './operators.js';

const CODE = {
  idDuplicate: 'id/duplicate',
  idReservedName: 'id/reserved-name',
  idReservedHidden: 'id/reserved-hidden',
  idDuplicateValue: 'id/duplicate-value',
  idOtherValueReserved: 'id/other-value-reserved',
  logicUnknownQuestion: 'logic/unknown-question',
  logicUnknownHidden: 'logic/unknown-hidden',
  logicUnknownGridRow: 'logic/unknown-grid-row',
  logicUnknownOther: 'logic/unknown-other',
  logicUnknownSection: 'logic/unknown-section',
  logicSelfJump: 'logic/self-jump',
  logicBackwardJump: 'logic/backward-jump',
  logicForwardReference: 'logic/forward-reference',
  logicTooDeep: 'logic/too-deep',
  logicUnreachableSection: 'logic/unreachable-section',
  logicRuleNeverFires: 'logic/rule-never-fires',
  logicBranchOnOptional: 'logic/branch-on-optional-question',
  typeOperatorIncompatible: 'type/operator-incompatible',
  typeContainsIncompatible: 'type/contains-incompatible',
  typeUnknownOption: 'type/unknown-option',
  typeUnknownHiddenValue: 'type/unknown-hidden-value',
  typeExclusiveNotMulti: 'type/exclusive-not-multi',
  typeRequiredOnInfo: 'type/required-on-info',
  typeAgentOnInfo: 'type/agent-on-info',
  rangeMinGreater: 'range/min-greater-than-max',
  rangeLengthMinGreater: 'range/length-min-greater-than-max',
} as const;

export const VALIDATION_CODES: readonly string[] = Object.values(CODE);
export const VALIDATION_WARNING_CODES: readonly string[] = [
  CODE.logicRuleNeverFires,
  CODE.logicBranchOnOptional,
  CODE.typeRequiredOnInfo,
  CODE.typeAgentOnInfo,
];

const RESERVED_NAMES: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const WARNING_CODES: ReadonlySet<string> = new Set(VALIDATION_WARNING_CODES);

function makeIssue(code: string, path: string, message: string, hint?: string): Issue {
  const issue: Issue = {
    code,
    severity: WARNING_CODES.has(code) ? 'warning' : 'error',
    path,
    message,
  };
  if (hint !== undefined) issue.hint = hint;
  return issue;
}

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

export function validateDefinition(def: SurveyDefinition): Issue[] {
  const issues: Issue[] = [];
  const add = (code: string, path: string, message: string, hint?: string): void => {
    issues.push(makeIssue(code, path, message, hint));
  };
  const index = indexDefinition(def);

  const checkReservedValue = (value: string, path: string): void => {
    if (RESERVED_NAMES.has(value)) {
      add(
        CODE.idReservedName,
        path,
        `Value "${value}" is reserved.`,
        `Rename "${value}"; it collides with JavaScript prototype properties`,
      );
    }
  };

  const seenIds = new Set<string>();
  const checkEntityId = (id: string, path: string): void => {
    if (RESERVED_NAMES.has(id)) {
      add(
        CODE.idReservedName,
        path,
        `Id "${id}" is reserved.`,
        `Rename "${id}"; it collides with JavaScript prototype properties`,
      );
    }
    if (id === 'hidden') {
      add(
        CODE.idReservedHidden,
        path,
        `Id "${id}" is reserved.`,
        `Rename "${id}"; "hidden" prefixes hidden-field references`,
      );
    }
    if (seenIds.has(id)) {
      add(
        CODE.idDuplicate,
        path,
        `Duplicate id "${id}".`,
        `Rename one "${id}"; ids are unique across sections, questions and hidden fields`,
      );
    }
    seenIds.add(id);
  };

  for (let sectionIndex = 0; sectionIndex < def.sections.length; sectionIndex += 1) {
    const section = def.sections[sectionIndex];
    if (!section) continue;
    checkEntityId(section.id, `/sections/${sectionIndex}/id`);

    for (let questionIndex = 0; questionIndex < section.questions.length; questionIndex += 1) {
      const question = section.questions[questionIndex];
      if (!question) continue;
      const questionPath = `/sections/${sectionIndex}/questions/${questionIndex}`;
      checkEntityId(question.id, `${questionPath}/id`);

      if (question.type === 'info') {
        if (question.required !== undefined) {
          add(
            CODE.typeRequiredOnInfo,
            `${questionPath}/required`,
            `"required" on info question "${question.id}" is ignored.`,
            'Remove "required"; info blocks have no answer',
          );
        }
        if (question.agent !== undefined) {
          add(
            CODE.typeAgentOnInfo,
            `${questionPath}/agent`,
            `"agent" on info question "${question.id}" is ignored.`,
            'Remove "agent"; info blocks have no answer',
          );
        }
      }

      if (question.type === 'text' || question.type === 'longtext') {
        if (question.minLength !== undefined) {
          const effectiveMax = Math.min(question.maxLength ?? 5000, 5000);
          if (question.minLength > effectiveMax) {
            add(
              CODE.rangeLengthMinGreater,
              `${questionPath}/minLength`,
              `minLength ${question.minLength} exceeds the effective maximum ${effectiveMax}.`,
              'Set "minLength" less than or equal to the effective maximum (min(maxLength ?? 5000, 5000))',
            );
          }
        }
      }

      if (
        (question.type === 'number' || question.type === 'slider') &&
        question.min !== undefined &&
        question.max !== undefined &&
        question.min > question.max
      ) {
        add(
          CODE.rangeMinGreater,
          `${questionPath}/min`,
          `min ${question.min} is greater than max ${question.max}.`,
          'Set "min" less than or equal to "max"',
        );
      }

      const rawOptions = Object.hasOwn(question, 'options')
        ? (question as unknown as { options?: unknown }).options
        : undefined;
      if (Array.isArray(rawOptions)) {
        const options = rawOptions as Option[];
        const hasOther =
          Object.hasOwn(question, 'other') && (question as unknown as { other?: unknown }).other === true;
        const seenOptionValues = new Set<string>();
        for (let optionIndex = 0; optionIndex < options.length; optionIndex += 1) {
          const option = options[optionIndex];
          if (!option) continue;
          const optionPath = `${questionPath}/options/${optionIndex}`;
          if (option.exclusive === true && question.type !== 'multi') {
            add(
              CODE.typeExclusiveNotMulti,
              `${optionPath}/exclusive`,
              `"exclusive" is not allowed on a ${question.type} option.`,
              'Use exclusive options only on multi questions',
            );
          }
          checkReservedValue(option.value, `${optionPath}/value`);
          if (seenOptionValues.has(option.value)) {
            add(
              CODE.idDuplicateValue,
              `${optionPath}/value`,
              `Duplicate option value "${option.value}".`,
              'Use each value once within its list',
            );
          } else {
            seenOptionValues.add(option.value);
          }
          if (hasOther && option.value === 'other') {
            add(
              CODE.idOtherValueReserved,
              `${optionPath}/value`,
              `Option value "other" is reserved when "other" is enabled.`,
              'Rename the option or disable "other"; "other" is the reserved Other sentinel',
            );
          }
        }
      }

      if (question.type === 'grid') {
        const seenRowValues = new Set<string>();
        for (let rowIndex = 0; rowIndex < question.rows.length; rowIndex += 1) {
          const row = question.rows[rowIndex];
          if (!row) continue;
          const rowPath = `${questionPath}/rows/${rowIndex}/value`;
          checkReservedValue(row.value, rowPath);
          if (seenRowValues.has(row.value)) {
            add(
              CODE.idDuplicateValue,
              rowPath,
              `Duplicate grid row value "${row.value}".`,
              'Use each value once within its list',
            );
          } else {
            seenRowValues.add(row.value);
          }
        }
        const seenColumnValues = new Set<string>();
        for (let columnIndex = 0; columnIndex < question.columns.length; columnIndex += 1) {
          const column = question.columns[columnIndex];
          if (!column) continue;
          const columnPath = `${questionPath}/columns/${columnIndex}/value`;
          checkReservedValue(column.value, columnPath);
          if (seenColumnValues.has(column.value)) {
            add(
              CODE.idDuplicateValue,
              columnPath,
              `Duplicate grid column value "${column.value}".`,
              'Use each value once within its list',
            );
          } else {
            seenColumnValues.add(column.value);
          }
        }
      }
    }
  }

  for (let hiddenIndex = 0; hiddenIndex < (def.hidden?.length ?? 0); hiddenIndex += 1) {
    const field = def.hidden?.[hiddenIndex];
    if (!field) continue;
    checkEntityId(field.id, `/hidden/${hiddenIndex}/id`);
  }

  const validateLeaf = (leaf: ConditionLeaf, leafPath: string, ownerLimit: number): void => {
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
  };

  const walkCondition = (condition: Condition, path: string, ownerLimit: number, visited: WeakSet<object>): void => {
    if (typeof condition !== 'object' || condition === null) return;
    if (visited.has(condition)) return;
    visited.add(condition);
    const node = condition as unknown as Record<string, unknown>;
    if (Object.hasOwn(node, 'all') && Array.isArray(node.all)) {
      node.all.forEach((child, childIndex) => {
        walkCondition(child as Condition, `${path}/all/${childIndex}`, ownerLimit, visited);
      });
      return;
    }
    if (Object.hasOwn(node, 'any') && Array.isArray(node.any)) {
      node.any.forEach((child, childIndex) => {
        walkCondition(child as Condition, `${path}/any/${childIndex}`, ownerLimit, visited);
      });
      return;
    }
    if (Object.hasOwn(node, 'not')) {
      const child = node.not;
      if (typeof child === 'object' && child !== null) {
        walkCondition(child as Condition, `${path}/not`, ownerLimit, visited);
      }
      return;
    }
    validateLeaf(condition as ConditionLeaf, path, ownerLimit);
  };

  const validateConditionRoot = (condition: Condition, rootPath: string, ownerLimit: number): void => {
    if (conditionDepthExceeds(condition)) {
      add(
        CODE.logicTooDeep,
        rootPath,
        'Condition nesting exceeds the maximum depth of 32.',
        'Flatten the condition; maximum nesting is 32',
      );
      return;
    }
    walkCondition(condition, rootPath, ownerLimit, new WeakSet<object>());
  };

  for (let sectionIndex = 0; sectionIndex < def.sections.length; sectionIndex += 1) {
    const section = def.sections[sectionIndex];
    if (!section) continue;
    const sectionPath = `/sections/${sectionIndex}`;
    const startIndex = index.sectionStart[sectionIndex] ?? 0;
    const endIndex = index.sectionEnd[sectionIndex] ?? 0;

    if (section.visibleIf !== undefined) {
      validateConditionRoot(section.visibleIf, `${sectionPath}/visibleIf`, startIndex);
    }

    for (let questionIndex = 0; questionIndex < section.questions.length; questionIndex += 1) {
      const question = section.questions[questionIndex];
      if (!question) continue;
      if (question.visibleIf !== undefined) {
        validateConditionRoot(
          question.visibleIf,
          `${sectionPath}/questions/${questionIndex}/visibleIf`,
          startIndex + questionIndex,
        );
      }
    }

    const rules = section.next ?? [];
    let hasUnconditional = false;
    for (let ruleIndex = 0; ruleIndex < rules.length; ruleIndex += 1) {
      const rule = rules[ruleIndex];
      if (!rule) continue;
      const rulePath = `${sectionPath}/next/${ruleIndex}`;
      if (hasUnconditional) {
        add(
          CODE.logicRuleNeverFires,
          rulePath,
          'This rule follows an unconditional rule and can never match.',
          'Move it before the unconditional rule or delete it',
        );
      }
      if (rule.if !== undefined) {
        validateConditionRoot(rule.if, `${rulePath}/if`, endIndex);
      }
      if (rule.goto !== undefined) {
        const target = index.sectionsById.get(rule.goto);
        if (!target) {
          add(
            CODE.logicUnknownSection,
            `${rulePath}/goto`,
            `"goto" references unknown section "${rule.goto}".`,
            'Use an existing section id',
          );
        } else if (target.index === sectionIndex) {
          add(
            CODE.logicSelfJump,
            `${rulePath}/goto`,
            `"goto" jumps to its own section "${rule.goto}".`,
            'Point to a later section or use "end"',
          );
        } else if (target.index < sectionIndex) {
          add(
            CODE.logicBackwardJump,
            `${rulePath}/goto`,
            `"goto" jumps backward to section "${rule.goto}".`,
            'Only forward jumps are allowed; use "end" to finish',
          );
        }
      }
      if (rule.if === undefined) hasUnconditional = true;
    }
  }

  const reachable = new Set<number>();
  if (def.sections.length > 0) reachable.add(0);
  let changed = true;
  while (changed) {
    changed = false;
    for (let sectionIndex = 0; sectionIndex < def.sections.length; sectionIndex += 1) {
      if (!reachable.has(sectionIndex)) continue;
      const section = def.sections[sectionIndex];
      if (!section) continue;
      const rules = section.next ?? [];
      let hasUnconditional = false;
      for (const rule of rules) {
        if (!rule) continue;
        if (rule.goto !== undefined) {
          const targetIndex = index.sectionsById.get(rule.goto)?.index;
          if (targetIndex !== undefined && !reachable.has(targetIndex)) {
            reachable.add(targetIndex);
            changed = true;
          }
        }
        if (rule.if === undefined) {
          hasUnconditional = true;
          break;
        }
      }
      if (!hasUnconditional && sectionIndex + 1 < def.sections.length && !reachable.has(sectionIndex + 1)) {
        reachable.add(sectionIndex + 1);
        changed = true;
      }
    }
  }

  for (let sectionIndex = 0; sectionIndex < def.sections.length; sectionIndex += 1) {
    if (reachable.has(sectionIndex)) continue;
    const section = def.sections[sectionIndex];
    add(
      CODE.logicUnreachableSection,
      `/sections/${sectionIndex}`,
      `Section "${section?.id ?? ''}" is unreachable.`,
      'Add a reachable "goto" or remove the unconditional jump before it',
    );
  }

  return issues;
}

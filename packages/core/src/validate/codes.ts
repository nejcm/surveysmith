import type { Issue } from '../types.js';

export const CODE = {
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

export const RESERVED_NAMES: ReadonlySet<string> = new Set(['__proto__', 'constructor', 'prototype']);
const WARNING_CODES: ReadonlySet<string> = new Set(VALIDATION_WARNING_CODES);

export type AddIssue = (code: string, path: string, message: string, hint?: string) => void;

export function makeIssue(code: string, path: string, message: string, hint?: string): Issue {
  const issue: Issue = {
    code,
    severity: WARNING_CODES.has(code) ? 'warning' : 'error',
    path,
    message,
  };
  if (hint !== undefined) issue.hint = hint;
  return issue;
}

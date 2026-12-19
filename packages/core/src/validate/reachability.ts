import type { Section, SurveyDefinition } from '../types.generated.js';
import type { DefinitionIndex } from '../references.js';
import { CODE, type AddIssue } from './codes.js';
import { validateConditionRoot } from './conditions.js';

export function validateSectionNext(
  section: Section,
  sectionIndex: number,
  endIndex: number,
  index: DefinitionIndex,
  add: AddIssue,
): void {
  const sectionPath = `/sections/${sectionIndex}`;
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
      validateConditionRoot(rule.if, `${rulePath}/if`, endIndex, index, add);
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

export function validateReachability(def: SurveyDefinition, index: DefinitionIndex, add: AddIssue): void {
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
}

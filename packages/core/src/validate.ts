import type { SurveyDefinition } from './types.generated.js';
import type { Issue } from './types.js';
import { indexDefinition } from './references.js';
import { makeIssue, type AddIssue } from './validate/codes.js';
import { validateEntities } from './validate/entities.js';
import { validateConditionRoot } from './validate/conditions.js';
import { validateReachability, validateSectionNext } from './validate/reachability.js';

export { MAX_CONDITION_DEPTH } from './operators.js';
export { VALIDATION_CODES, VALIDATION_WARNING_CODES } from './validate/codes.js';

export function validateDefinition(def: SurveyDefinition): Issue[] {
  const issues: Issue[] = [];
  const add: AddIssue = (code, path, message, hint) => {
    issues.push(makeIssue(code, path, message, hint));
  };
  const index = indexDefinition(def);

  validateEntities(def, add);

  for (let sectionIndex = 0; sectionIndex < def.sections.length; sectionIndex += 1) {
    const section = def.sections[sectionIndex];
    if (!section) continue;
    const sectionPath = `/sections/${sectionIndex}`;
    const startIndex = index.sectionStart[sectionIndex] ?? 0;
    const endIndex = index.sectionEnd[sectionIndex] ?? 0;

    if (section.visibleIf !== undefined) {
      validateConditionRoot(section.visibleIf, `${sectionPath}/visibleIf`, startIndex, index, add);
    }

    for (let questionIndex = 0; questionIndex < section.questions.length; questionIndex += 1) {
      const question = section.questions[questionIndex];
      if (!question) continue;
      if (question.visibleIf !== undefined) {
        validateConditionRoot(
          question.visibleIf,
          `${sectionPath}/questions/${questionIndex}/visibleIf`,
          startIndex + questionIndex,
          index,
          add,
        );
      }
    }

    validateSectionNext(section, sectionIndex, endIndex, index, add);
  }

  validateReachability(def, index, add);

  return issues;
}

import type { Option, SurveyDefinition } from '../types.generated.js';
import { CODE, RESERVED_NAMES, type AddIssue } from './codes.js';

export function validateEntities(def: SurveyDefinition, add: AddIssue): void {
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
}

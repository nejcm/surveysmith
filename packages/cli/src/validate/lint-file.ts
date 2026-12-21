import type { Question, SurveyDefinition } from '@nejcm/surveysmith-core';
import { LINT_CODE } from '../codes.js';
import type { BooleanLikeScalar, SourcePosition } from './loader.js';
import type { Diagnostic, Issue } from '../types.js';
import { sortDiagnostics, validateSourceSafe, type ValidationOutcome } from './validate-file.js';

const GRID_COLUMN_WARNING_THRESHOLD = 5;
const LONG_CHOICE_WARNING_THRESHOLD = 12;
const COMPLETION_TIME_WARNING_SECONDS = 900;

function isLocaleMap(value: unknown): value is Record<string, string> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function estimateQuestionSeconds(question: Question): number {
  switch (question.type) {
    case 'info':
      return 5;
    case 'single':
    case 'dropdown':
    case 'boolean':
    case 'date':
    case 'number':
    case 'nps':
    case 'rating':
    case 'slider':
      return 10;
    case 'multi':
    case 'agree':
    case 'ranking':
      return 15;
    case 'grid':
      return 15 + 5 * question.rows.length;
    case 'text':
      return 30;
    case 'longtext':
      return 60;
  }
}

function estimateCompletionTime(definition: SurveyDefinition): { questions: number; seconds: number } {
  let questions = 0;
  let seconds = 0;
  for (const section of definition.sections) {
    for (const question of section.questions) {
      questions += 1;
      seconds += estimateQuestionSeconds(question);
    }
  }
  return { questions, seconds };
}

type PositionedIssue = {
  issue: Issue;
  position?: SourcePosition;
};

function lintIssuesFor(definition: SurveyDefinition, booleanLikeScalars: BooleanLikeScalar[]): PositionedIssue[] {
  const issues: PositionedIssue[] = [];
  const addIssue = (issue: Issue, position?: SourcePosition) => {
    issues.push(position === undefined ? { issue } : { issue, position });
  };

  for (const scalar of booleanLikeScalars) {
    addIssue(
      {
        code: LINT_CODE.yamlBooleanLike,
        severity: 'warning',
        path: scalar.path,
        message: `Plain YAML scalar "${scalar.value}" is read as a boolean by YAML 1.1 parsers.`,
        hint: `Quote "${scalar.value}" so YAML 1.2 and 1.1 parsers agree`,
      },
      { line: scalar.line, column: scalar.column },
    );
  }

  const checkLocale = (path: string, value: unknown) => {
    if (isLocaleMap(value) && !Object.hasOwn(value, 'en')) {
      addIssue({
        code: LINT_CODE.localeMissingEn,
        severity: 'warning',
        path,
        message: 'Locale map has no "en" entry.',
        hint: 'Add an "en" entry; v1 UI is English',
      });
    }
  };

  checkLocale('/title', definition.title);
  checkLocale('/description', definition.description);
  if (definition.endings !== undefined) {
    for (const outcome of ['complete', 'screen-out'] as const) {
      const ending = definition.endings[outcome];
      if (ending === undefined) continue;
      checkLocale(`/endings/${outcome}/title`, ending.title);
      checkLocale(`/endings/${outcome}/description`, ending.description);
    }
  }

  definition.sections.forEach((section, sectionIndex) => {
    const sectionBase = `/sections/${sectionIndex}`;
    checkLocale(`${sectionBase}/title`, section.title);
    checkLocale(`${sectionBase}/description`, section.description);
    section.questions.forEach((question, questionIndex) => {
      const questionBase = `${sectionBase}/questions/${questionIndex}`;
      checkLocale(`${questionBase}/title`, question.title);
      checkLocale(`${questionBase}/description`, question.description);
      switch (question.type) {
        case 'single':
        case 'multi':
        case 'dropdown':
        case 'ranking': {
          const optionsPath = `${questionBase}/options`;
          question.options.forEach((option, optionIndex) => {
            checkLocale(`${optionsPath}/${optionIndex}/label`, option.label);
          });
          if (
            (question.type === 'single' || question.type === 'multi') &&
            question.options.length > LONG_CHOICE_WARNING_THRESHOLD
          ) {
            addIssue({
              code: LINT_CODE.longChoiceNotDropdown,
              severity: 'warning',
              path: optionsPath,
              message: `Question "${question.id}" has ${question.options.length} options; more than ${LONG_CHOICE_WARNING_THRESHOLD} is hard to scan.`,
              hint: 'Use "dropdown" or split the question',
            });
          }
          break;
        }
        case 'grid': {
          question.rows.forEach((row, rowIndex) => {
            checkLocale(`${questionBase}/rows/${rowIndex}/label`, row.label);
          });
          question.columns.forEach((column, columnIndex) => {
            checkLocale(`${questionBase}/columns/${columnIndex}/label`, column.label);
          });
          if (question.columns.length > GRID_COLUMN_WARNING_THRESHOLD) {
            addIssue({
              code: LINT_CODE.gridTooWide,
              severity: 'warning',
              path: `${questionBase}/columns`,
              message: `Grid "${question.id}" has ${question.columns.length} columns; more than ${GRID_COLUMN_WARNING_THRESHOLD} stacks poorly on narrow screens.`,
              hint: 'Consider a different layout or split the grid; wide grids stack on narrow screens',
            });
          }
          break;
        }
        case 'agree': {
          if (question.naOption !== undefined) {
            checkLocale(`${questionBase}/naOption/label`, question.naOption.label);
          }
          break;
        }
        case 'text':
        case 'longtext':
        case 'info':
        case 'number':
        case 'boolean':
        case 'nps':
        case 'rating':
        case 'date':
        case 'slider':
          break;
        default:
          question satisfies never;
      }
    });
  });

  const estimate = estimateCompletionTime(definition);
  if (estimate.seconds > COMPLETION_TIME_WARNING_SECONDS) {
    addIssue({
      code: LINT_CODE.estimatedCompletionTime,
      severity: 'warning',
      path: '',
      message: `Estimated completion time is ${estimate.seconds} seconds across ${estimate.questions} questions (over the ${COMPLETION_TIME_WARNING_SECONDS} second guideline).`,
      hint: 'Consider splitting or shortening the survey',
    });
  }

  return issues;
}

export function lintSource(source: string): ValidationOutcome {
  const outcome = validateSourceSafe(source);
  if (!outcome.ok) return outcome;
  const sourceMap = outcome.sourceMap;
  if (sourceMap === undefined) return outcome;
  const definition = outcome.definition as SurveyDefinition;
  const lintIssues = lintIssuesFor(definition, outcome.booleanLikeScalars ?? []);
  const lintDiagnostics: Diagnostic[] = lintIssues.map(({ issue, position }) => {
    const resolved = position ?? sourceMap.positionFor(issue.path);
    const diagnostic: Diagnostic = {
      code: issue.code,
      severity: issue.severity,
      path: issue.path,
      line: resolved.line,
      column: resolved.column,
      message: issue.message,
    };
    if (issue.hint !== undefined) diagnostic.hint = issue.hint;
    return diagnostic;
  });
  const diagnostics = sortDiagnostics([...outcome.diagnostics, ...lintDiagnostics]);
  return {
    ...outcome,
    ok: !diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
    diagnostics,
  };
}

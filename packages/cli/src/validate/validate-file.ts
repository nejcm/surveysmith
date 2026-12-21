import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { validateDefinition } from '@nejcm/surveysmith-core/validate';
import { loadSource, type BooleanLikeScalar, type SourceMap } from './loader.js';
import { validateStructure } from './structure.js';
import type { Diagnostic, Issue } from '../types.js';

export type ValidationOutcome = {
  ok: boolean;
  definition?: unknown;
  diagnostics: Diagnostic[];
  sourceMap?: SourceMap;
  booleanLikeScalars?: BooleanLikeScalar[];
};

function compareStrings(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function sortDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return diagnostics.toSorted((left, right) => {
    if (left.line !== right.line) return left.line - right.line;
    if (left.column !== right.column) return left.column - right.column;
    return (
      compareStrings(left.path, right.path) ||
      compareStrings(left.code, right.code) ||
      compareStrings(left.message, right.message) ||
      compareStrings(left.hint ?? '', right.hint ?? '')
    );
  });
}

function mapIssues(issues: Issue[], sourceMap: SourceMap): Diagnostic[] {
  return issues.map((issue) => {
    const position = sourceMap.positionFor(issue.path);
    const diagnostic: Diagnostic = {
      code: issue.code,
      severity: issue.severity,
      path: issue.path,
      line: position.line,
      column: position.column,
      message: issue.message,
    };
    if (issue.hint !== undefined) diagnostic.hint = issue.hint;
    return diagnostic;
  });
}

function validateSource(source: string): ValidationOutcome {
  const loaded = loadSource(source);
  if (!loaded.ok) {
    return { ok: false, diagnostics: sortDiagnostics(loaded.diagnostics) };
  }

  const structural = validateStructure(loaded.value);
  if (structural.length > 0) {
    const diagnostics = sortDiagnostics(mapIssues(structural, loaded.sourceMap));
    return { ok: false, diagnostics };
  }

  const semantic = validateDefinition(loaded.value as SurveyDefinition);
  const diagnostics = sortDiagnostics(mapIssues(semantic, loaded.sourceMap));
  return {
    ok: !diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
    definition: loaded.value,
    diagnostics,
    sourceMap: loaded.sourceMap,
    booleanLikeScalars: loaded.booleanLikeScalars,
  };
}

export function validateSourceSafe(source: string): ValidationOutcome {
  try {
    return validateSource(source);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      diagnostics: [
        {
          code: 'schema/parse-error',
          severity: 'error',
          path: '',
          line: 1,
          column: 1,
          message: `Input is nested too deeply: ${message}`,
          hint: 'Check YAML/JSON syntax and nesting depth',
        },
      ],
    };
  }
}

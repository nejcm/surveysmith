import type { SurveyDefinition } from '@surveysmith/core';
import { validateDefinition } from '@surveysmith/core/validate';
import { loadSource, type SourceMap } from './loader';
import { validateStructure } from './structure';
import type { Diagnostic, Issue } from './types';

export type ValidationOutcome = {
  ok: boolean;
  definition?: unknown;
  diagnostics: Diagnostic[];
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

export function validateSource(source: string): ValidationOutcome {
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
  };
}

import { formatDiagnostic } from '../format.js';
import type { Diagnostic, RunResult } from '../types.js';

export function parseOut(arg: string, next: string | undefined): string | undefined {
  const value = arg === '--out' ? next : arg.slice('--out='.length);
  return value === '' || value?.startsWith('-') ? undefined : value;
}

export function validationFailure(displayPath: string, diagnostics: Diagnostic[]): RunResult {
  const lines = diagnostics.map((diagnostic) => formatDiagnostic(displayPath, diagnostic));
  return { code: 1, stdout: '', stderr: lines.length > 0 ? `${lines.join('\n')}\n` : '' };
}

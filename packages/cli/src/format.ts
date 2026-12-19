import type { Diagnostic, RunResult } from './types.js';

export function sanitizeText(value: string): string {
  let sanitized = '';
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code === 0x0a) sanitized += '\\n';
    else if (code === 0x0d) sanitized += '\\r';
    else if (code === 0x09) sanitized += '\\t';
    else if (code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      sanitized +=
        code <= 0xff ? `\\x${code.toString(16).padStart(2, '0')}` : `\\u${code.toString(16).padStart(4, '0')}`;
    } else {
      sanitized += character;
    }
  }
  return sanitized;
}

export function jsonOutput(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(
    /[\u007f-\u009f]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export function usageError(message: string): RunResult {
  return { code: 2, stdout: '', stderr: `surveysmith: ${sanitizeText(message)}\n` };
}

export function formatDiagnostic(file: string, diagnostic: Diagnostic): string {
  const head = `${sanitizeText(file)}:${diagnostic.line}:${diagnostic.column} ${diagnostic.severity} ${sanitizeText(diagnostic.code)} ${sanitizeText(diagnostic.message)}`;
  return diagnostic.hint === undefined ? head : `${head}\n  hint: ${sanitizeText(diagnostic.hint)}`;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

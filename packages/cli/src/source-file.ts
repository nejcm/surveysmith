import { readFileSync, statSync } from 'node:fs';
import { errorMessage } from './format.js';
import { MAX_INPUT_BYTES, sizeLimitDiagnostic } from './validate/loader.js';
import type { Diagnostic } from './types.js';

export type ReadSourceResult =
  | { ok: true; source: string }
  | { ok: false; kind: 'usage'; message: string }
  | { ok: false; kind: 'diagnostic'; diagnostic: Diagnostic };

export function readSourceFile(displayPath: string, fullPath: string): ReadSourceResult {
  let size: number;
  try {
    const stats = statSync(fullPath);
    if (!stats.isFile()) return { ok: false, kind: 'usage', message: `cannot read file "${displayPath}": not a file` };
    size = stats.size;
  } catch (error) {
    return { ok: false, kind: 'usage', message: `cannot read file "${displayPath}": ${errorMessage(error)}` };
  }
  if (size > MAX_INPUT_BYTES) return { ok: false, kind: 'diagnostic', diagnostic: sizeLimitDiagnostic(size) };
  let bytes: Uint8Array;
  try {
    bytes = readFileSync(fullPath);
  } catch (error) {
    return { ok: false, kind: 'usage', message: `cannot read file "${displayPath}": ${errorMessage(error)}` };
  }
  let source: string;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return {
      ok: false,
      kind: 'diagnostic',
      diagnostic: {
        code: 'schema/parse-error',
        severity: 'error',
        path: '',
        line: 1,
        column: 1,
        message: 'File is not valid UTF-8.',
        hint: 'Save the survey as UTF-8 encoded YAML or JSON',
      },
    };
  }
  return { ok: true, source };
}

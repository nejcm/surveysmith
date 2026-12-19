import { resolve } from 'node:path';
import { formatDiagnostic, jsonOutput, usageError } from '../format.js';
import { helpText } from '../help.js';
import { lintSource } from '../validate/lint-file.js';
import { readSourceFile } from '../source-file.js';
import type { Diagnostic, RunResult } from '../types.js';
import type { ValidationOutcome } from '../validate/validate-file.js';

type LintArgs = {
  file: string;
  json: boolean;
  help: boolean;
};

function parseLintArgs(args: string[]): LintArgs | string {
  let file: string | undefined;
  let json = false;
  let help = false;
  for (const arg of args) {
    if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg.startsWith('-') && arg !== '-') {
      return `unknown option "${arg}"`;
    } else if (file === undefined) {
      file = arg;
    } else {
      return `unexpected argument "${arg}"`;
    }
  }
  if (help) return { file: file ?? '', json, help: true };
  if (file === undefined) return 'missing <file>';
  return { file, json, help: false };
}

function finishLint(file: string, json: boolean, outcome: ValidationOutcome): RunResult {
  if (json) {
    return {
      code: outcome.ok ? 0 : 1,
      stdout: `${jsonOutput({ file, ok: outcome.ok, issues: outcome.diagnostics })}\n`,
      stderr: '',
    };
  }
  const lines = outcome.diagnostics.map((diagnostic: Diagnostic) => formatDiagnostic(file, diagnostic));
  return {
    code: outcome.ok ? 0 : 1,
    stdout: lines.length > 0 ? `${lines.join('\n')}\n` : '',
    stderr: '',
  };
}

export async function runLint(args: string[], cwd: string): Promise<RunResult> {
  const parsed = parseLintArgs(args);
  if (typeof parsed === 'string') return usageError(parsed);
  if (parsed.help) return { code: 0, stdout: helpText(), stderr: '' };

  const fullPath = resolve(cwd, parsed.file);
  const read = readSourceFile(parsed.file, fullPath);
  if (!read.ok) {
    if (read.kind === 'usage') return usageError(read.message);
    return finishLint(parsed.file, parsed.json, { ok: false, diagnostics: [read.diagnostic] });
  }
  return finishLint(parsed.file, parsed.json, lintSource(read.source));
}

import { hashDefinition, type SurveyDefinition } from '@nejcm/surveysmith-core';
import { resolve } from 'node:path';
import { sameExistingFile, writeFileAtomic } from '../atomic.js';
import { errorMessage, formatDiagnostic, jsonOutput, usageError } from '../format.js';
import { helpText } from '../help.js';
import { stableJson } from '../normalize.js';
import { readSourceFile } from '../source-file.js';
import type { RunResult } from '../types.js';
import { validateSourceSafe, type ValidationOutcome } from '../validate/validate-file.js';
import { parseOut } from './shared.js';

type ValidateArgs = {
  file: string;
  json: boolean;
  out?: string;
  help: boolean;
};

function parseValidateArgs(args: string[]): ValidateArgs | string {
  let file: string | undefined;
  let json = false;
  let out: string | undefined;
  let help = false;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (arg === '--json') {
      json = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      out = parseOut(arg, args[index + 1]);
      if (out === undefined) return 'option --out requires a file path';
      if (arg === '--out') index += 1;
    } else if (arg.startsWith('-') && arg !== '-') {
      return `unknown option "${arg}"`;
    } else if (file === undefined) {
      file = arg;
    } else {
      return `unexpected argument "${arg}"`;
    }
  }
  if (help) return { file: file ?? '', json, out, help: true };
  if (file === undefined) return 'missing <file>';
  return { file, json, out, help: false };
}

export async function runValidate(args: string[], cwd: string): Promise<RunResult> {
  const parsed = parseValidateArgs(args);
  if (typeof parsed === 'string') return usageError(parsed);
  if (parsed.help) return { code: 0, stdout: helpText(), stderr: '' };

  const fullPath = resolve(cwd, parsed.file);
  const read = readSourceFile(parsed.file, fullPath);
  if (!read.ok) {
    if (read.kind === 'usage') return usageError(read.message);
    return finishValidate(parsed, { ok: false, diagnostics: [read.diagnostic] }, cwd);
  }
  const outcome = validateSourceSafe(read.source);
  return finishValidate(parsed, outcome, cwd);
}

async function finishValidate(parsed: ValidateArgs, outcome: ValidationOutcome, cwd: string): Promise<RunResult> {
  let hash: string | undefined;
  if (outcome.ok && parsed.out !== undefined) {
    const inputPath = resolve(cwd, parsed.file);
    const outputPath = resolve(cwd, parsed.out);
    if (inputPath === outputPath || sameExistingFile(inputPath, outputPath)) {
      return usageError(`refusing to overwrite input file "${parsed.file}" with --out`);
    }
    try {
      const definition = outcome.definition as SurveyDefinition;
      const content = stableJson(definition);
      hash = await hashDefinition(definition);
      writeFileAtomic(outputPath, content);
    } catch (error) {
      return usageError(`cannot write "${parsed.out}": ${errorMessage(error)}`);
    }
  }

  if (parsed.json) {
    const payload: Record<string, unknown> = {
      file: parsed.file,
      ok: outcome.ok,
      issues: outcome.diagnostics,
    };
    if (hash !== undefined) payload.hash = hash;
    return { code: outcome.ok ? 0 : 1, stdout: `${jsonOutput(payload)}\n`, stderr: '' };
  }

  const lines = outcome.diagnostics.map((diagnostic) => formatDiagnostic(parsed.file, diagnostic));
  if (hash !== undefined) lines.push(hash);
  const stdout = lines.length > 0 ? `${lines.join('\n')}\n` : '';
  return { code: outcome.ok ? 0 : 1, stdout, stderr: '' };
}

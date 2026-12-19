import { hashDefinition, type SurveyDefinition } from '@surveysmith/core';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sameExistingFile, writeFileAtomic } from './atomic.js';
import { runExport } from './commands/export.js';
import { errorMessage, formatDiagnostic, jsonOutput, usageError } from './format.js';
import { helpText } from './help.js';
import { runLint } from './commands/lint.js';
import { stableJson } from './normalize.js';
import { runPrompt } from './commands/prompt.js';
import { readSourceFile } from './source-file.js';
import type { RunOptions, RunResult } from './types.js';
import { validateSourceSafe, type ValidationOutcome } from './validate/validate-file.js';

export type { RunOptions, RunResult } from './types.js';

type ValidateArgs = {
  file: string;
  json: boolean;
  out?: string;
  help: boolean;
};

function packageVersion(): string {
  try {
    const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
      version?: string;
    };
    return manifest.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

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
    } else if (arg === '--out') {
      const value = args[index + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return 'option --out requires a file path';
      out = value;
      index += 1;
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (value === '' || value.startsWith('-')) return 'option --out requires a file path';
      out = value;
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

async function runValidate(args: string[], cwd: string): Promise<RunResult> {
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

export async function runCli(args: string[], options: RunOptions = {}): Promise<RunResult> {
  const cwd = options.cwd ?? process.cwd();
  if (args.length === 0) return usageError('missing command; run "surveysmith --help" for usage');
  const [command, ...rest] = args;
  if (command === '--help' || command === '-h') {
    return { code: 0, stdout: helpText(), stderr: '' };
  }
  if (command === '--version' || command === '-V') {
    return { code: 0, stdout: `surveysmith ${packageVersion()}\n`, stderr: '' };
  }
  if (command === 'validate') return runValidate(rest, cwd);
  if (command === 'lint') return runLint(rest, cwd);
  if (command === 'export') return runExport(rest, cwd);
  if (command === 'prompt') return runPrompt(rest, cwd);
  if (command === undefined) return usageError('missing command');
  return usageError(`unknown command "${command}"; run "surveysmith --help" for usage`);
}

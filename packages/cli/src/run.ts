import { hashDefinition, type SurveyDefinition } from '@surveysmith/core';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MAX_INPUT_BYTES, sizeLimitDiagnostic } from './loader';
import { stableJson } from './normalize';
import type { Diagnostic } from './types';
import { validateSource, type ValidationOutcome } from './validate-file';

export type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export type RunOptions = {
  cwd?: string;
};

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

function helpText(): string {
  return [
    'Usage: surveysmith validate <file> [--json] [--out <file>]',
    '       surveysmith --help',
    '       surveysmith --version',
    '',
    'Commands:',
    '  validate <file>   Validate a survey YAML or JSON definition',
    '',
    'Options:',
    '  --json            Print diagnostics as JSON',
    '  --out <file>      Write normalized JSON and print the definition hash',
    '  --help            Show this help',
    '  --version         Show the version',
    '',
  ].join('\n');
}

function usageError(message: string): RunResult {
  return { code: 2, stdout: '', stderr: `surveysmith: ${message}\n` };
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
      if (value === undefined) return 'option --out requires a file path';
      out = value;
      index += 1;
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (value === '') return 'option --out requires a file path';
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

function formatDiagnostic(file: string, diagnostic: Diagnostic): string {
  const head = `${file}:${diagnostic.line}:${diagnostic.column} ${diagnostic.severity} ${diagnostic.code} ${diagnostic.message}`;
  return diagnostic.hint === undefined ? head : `${head}\n  hint: ${diagnostic.hint}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function validateInput(source: string): ValidationOutcome {
  try {
    return validateSource(source);
  } catch (error) {
    return {
      ok: false,
      diagnostics: [
        {
          code: 'schema/parse-error',
          severity: 'error',
          path: '',
          line: 1,
          column: 1,
          message: `Could not parse or validate input: ${errorMessage(error)}`,
          hint: 'Check YAML/JSON syntax and nesting depth',
        },
      ],
    };
  }
}

async function runValidate(args: string[], cwd: string): Promise<RunResult> {
  const parsed = parseValidateArgs(args);
  if (typeof parsed === 'string') return usageError(parsed);
  if (parsed.help) return { code: 0, stdout: helpText(), stderr: '' };

  const fullPath = resolve(cwd, parsed.file);
  let size: number;
  try {
    const stats = statSync(fullPath);
    if (!stats.isFile()) return usageError(`cannot read file "${parsed.file}": not a file`);
    size = stats.size;
  } catch (error) {
    return usageError(`cannot read file "${parsed.file}": ${errorMessage(error)}`);
  }

  let outcome: ValidationOutcome;
  if (size > MAX_INPUT_BYTES) {
    outcome = { ok: false, diagnostics: [sizeLimitDiagnostic(size)] };
  } else {
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(fullPath);
    } catch (error) {
      return usageError(`cannot read file "${parsed.file}": ${errorMessage(error)}`);
    }
    let source: string;
    try {
      source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      outcome = {
        ok: false,
        diagnostics: [
          {
            code: 'schema/parse-error',
            severity: 'error',
            path: '',
            line: 1,
            column: 1,
            message: 'File is not valid UTF-8.',
            hint: 'Save the survey as UTF-8 encoded YAML or JSON',
          },
        ],
      };
      return finishValidate(parsed, outcome, cwd);
    }
    outcome = validateInput(source);
  }
  return finishValidate(parsed, outcome, cwd);
}

async function finishValidate(parsed: ValidateArgs, outcome: ValidationOutcome, cwd: string): Promise<RunResult> {
  let hash: string | undefined;
  if (outcome.ok && parsed.out !== undefined) {
    try {
      const definition = outcome.definition as SurveyDefinition;
      const outputPath = resolve(cwd, parsed.out);
      writeFileSync(outputPath, stableJson(definition), 'utf8');
      hash = await hashDefinition(definition);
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
    return { code: outcome.ok ? 0 : 1, stdout: `${JSON.stringify(payload, null, 2)}\n`, stderr: '' };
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
  if (command === undefined) return usageError('missing command');
  return usageError(`unknown command "${command}"; run "surveysmith --help" for usage`);
}

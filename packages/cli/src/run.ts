import { hashDefinition, type SurveyDefinition } from '@surveysmith/core';
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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

function sanitizeText(value: string): string {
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

function jsonOutput(value: unknown): string {
  return JSON.stringify(value, null, 2).replace(
    /[\u007f-\u009f]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

function usageError(message: string): RunResult {
  return { code: 2, stdout: '', stderr: `surveysmith: ${sanitizeText(message)}\n` };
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

function formatDiagnostic(file: string, diagnostic: Diagnostic): string {
  const head = `${sanitizeText(file)}:${diagnostic.line}:${diagnostic.column} ${diagnostic.severity} ${sanitizeText(diagnostic.code)} ${sanitizeText(diagnostic.message)}`;
  return diagnostic.hint === undefined ? head : `${head}\n  hint: ${sanitizeText(diagnostic.hint)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameExistingFile(leftPath: string, rightPath: string): boolean {
  let same = false;
  try {
    const leftStats = statSync(leftPath);
    const rightStats = statSync(rightPath);
    same = leftStats.dev === rightStats.dev && leftStats.ino === rightStats.ino;
  } catch {
    same = false;
  }
  return same;
}

function validateInput(source: string): ValidationOutcome {
  try {
    return validateSource(source);
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    return {
      ok: false,
      diagnostics: [
        {
          code: 'schema/parse-error',
          severity: 'error',
          path: '',
          line: 1,
          column: 1,
          message: `Input is nested too deeply: ${errorMessage(error)}`,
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
    const inputPath = resolve(cwd, parsed.file);
    const outputPath = resolve(cwd, parsed.out);
    if (inputPath === outputPath || sameExistingFile(inputPath, outputPath)) {
      return usageError(`refusing to overwrite input file "${parsed.file}" with --out`);
    }
    try {
      const definition = outcome.definition as SurveyDefinition;
      const content = stableJson(definition);
      hash = await hashDefinition(definition);
      const tempPath = join(dirname(outputPath), `.surveysmith-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
      let tempCreated = false;
      try {
        writeFileSync(tempPath, content, { encoding: 'utf8', flag: 'wx' });
        tempCreated = true;
        renameSync(tempPath, outputPath);
        tempCreated = false;
      } catch (error) {
        if (tempCreated) {
          try {
            unlinkSync(tempPath);
          } catch (cleanupError) {
            void cleanupError;
          }
        }
        throw error;
      }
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
  if (command === undefined) return usageError('missing command');
  return usageError(`unknown command "${command}"; run "surveysmith --help" for usage`);
}

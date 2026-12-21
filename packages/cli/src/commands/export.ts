import { hashDefinition, type SurveyDefinition } from '@nejcm/surveysmith-core';
import { closeSync, openSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createAtomicWriter, sameExistingFile, type AtomicWriter } from '../atomic.js';
import {
  buildColumns,
  definitionIds,
  findUnknownExcludeId,
  formatCsvRow,
  MAX_EXPORT_WARNINGS,
  parseExportRecord,
  recordWarnings,
} from '../export/export-file.js';
import { readJsonLines } from '../export/jsonl-reader.js';
import { errorMessage, sanitizeText, usageError } from '../format.js';
import { helpText } from '../help.js';
import { readSourceFile } from '../source-file.js';
import type { RunResult } from '../types.js';
import { validateSourceSafe } from '../validate/validate-file.js';
import { parseOut, validationFailure } from './shared.js';

type ExportArgs = {
  definition: string;
  responses: string;
  out?: string;
  excludes: string[];
  noMeta: boolean;
  help: boolean;
};

function parseExcludeList(value: string): string[] | string {
  if (value === '' || value.startsWith('-')) return 'option --exclude requires a comma-separated list of ids';
  const ids = value.split(',');
  if (ids.some((id) => id === '')) return 'option --exclude requires a comma-separated list of ids';
  return ids;
}

function parseExportArgs(args: string[]): ExportArgs | string {
  let definition: string | undefined;
  let responses: string | undefined;
  let out: string | undefined;
  let noMeta = false;
  let help = false;
  const excludes: string[] = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (arg === '--no-meta') {
      noMeta = true;
    } else if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--out' || arg.startsWith('--out=')) {
      out = parseOut(arg, args[index + 1]);
      if (out === undefined) return 'option --out requires a file path';
      if (arg === '--out') index += 1;
    } else if (arg === '--def') {
      const value = args[index + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return 'option --def requires a file path';
      if (definition !== undefined) return 'definition specified more than once';
      definition = value;
      index += 1;
    } else if (arg.startsWith('--def=')) {
      const value = arg.slice('--def='.length);
      if (value === '' || value.startsWith('-')) return 'option --def requires a file path';
      if (definition !== undefined) return 'definition specified more than once';
      definition = value;
    } else if (arg === '--in') {
      const value = args[index + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return 'option --in requires a file path';
      if (responses !== undefined) return 'responses file specified more than once';
      responses = value;
      index += 1;
    } else if (arg.startsWith('--in=')) {
      const value = arg.slice('--in='.length);
      if (value === '' || value.startsWith('-')) return 'option --in requires a file path';
      if (responses !== undefined) return 'responses file specified more than once';
      responses = value;
    } else if (arg === '--exclude') {
      const value = args[index + 1];
      if (value === undefined) return 'option --exclude requires a comma-separated list of ids';
      const parsed = parseExcludeList(value);
      if (typeof parsed === 'string') return parsed;
      excludes.push(...parsed);
      index += 1;
    } else if (arg.startsWith('--exclude=')) {
      const parsed = parseExcludeList(arg.slice('--exclude='.length));
      if (typeof parsed === 'string') return parsed;
      excludes.push(...parsed);
    } else if (arg.startsWith('-') && arg !== '-') {
      return `unknown option "${arg}"`;
    } else if (definition === undefined) {
      definition = arg;
    } else if (responses === undefined) {
      responses = arg;
    } else {
      return `unexpected argument "${arg}"`;
    }
  }
  if (help) {
    return { definition: definition ?? '', responses: responses ?? '', out, excludes, noMeta, help: true };
  }
  if (definition === undefined) return 'missing <definition>';
  if (responses === undefined) return 'missing <responses.jsonl>';
  return { definition, responses, out, excludes, noMeta, help: false };
}

function formatWarningsStderr(
  warnings: string[],
  totalWarnings: number,
  fatal?: { line: number; reason: string },
): string {
  const lines = warnings.map((warning) => sanitizeText(warning));
  if (totalWarnings > warnings.length) lines.push(`... ${totalWarnings - warnings.length} more warnings`);
  if (fatal !== undefined) lines.push(`line ${fatal.line}: ${sanitizeText(fatal.reason)}`);
  return lines.length > 0 ? `${lines.join('\n')}\n` : '';
}

export async function runExport(args: string[], cwd: string): Promise<RunResult> {
  const parsed = parseExportArgs(args);
  if (typeof parsed === 'string') return usageError(parsed);
  if (parsed.help) return { code: 0, stdout: helpText(), stderr: '' };

  const definitionPath = resolve(cwd, parsed.definition);
  const responsesPath = resolve(cwd, parsed.responses);
  const read = readSourceFile(parsed.definition, definitionPath);
  if (!read.ok) {
    if (read.kind === 'usage') return usageError(read.message);
    return validationFailure(parsed.definition, [read.diagnostic]);
  }
  const outcome = validateSourceSafe(read.source);
  if (outcome.diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    return validationFailure(parsed.definition, outcome.diagnostics);
  }
  const definition = outcome.definition as SurveyDefinition;

  const unknownExclude = findUnknownExcludeId(definition, parsed.excludes);
  if (unknownExclude !== undefined) return usageError(`unknown --exclude id "${unknownExclude}"`);
  const ids = definitionIds(definition);
  const columns = buildColumns(definition, { noMeta: parsed.noMeta, exclude: new Set(parsed.excludes) });
  const expectedHash = await hashDefinition(definition);

  if (parsed.out !== undefined) {
    const outPath = resolve(cwd, parsed.out);
    if (outPath === definitionPath || sameExistingFile(definitionPath, outPath)) {
      return usageError(`refusing to overwrite input file "${parsed.definition}" with --out`);
    }
    if (outPath === responsesPath || sameExistingFile(responsesPath, outPath)) {
      return usageError(`refusing to overwrite input file "${parsed.responses}" with --out`);
    }
  }

  try {
    const stats = statSync(responsesPath);
    if (!stats.isFile()) return usageError(`cannot read file "${parsed.responses}": not a file`);
  } catch (error) {
    return usageError(`cannot read file "${parsed.responses}": ${errorMessage(error)}`);
  }

  let fd: number | undefined;
  try {
    fd = openSync(responsesPath, 'r');
  } catch (error) {
    return usageError(`cannot read file "${parsed.responses}": ${errorMessage(error)}`);
  }

  let writer: AtomicWriter | undefined;
  if (parsed.out !== undefined) {
    try {
      writer = createAtomicWriter(resolve(cwd, parsed.out));
    } catch (error) {
      closeSync(fd);
      return usageError(`cannot write "${parsed.out}": ${errorMessage(error)}`);
    }
  }

  const outputChunks: string[] = [];
  let ioPhase: 'read' | 'write' = 'write';
  const emit = (chunk: string) => {
    if (writer !== undefined) {
      ioPhase = 'write';
      writer.write(chunk);
    } else outputChunks.push(chunk);
    ioPhase = 'read';
  };

  const warnings: string[] = [];
  let totalWarnings = 0;
  const addWarning = (warning: string) => {
    totalWarnings += 1;
    if (warnings.length < MAX_EXPORT_WARNINGS) warnings.push(warning);
  };
  let fatal: { line: number; reason: string } | undefined;
  let ioFailure: { phase: 'read' | 'write'; error: unknown } | undefined;
  try {
    emit(formatCsvRow(columns.map((column) => column.header)));
    for (const result of readJsonLines(fd)) {
      if ('reason' in result) {
        fatal = result;
        break;
      }
      const { line, text } = result;
      const parsedRecord = parseExportRecord(text);
      if (!parsedRecord.ok) {
        fatal = { line, reason: parsedRecord.reason };
        break;
      }
      const { record } = parsedRecord;
      let row: string;
      try {
        for (const warning of recordWarnings(definition, ids, record, expectedHash)) {
          addWarning(`line ${line}: ${warning}`);
        }
        row = formatCsvRow(columns.map((column) => column.value(record)));
      } catch (error) {
        const nested = error instanceof RangeError || /stack|too deep/i.test(errorMessage(error));
        fatal = { line, reason: nested ? 'record nested too deeply' : 'record could not be serialized' };
        break;
      }
      emit(row);
    }
  } catch (error) {
    ioFailure = { phase: ioPhase, error };
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        void 0;
      }
    }
  }

  if (ioFailure !== undefined) {
    if (writer !== undefined) writer.abort();
    if (ioFailure.phase === 'write') {
      return usageError(`cannot write "${parsed.out}": ${errorMessage(ioFailure.error)}`);
    }
    return usageError(`cannot read file "${parsed.responses}": ${errorMessage(ioFailure.error)}`);
  }

  if (fatal !== undefined) {
    if (writer !== undefined) writer.abort();
    return { code: 1, stdout: '', stderr: formatWarningsStderr(warnings, totalWarnings, fatal) };
  }

  if (writer !== undefined) {
    try {
      writer.commit();
    } catch (error) {
      writer.abort();
      return usageError(`cannot write "${parsed.out}": ${errorMessage(error)}`);
    }
    return { code: 0, stdout: '', stderr: formatWarningsStderr(warnings, totalWarnings) };
  }
  return { code: 0, stdout: outputChunks.join(''), stderr: formatWarningsStderr(warnings, totalWarnings) };
}

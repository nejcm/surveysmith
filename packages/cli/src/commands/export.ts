import { hashDefinition, type SurveyDefinition } from '@surveysmith/core';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createAtomicWriter, sameExistingFile, type AtomicWriter } from '../atomic.js';
import {
  buildColumns,
  definitionIds,
  findUnknownExcludeId,
  formatCsvRow,
  MAX_EXPORT_WARNINGS,
  MAX_RESPONSE_LINE_BYTES,
  parseExportRecord,
  recordWarnings,
  type DefinitionIds,
  type ExportColumn,
  type ExportRecord,
} from '../export/export-file.js';
import { errorMessage, formatDiagnostic, sanitizeText, usageError } from '../format.js';
import { helpText } from '../help.js';
import { readSourceFile } from '../source-file.js';
import type { RunResult } from '../types.js';
import { validateSourceSafe } from '../validate/validate-file.js';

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
    } else if (arg === '--out') {
      const value = args[index + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return 'option --out requires a file path';
      out = value;
      index += 1;
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (value === '' || value.startsWith('-')) return 'option --out requires a file path';
      out = value;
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

function validationFailure(displayPath: string, diagnostics: Parameters<typeof formatDiagnostic>[1][]): RunResult {
  const lines = diagnostics.map((diagnostic) => formatDiagnostic(displayPath, diagnostic));
  return { code: 1, stdout: '', stderr: lines.length > 0 ? `${lines.join('\n')}\n` : '' };
}

type LineResult = { ok: true; record: ExportRecord } | { ok: false; reason: string };

function processLine(
  lineBuffer: Buffer,
  lineNumber: number,
  emit: (chunk: string) => void,
  columns: ExportColumn[],
  definition: SurveyDefinition,
  ids: DefinitionIds,
  expectedHash: string,
  addWarning: (warning: string) => void,
  setFatal: (line: number, reason: string) => void,
): boolean {
  if (lineBuffer.length > MAX_RESPONSE_LINE_BYTES) {
    setFatal(lineNumber, `line exceeds ${MAX_RESPONSE_LINE_BYTES} bytes`);
    return false;
  }
  const withoutCr =
    lineBuffer.length > 0 && lineBuffer[lineBuffer.length - 1] === 0x0d
      ? lineBuffer.subarray(0, lineBuffer.length - 1)
      : lineBuffer;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(withoutCr);
  } catch {
    setFatal(lineNumber, 'invalid UTF-8');
    return false;
  }
  const parsed: LineResult = parseExportRecord(text);
  if (!parsed.ok) {
    setFatal(lineNumber, parsed.reason);
    return false;
  }
  let row: string;
  try {
    for (const warning of recordWarnings(definition, ids, parsed.record, expectedHash)) {
      addWarning(`line ${lineNumber}: ${warning}`);
    }
    row = formatCsvRow(columns.map((column) => column.value(parsed.record)));
  } catch (error) {
    const message = errorMessage(error);
    const nested = error instanceof RangeError || /stack|too deep/i.test(message);
    setFatal(lineNumber, nested ? 'record nested too deeply' : 'record could not be serialized');
    return false;
  }
  emit(row);
  return true;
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
  };

  const warnings: string[] = [];
  let totalWarnings = 0;
  const addWarning = (warning: string) => {
    totalWarnings += 1;
    if (warnings.length < MAX_EXPORT_WARNINGS) warnings.push(warning);
  };
  let fatal: { line: number; reason: string } | undefined;
  const setFatal = (line: number, reason: string) => {
    fatal = { line, reason };
  };

  let ioFailure: { phase: 'read' | 'write'; error: unknown } | undefined;
  try {
    emit(formatCsvRow(columns.map((column) => column.header)));
    const chunk = Buffer.allocUnsafe(64 * 1024);
    let pending: Buffer[] = [];
    let pendingBytes = 0;
    let lineNumber = 0;
    let failed = false;

    while (!failed) {
      ioPhase = 'read';
      const bytesRead = readSync(fd, chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      let start = 0;
      while (start < bytesRead) {
        const newlineIndex = chunk.indexOf(0x0a, start);
        const newline = newlineIndex === -1 || newlineIndex >= bytesRead ? -1 : newlineIndex;
        if (newline === -1) {
          const remaining = bytesRead - start;
          if (pendingBytes + remaining > MAX_RESPONSE_LINE_BYTES) {
            lineNumber += 1;
            setFatal(lineNumber, `line exceeds ${MAX_RESPONSE_LINE_BYTES} bytes`);
            failed = true;
          } else {
            pending.push(Buffer.from(chunk.subarray(start, bytesRead)));
            pendingBytes += remaining;
          }
          break;
        }
        const segment = chunk.subarray(start, newline);
        if (pendingBytes + segment.length > MAX_RESPONSE_LINE_BYTES) {
          lineNumber += 1;
          setFatal(lineNumber, `line exceeds ${MAX_RESPONSE_LINE_BYTES} bytes`);
          failed = true;
          break;
        }
        lineNumber += 1;
        let lineBuffer: Buffer;
        if (pending.length === 0) {
          lineBuffer = segment;
        } else {
          pending.push(Buffer.from(segment));
          lineBuffer = Buffer.concat(pending);
          pending = [];
          pendingBytes = 0;
        }
        if (!processLine(lineBuffer, lineNumber, emit, columns, definition, ids, expectedHash, addWarning, setFatal)) {
          failed = true;
          break;
        }
        start = newline + 1;
      }
    }
    if (!failed && pendingBytes > 0) {
      lineNumber += 1;
      const lineBuffer = pending.length === 1 ? (pending[0] as Buffer) : Buffer.concat(pending);
      processLine(lineBuffer, lineNumber, emit, columns, definition, ids, expectedHash, addWarning, setFatal);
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

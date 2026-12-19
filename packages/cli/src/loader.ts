import { isAlias, isMap, isNode, isScalar, isSeq, LineCounter, parseDocument, type Pair, type ParsedNode } from 'yaml';
import type { Diagnostic } from './types.js';

export const MAX_INPUT_BYTES = 1024 * 1024;
export const MAX_ALIAS_COUNT = 100;

export type SourcePosition = { line: number; column: number };

export type SourceMap = {
  positionFor(path: string): SourcePosition;
  duplicateContext(pos: number): { path: string; key?: string };
};

export type BooleanLikeScalar = {
  path: string;
  value: string;
  line: number;
  column: number;
};

export type LoadedSource = {
  ok: true;
  value: unknown;
  sourceMap: SourceMap;
  booleanLikeScalars: BooleanLikeScalar[];
};

export type LoadFailure = {
  ok: false;
  diagnostics: Diagnostic[];
};

export type LoadResult = LoadedSource | LoadFailure;

type RangeEntry = { path: string; start: number; end: number };
type KeyEntry = { mapPath: string; key: string; start: number; end: number };

function escapePointerSegment(segment: string): string {
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

function joinPointer(path: string, segment: string): string {
  return `${path}/${escapePointerSegment(segment)}`;
}

function keyString(keyNode: unknown): string {
  if (isScalar(keyNode)) return String(keyNode.value);
  if (isNode(keyNode) && typeof keyNode.toJSON === 'function') {
    const value = keyNode.toJSON();
    if (value === null || typeof value !== 'object') return String(value);
  }
  return String(keyNode);
}

function nodeRange(node: unknown): [number, number, number] | null {
  if (!node || typeof node !== 'object') return null;
  const range = (node as { range?: [number, number, number] | null }).range;
  return Array.isArray(range) && range.length >= 3 ? range : null;
}

function offsetPosition(lineCounter: LineCounter, offset: number): SourcePosition {
  const position = lineCounter.linePos(offset);
  if (position.line < 1) return { line: 1, column: 1 };
  return { line: position.line, column: Math.max(1, position.col) };
}

function buildSourceMap(contents: ParsedNode | null | undefined, lineCounter: LineCounter): SourceMap {
  const ranges = new Map<string, [number, number, number]>();
  const mapRanges: RangeEntry[] = [];
  const keyEntries: KeyEntry[] = [];
  const stack: { node: unknown; path: string }[] = [];
  if (contents !== null && contents !== undefined) stack.push({ node: contents, path: '' });

  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    const { node, path } = current;
    const range = nodeRange(node);
    if (range && !ranges.has(path)) ranges.set(path, range);
    if (!node || typeof node !== 'object') continue;
    if (isAlias(node)) continue;
    if (isMap(node)) {
      if (range) mapRanges.push({ path, start: range[0], end: range[2] ?? range[1] });
      const items = (node as { items: Pair<unknown, unknown>[] }).items;
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const pair = items[index];
        if (!pair) continue;
        const key = keyString(pair.key);
        const keyPath = joinPointer(path, key);
        const keyRange = nodeRange(pair.key);
        if (keyRange) {
          keyEntries.push({
            mapPath: path,
            key,
            start: keyRange[0],
            end: keyRange[2] ?? keyRange[1],
          });
        }
        if (pair.value !== null && pair.value !== undefined) {
          stack.push({ node: pair.value, path: keyPath });
        } else if (keyRange) {
          ranges.set(keyPath, keyRange);
        }
      }
    } else if (isSeq(node)) {
      const items = (node as { items: unknown[] }).items;
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (item !== null && item !== undefined) {
          stack.push({ node: item, path: joinPointer(path, String(index)) });
        }
      }
    }
  }

  const toPosition = (offset: number): SourcePosition => offsetPosition(lineCounter, offset);

  const positionFor = (path: string): SourcePosition => {
    let candidate = path;
    while (true) {
      const range = ranges.get(candidate);
      if (range) return toPosition(range[0]);
      if (candidate === '') break;
      const slash = candidate.lastIndexOf('/');
      candidate = slash <= 0 ? '' : candidate.slice(0, slash);
    }
    return { line: 1, column: 1 };
  };

  const duplicateContext = (pos: number): { path: string; key?: string } => {
    const keyEntry = keyEntries.find((entry) => pos >= entry.start && pos <= entry.end);
    if (keyEntry) return { path: keyEntry.mapPath, key: keyEntry.key };
    let best: RangeEntry | undefined;
    for (const entry of mapRanges) {
      if (pos < entry.start || pos > entry.end) continue;
      if (!best || entry.end - entry.start < best.end - best.start) best = entry;
    }
    return { path: best?.path ?? '' };
  };

  return { positionFor, duplicateContext };
}

const YAML_1_1_BOOLEAN = /^(?:yes|no|on|off|y|n)$/i;

function booleanLikeValue(node: unknown): string | undefined {
  if (!isScalar(node)) return undefined;
  const scalar = node as { type?: string; tag?: string; value?: unknown };
  if (scalar.type !== 'PLAIN' || scalar.tag !== undefined || typeof scalar.value !== 'string') return undefined;
  return YAML_1_1_BOOLEAN.test(scalar.value) ? scalar.value : undefined;
}

function collectBooleanLikeScalars(
  contents: ParsedNode | null | undefined,
  lineCounter: LineCounter,
): BooleanLikeScalar[] {
  const found: BooleanLikeScalar[] = [];
  const pushScalar = (node: unknown, path: string) => {
    const value = booleanLikeValue(node);
    if (value === undefined) return;
    const range = nodeRange(node);
    const position = range ? offsetPosition(lineCounter, range[0]) : { line: 1, column: 1 };
    found.push({ path, value, line: position.line, column: position.column });
  };
  const stack: { node: unknown; path: string }[] = [];
  if (contents !== null && contents !== undefined) stack.push({ node: contents, path: '' });
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    const { node, path } = current;
    if (!node || typeof node !== 'object') continue;
    if (isAlias(node)) continue;
    if (isScalar(node)) {
      pushScalar(node, path);
      continue;
    }
    if (isMap(node)) {
      const items = (node as { items: Pair<unknown, unknown>[] }).items;
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const pair = items[index];
        if (!pair) continue;
        pushScalar(pair.key, joinPointer(path, keyString(pair.key)));
        const value = pair.value;
        if (value !== null && value !== undefined) {
          stack.push({ node: value, path: joinPointer(path, keyString(pair.key)) });
        }
      }
    } else if (isSeq(node)) {
      const items = (node as { items: unknown[] }).items;
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const item = items[index];
        if (item !== null && item !== undefined) {
          stack.push({ node: item, path: joinPointer(path, String(index)) });
        }
      }
    }
  }
  return found;
}

function parseErrorDiagnostic(message: string, position: SourcePosition): Diagnostic {
  return {
    code: 'schema/parse-error',
    severity: 'error',
    path: '',
    line: position.line,
    column: position.column,
    message,
    hint: 'Fix syntax at line/column shown',
  };
}

function cleanParserMessage(message: string): string {
  if (/maximum call stack size exceeded/i.test(message)) return 'Input is nested too deeply.';
  const firstLine = message.split('\n')[0] ?? message;
  return firstLine
    .replace(/ at line \d+, column \d+:?$/, '')
    .replace(/:$/, '')
    .trim();
}

export function sizeLimitDiagnostic(bytes: number): Diagnostic {
  return {
    code: 'schema/parse-error',
    severity: 'error',
    path: '',
    line: 1,
    column: 1,
    message: `Input is ${bytes} bytes; the maximum supported size is ${MAX_INPUT_BYTES} bytes.`,
    hint: `Reduce the file to at most ${MAX_INPUT_BYTES} bytes`,
  };
}

export function loadSource(source: string): LoadResult {
  const bytes = new TextEncoder().encode(source).byteLength;
  if (bytes > MAX_INPUT_BYTES) return { ok: false, diagnostics: [sizeLimitDiagnostic(bytes)] };

  const lineCounter = new LineCounter();
  let doc;
  try {
    doc = parseDocument(source, {
      schema: 'core',
      version: '1.2',
      uniqueKeys: true,
      lineCounter,
      prettyErrors: true,
      merge: false,
      strict: true,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, diagnostics: [parseErrorDiagnostic(cleanParserMessage(message), { line: 1, column: 1 })] };
  }

  const sourceMap = buildSourceMap(doc.contents, lineCounter);
  const errors = doc.errors ?? [];
  if (errors.length > 0) {
    const diagnostics: Diagnostic[] = errors.map(
      (error: { code?: string; message: string; pos?: [number, number] }) => {
        const offset = error.pos && error.pos[0] >= 0 ? error.pos[0] : 0;
        const position = {
          line: Math.max(1, lineCounter.linePos(offset).line),
          column: Math.max(1, lineCounter.linePos(offset).col),
        };
        if (error.code === 'DUPLICATE_KEY') {
          const context = sourceMap.duplicateContext(offset);
          const keyText = context.key === undefined ? '' : ` "${context.key}"`;
          return {
            code: 'schema/duplicate-key',
            severity: 'error' as const,
            path: context.path,
            line: position.line,
            column: position.column,
            message: `Duplicate key${keyText}.`,
            hint:
              context.key === undefined
                ? 'Remove the duplicate entry'
                : `Remove one of the duplicate "${context.key}" entries`,
          };
        }
        return parseErrorDiagnostic(cleanParserMessage(error.message), position);
      },
    );
    return { ok: false, diagnostics };
  }

  if (doc.contents === null || doc.contents === undefined) {
    return {
      ok: false,
      diagnostics: [parseErrorDiagnostic('Document is empty.', { line: 1, column: 1 })],
    };
  }

  let value: unknown;
  try {
    value = doc.toJS({ maxAliasCount: MAX_ALIAS_COUNT });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/alias count/i.test(message)) {
      return {
        ok: false,
        diagnostics: [
          {
            code: 'schema/parse-error',
            severity: 'error',
            path: '',
            line: 1,
            column: 1,
            message: `YAML alias expansion exceeds the maximum of ${MAX_ALIAS_COUNT}.`,
            hint: 'Reduce alias usage or inline the repeated values',
          },
        ],
      };
    }
    return { ok: false, diagnostics: [parseErrorDiagnostic(cleanParserMessage(message), { line: 1, column: 1 })] };
  }

  return {
    ok: true,
    value,
    sourceMap,
    booleanLikeScalars: collectBooleanLikeScalars(doc.contents, lineCounter),
  };
}

import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAtomicWriter, sameExistingFile, writeFileAtomic } from '../src/atomic';
import { MAX_RESPONSE_LINE_BYTES } from '../src/export/export-file';
import { readJsonLines } from '../src/export/jsonl-reader';

let dir: string;
let file: string;

beforeEach(() => {
  dir = fs.mkdtempSync(join(tmpdir(), 'surveysmith-io-'));
  file = join(dir, 'data');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('atomic writes', () => {
  test('a write failure preserves the destination and removes the temporary file', () => {
    fs.writeFileSync(file, 'original');
    const write = spyOn(fs, 'writeSync').mockImplementationOnce(() => {
      throw new Error('disk full');
    });
    try {
      expect(() => writeFileAtomic(file, 'replacement')).toThrow('disk full');
    } finally {
      write.mockRestore();
    }
    expect(fs.readFileSync(file, 'utf8')).toBe('original');
    expect(fs.readdirSync(dir)).toEqual(['data']);
  });

  test('a failed commit cleans up even before the caller aborts', () => {
    fs.mkdirSync(file);
    const writer = createAtomicWriter(file);
    writer.write('data');
    expect(() => writer.commit()).toThrow();
    expect(fs.readdirSync(dir)).toEqual(['data']);
    expect(fs.statSync(file).isDirectory()).toBe(true);
    writer.abort();
    expect(() => writer.write('more')).toThrow('Writer is closed.');
  });

  test('sameExistingFile distinguishes hard links, copies and missing paths', () => {
    const link = join(dir, 'link');
    const copy = join(dir, 'copy');
    fs.writeFileSync(file, 'data');
    fs.linkSync(file, link);
    expect(sameExistingFile(file, link)).toBe(true);
    expect(sameExistingFile(file, copy)).toBe(false);
    fs.copyFileSync(file, copy);
    expect(sameExistingFile(file, copy)).toBe(false);
  });
});

function read(input: string | Buffer) {
  fs.writeFileSync(file, input);
  const fd = fs.openSync(file, 'r');
  try {
    return [...readJsonLines(fd)];
  } finally {
    fs.closeSync(fd);
  }
}

describe('JSONL reader', () => {
  const chunk = 64 * 1024;

  test('decodes a multibyte character split across chunks', () => {
    const text = 'a'.repeat(chunk - 1) + '€b';
    expect(read(text + '\n')).toEqual([{ line: 1, text }]);
  });

  test('recognizes CRLF split across chunks', () => {
    const text = 'a'.repeat(chunk - 1);
    expect(read(text + '\r\nb\r\n')).toEqual([
      { line: 1, text },
      { line: 2, text: 'b' },
    ]);
  });

  test('enforces the byte limit before stripping CR and stops at the first failure', () => {
    const text = 'a'.repeat(MAX_RESPONSE_LINE_BYTES);
    expect(read(text + '\n')).toEqual([{ line: 1, text }]);
    expect(read(text + '\r\nb')).toEqual([{ line: 1, reason: `line exceeds ${MAX_RESPONSE_LINE_BYTES} bytes` }]);
  });

  test('reports invalid UTF-8 with the line number', () => {
    expect(read(Buffer.from([97, 10, 255, 10, 98]))).toEqual([
      { line: 1, text: 'a' },
      { line: 2, reason: 'invalid UTF-8' },
    ]);
  });

  test('emits the last line without a trailing newline', () => {
    expect(read('a\nb')).toEqual([
      { line: 1, text: 'a' },
      { line: 2, text: 'b' },
    ]);
  });
});

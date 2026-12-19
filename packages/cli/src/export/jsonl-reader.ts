import { readSync } from 'node:fs';
import { MAX_RESPONSE_LINE_BYTES } from './export-file.js';

type JsonLine = { line: number; text: string } | { line: number; reason: string };

function decodeLine(bytes: Buffer, line: number): JsonLine {
  const content = bytes.at(-1) === 0x0d ? bytes.subarray(0, -1) : bytes;
  try {
    return { line, text: new TextDecoder('utf-8', { fatal: true }).decode(content) };
  } catch {
    return { line, reason: 'invalid UTF-8' };
  }
}

export function* readJsonLines(fd: number): Generator<JsonLine> {
  const chunk = Buffer.allocUnsafe(64 * 1024);
  const pending: Buffer[] = [];
  let pendingBytes = 0;
  let line = 1;
  for (;;) {
    const bytesRead = readSync(fd, chunk, 0, chunk.length, null);
    if (bytesRead === 0) break;
    const data = chunk.subarray(0, bytesRead);
    let start = 0;
    while (start < data.length) {
      const newline = data.indexOf(0x0a, start);
      const segment = data.subarray(start, newline === -1 ? data.length : newline);
      if (pendingBytes + segment.length > MAX_RESPONSE_LINE_BYTES) {
        yield { line, reason: `line exceeds ${MAX_RESPONSE_LINE_BYTES} bytes` };
        return;
      }
      if (newline === -1) {
        pending.push(Buffer.from(segment));
        pendingBytes += segment.length;
        break;
      }
      const bytes = pending.length === 0 ? segment : Buffer.concat([...pending, segment]);
      const result = decodeLine(bytes, line);
      yield result;
      if ('reason' in result) return;
      pending.length = 0;
      pendingBytes = 0;
      line += 1;
      start = newline + 1;
    }
  }
  if (pendingBytes > 0) yield decodeLine(Buffer.concat(pending), line);
}

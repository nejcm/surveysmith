import { randomBytes } from 'node:crypto';
import { closeSync, openSync, renameSync, statSync, unlinkSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';

export function sameExistingFile(leftPath: string, rightPath: string): boolean {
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

export type AtomicWriter = {
  write(chunk: string): void;
  commit(): void;
  abort(): void;
};

export function createAtomicWriter(outputPath: string): AtomicWriter {
  const tempPath = join(dirname(outputPath), `.surveysmith-${process.pid}-${randomBytes(6).toString('hex')}.tmp`);
  let fd: number | undefined = openSync(tempPath, 'wx');
  let cleaned = false;
  const cleanup = () => {
    if (fd !== undefined) {
      try {
        closeSync(fd);
      } catch {
        void 0;
      }
      fd = undefined;
    }
    if (!cleaned) {
      try {
        unlinkSync(tempPath);
      } catch {
        void 0;
      }
      cleaned = true;
    }
  };
  return {
    write(chunk: string) {
      if (fd === undefined) throw new Error('Writer is closed.');
      const buffer = Buffer.from(chunk, 'utf8');
      let offset = 0;
      while (offset < buffer.length) {
        offset += writeSync(fd, buffer, offset, buffer.length - offset, null);
      }
    },
    commit() {
      if (fd === undefined) throw new Error('Writer is closed.');
      try {
        closeSync(fd);
        fd = undefined;
        renameSync(tempPath, outputPath);
        cleaned = true;
      } catch (error) {
        cleanup();
        throw error;
      }
    },
    abort() {
      cleanup();
    },
  };
}

export function writeFileAtomic(outputPath: string, content: string): void {
  const writer = createAtomicWriter(outputPath);
  try {
    writer.write(content);
    writer.commit();
  } catch (error) {
    writer.abort();
    throw error;
  }
}

import { Database } from 'bun:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { D1Database } from '../src/env';

type Statement = { sql: string; values: unknown[]; bind(...values: unknown[]): Statement };

function statement(sql: string, values: unknown[] = []): Statement {
  return { sql, values, bind: (...next) => statement(sql, next) };
}

export function createTestD1(): { db: D1Database; sqlite: Database } {
  const sqlite = new Database(':memory:', { strict: true });
  const migrations = join(import.meta.dir, '../migrations');
  for (const file of readdirSync(migrations).toSorted()) sqlite.exec(readFileSync(join(migrations, file), 'utf8'));
  const db = {
    prepare: (sql: string) => statement(sql),
    async batch(statements: Statement[]) {
      return sqlite.transaction(() =>
        statements.map((item) => ({ results: sqlite.query(item.sql).all(...(item.values as never[])) })),
      )();
    },
  } as unknown as D1Database;
  return { db, sqlite };
}

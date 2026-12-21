import type { SubmissionLimitStore } from '@nejcm/surveysmith-server';
import type { D1Database } from './env';

const CONSUME_SQL = `INSERT INTO submission_limits (key, window_start, count) VALUES (?1, ?2, 1)
ON CONFLICT (key) DO UPDATE SET count = count + 1 WHERE count < ?3
RETURNING count`;

export function createD1SubmissionLimitStore(db: D1Database): SubmissionLimitStore {
  return {
    async consume({ key, max, windowSeconds, nowSeconds }) {
      const statements = [];
      if (windowSeconds !== undefined) {
        statements.push(
          db.prepare('DELETE FROM submission_limits WHERE window_start <= ?').bind(nowSeconds - windowSeconds),
        );
      }
      statements.push(db.prepare(CONSUME_SQL).bind(key, windowSeconds === undefined ? 0 : nowSeconds, max));
      const results = await db.batch(statements);
      return (results.at(-1)?.results?.length ?? 0) > 0;
    },
  };
}

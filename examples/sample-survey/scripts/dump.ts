import { writeFile } from 'node:fs/promises';
import { queryD1 } from './wrangler';

const QUERY =
  'SELECT id, survey_id, definition_hash, outcome, duration_seconds, answers, hidden, meta FROM responses ORDER BY rowid';

export type ResponseRow = {
  id: string;
  survey_id: string;
  definition_hash: string;
  outcome: string;
  duration_seconds: number;
  answers: string;
  hidden: string;
  meta: string;
};

export function responseRecord(row: ResponseRow): Record<string, unknown> {
  const meta = JSON.parse(row.meta) as Record<string, unknown>;
  meta.outcome = row.outcome;
  return {
    id: row.id,
    schemaVersion: 1,
    surveyId: row.survey_id,
    definitionHash: row.definition_hash,
    durationSeconds: row.duration_seconds,
    answers: JSON.parse(row.answers),
    hidden: JSON.parse(row.hidden),
    meta,
  };
}

export function toJsonLines(rows: readonly ResponseRow[]): string {
  if (rows.length === 0) return '';
  return `${rows.map((row) => JSON.stringify(responseRecord(row))).join('\n')}\n`;
}

type DumpOptions = { out?: string; persistTo?: string };

function parseArgs(args: readonly string[]): DumpOptions | string {
  const options: DumpOptions = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === undefined) continue;
    if (arg === '--out' || arg === '--persist-to') {
      const value = args[index + 1];
      if (value === undefined || value === '' || value.startsWith('-')) return `${arg} requires a value`;
      if (arg === '--out') options.out = value;
      else options.persistTo = value;
      index += 1;
    } else if (arg.startsWith('--out=')) {
      const value = arg.slice('--out='.length);
      if (value === '') return '--out requires a value';
      options.out = value;
    } else if (arg.startsWith('--persist-to=')) {
      const value = arg.slice('--persist-to='.length);
      if (value === '') return '--persist-to requires a value';
      options.persistTo = value;
    } else {
      return `unknown argument "${arg}"`;
    }
  }
  return options;
}

if (import.meta.main) {
  const parsed = parseArgs(Bun.argv.slice(2));
  if (typeof parsed === 'string') {
    console.error(`usage: bun scripts/dump.ts [--out responses.jsonl] [--persist-to <dir>]\n${parsed}`);
    process.exit(2);
  }
  try {
    const lines = toJsonLines(queryD1<ResponseRow>(QUERY, { persistTo: parsed.persistTo }));
    if (parsed.out !== undefined) await writeFile(parsed.out, lines);
    else process.stdout.write(lines);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

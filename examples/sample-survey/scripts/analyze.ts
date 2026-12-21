import { readFile } from 'node:fs/promises';
import type { Question, SurveyDefinition } from '@nejcm/surveysmith-core';

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[index + 1] === '\n') index += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (quoted) throw new Error('unterminated quoted CSV field');
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function localizedText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  if (typeof record.en === 'string') return record.en;
  const first = Object.values(record).find((entry): entry is string => typeof entry === 'string');
  return first ?? '';
}

function questionColumns(question: Question): string[] {
  switch (question.type) {
    case 'info':
      return [];
    case 'single':
      return question.other === true ? [question.id, `${question.id}.other`] : [question.id];
    case 'multi':
      return [
        ...question.options.map((option) => `${question.id}.${option.value}`),
        ...(question.other === true ? [`${question.id}.other`] : []),
      ];
    case 'grid':
      return question.rows.map((row) => `${question.id}.${row.value}`);
    default:
      return [question.id];
  }
}

function countValues(records: Record<string, string>[], column: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const record of records) {
    const value = record[column] ?? '';
    if (value === '') continue;
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return counts;
}

function countMultiValues(records: Record<string, string>[], column: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const record of records) {
    const raw = record[column] ?? '';
    if (raw === '') continue;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) continue;
      for (const value of parsed) {
        if (typeof value !== 'string') continue;
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    } catch {
      continue;
    }
  }
  return counts;
}

function formatOptionCounts(values: Array<{ value: string; label: string }>, counts: Map<string, number>): string {
  const parts = values.map(({ value, label }) => `${label}=${counts.get(value) ?? 0}`);
  return parts.length > 0 ? parts.join(', ') : 'no options';
}

export function analyze(definition: SurveyDefinition, csvText: string): string {
  const rows = parseCsv(csvText);
  const header = rows[0];
  if (header === undefined) throw new Error('CSV is empty');
  const columns = new Set(header);
  if (!columns.has('outcome')) throw new Error('CSV is missing the outcome column');
  for (const section of definition.sections) {
    for (const question of section.questions) {
      for (const column of questionColumns(question)) {
        if (!columns.has(column)) throw new Error(`CSV is missing column ${column}`);
      }
    }
  }
  const records = rows.slice(1).map((row) => {
    const record = Object.create(null) as Record<string, string>;
    header.forEach((name, index) => {
      record[name] = row[index] ?? '';
    });
    return record;
  });

  const lines: string[] = [];
  lines.push(`${localizedText(definition.title)} (${definition.id})`);
  lines.push(`Responses: ${records.length}`);
  const outcomes = countValues(records, 'outcome');
  lines.push(
    `Outcomes: ${[...outcomes.entries()].map(([outcome, count]) => `${outcome}=${count}`).join(', ') || 'none'}`,
  );
  let durationTotal = 0;
  let durationCount = 0;
  for (const record of records) {
    const raw = record.duration_seconds ?? '';
    if (raw === '') continue;
    const duration = Number(raw);
    if (Number.isFinite(duration)) {
      durationTotal += duration;
      durationCount += 1;
    }
  }
  const average = durationCount === 0 ? 0 : durationTotal / durationCount;
  lines.push(`Average duration: ${average.toFixed(1)} s`);
  lines.push('');

  for (const section of definition.sections) {
    for (const question of section.questions) {
      if (question.type === 'info') continue;
      const title = localizedText(question.title);
      if (question.type === 'single' || question.type === 'dropdown') {
        const counts = countValues(records, question.id);
        const options = question.options.map((option) => ({
          value: option.value,
          label: localizedText(option.label),
        }));
        if (question.type === 'single' && question.other === true) {
          const other = records.filter((record) => (record[`${question.id}.other`] ?? '') !== '').length;
          lines.push(
            `${title} (${question.id}): ${formatOptionCounts(options, counts)}; other selected=${counts.get('other') ?? 0}, other written=${other}`,
          );
        } else {
          lines.push(`${title} (${question.id}): ${formatOptionCounts(options, counts)}`);
        }
      } else if (question.type === 'multi') {
        const parts = question.options.map((option) => {
          const count = records.filter((record) => record[`${question.id}.${option.value}`] === '1').length;
          return `${localizedText(option.label)}=${count}`;
        });
        if (question.other === true) {
          const other = records.filter((record) => (record[`${question.id}.other`] ?? '') !== '').length;
          parts.push(`other written=${other}`);
        }
        lines.push(`${title} (${question.id}): ${parts.join(', ')}`);
      } else if (question.type === 'grid') {
        const rowParts = question.rows.map((row) => {
          const column = `${question.id}.${row.value}`;
          const counts = question.mode === 'multi' ? countMultiValues(records, column) : countValues(records, column);
          const cells = question.columns
            .map((option) => `${localizedText(option.label)}=${counts.get(option.value) ?? 0}`)
            .join('/');
          return `${localizedText(row.label)}[${cells}]`;
        });
        lines.push(`${title} (${question.id}): ${rowParts.join('; ')}`);
      } else if (question.type === 'agree') {
        const counts = countValues(records, question.id);
        const values = ['1', '2', '3', '4', '5'].map((value) => `${value}=${counts.get(value) ?? 0}`);
        if (question.naOption !== undefined)
          values.push(`${localizedText(question.naOption.label)}=${counts.get('na') ?? 0}`);
        lines.push(`${title} (${question.id}): ${values.join(', ')}`);
      } else {
        const answered = records.filter((record) => (record[question.id] ?? '') !== '').length;
        lines.push(`${title} (${question.id}): answered=${answered}`);
      }
    }
  }

  for (const field of definition.hidden ?? []) {
    const counts = countValues(records, `hidden.${field.id}`);
    const values =
      field.values === undefined
        ? [...counts.entries()].map(([value, count]) => `${value}=${count}`)
        : field.values.map((value) => `${value}=${counts.get(value) ?? 0}`);
    lines.push(`hidden.${field.id}: ${values.join(', ') || 'none'}`);
  }
  return `${lines.join('\n')}\n`;
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  if (args.length !== 2) {
    console.error('usage: bun scripts/analyze.ts <survey.json> <responses.csv>');
    process.exit(2);
  }
  const [definitionPath, csvPath] = args as [string, string];
  try {
    const definition = JSON.parse(await readFile(definitionPath, 'utf8')) as SurveyDefinition;
    const csvText = await readFile(csvPath, 'utf8');
    process.stdout.write(analyze(definition, csvText));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

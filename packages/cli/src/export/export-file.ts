import type { SurveyDefinition } from '@nejcm/surveysmith-core';

export const MAX_RESPONSE_LINE_BYTES = 1024 * 1024;
export const MAX_EXPORT_WARNINGS = 100;
const MAX_RECORD_DEPTH = 4096;

export type ExportRecord = {
  id?: unknown;
  submittedAt?: unknown;
  durationSeconds?: unknown;
  surveyId?: unknown;
  definitionHash: string;
  answers: Record<string, unknown>;
  hidden?: Record<string, unknown>;
  meta: Record<string, unknown>;
};

export type ExportColumn = {
  header: string;
  value(record: ExportRecord): string;
};

type MetaColumnSpec = {
  header: string;
  field: string;
  aliases: string[];
  value(record: ExportRecord, excludedDefinitionIds: ReadonlySet<string>): string;
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function formatValue(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  const text = JSON.stringify(value);
  return text ?? '';
}

function compactJson(value: unknown): string {
  return JSON.stringify(value ?? {}) ?? '';
}

function otherText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isExcludedKey(key: string, excludedDefinitionIds: ReadonlySet<string>): boolean {
  if (excludedDefinitionIds.size === 0) return false;
  if (excludedDefinitionIds.has(key)) return true;
  if (key.startsWith('hidden.') && excludedDefinitionIds.has(key.slice('hidden.'.length))) return true;
  const dot = key.indexOf('.');
  return dot > 0 && excludedDefinitionIds.has(key.slice(0, dot));
}

function scrubPrefilled(value: unknown, excludedDefinitionIds: ReadonlySet<string>): unknown {
  if (excludedDefinitionIds.size === 0) return value ?? {};
  if (!isPlainObject(value)) return {};
  const copy: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value)) {
    if (isExcludedKey(key, excludedDefinitionIds)) continue;
    copy[key] = value[key];
  }
  return copy;
}

function scrubClient(value: unknown, excludedDefinitionIds: ReadonlySet<string>): unknown {
  if (excludedDefinitionIds.size === 0) return value ?? {};
  if (Array.isArray(value)) return value.map((item) => scrubClient(item, excludedDefinitionIds));
  if (!isPlainObject(value)) return value;
  const copy: Record<string, unknown> = Object.create(null);
  for (const key of Object.keys(value)) {
    if (isExcludedKey(key, excludedDefinitionIds)) continue;
    copy[key] = scrubClient(value[key], excludedDefinitionIds);
  }
  return copy;
}

const META_COLUMN_SPECS: MetaColumnSpec[] = [
  {
    header: 'response_id',
    field: 'id',
    aliases: ['response_id', 'id'],
    value: (record) => formatValue(record.id),
  },
  {
    header: 'submitted_at',
    field: 'submittedAt',
    aliases: ['submitted_at', 'submittedAt'],
    value: (record) => formatValue(record.submittedAt),
  },
  {
    header: 'duration_seconds',
    field: 'durationSeconds',
    aliases: ['duration_seconds', 'durationSeconds'],
    value: (record) => formatValue(record.durationSeconds),
  },
  {
    header: 'survey_id',
    field: 'surveyId',
    aliases: ['survey_id', 'surveyId'],
    value: (record) => formatValue(record.surveyId),
  },
  {
    header: 'definition_hash',
    field: 'definitionHash',
    aliases: ['definition_hash', 'definitionHash'],
    value: (record) => formatValue(record.definitionHash),
  },
  {
    header: 'outcome',
    field: 'outcome',
    aliases: ['outcome'],
    value: (record) => formatValue(record.meta.outcome),
  },
  {
    header: 'prefilled',
    field: 'prefilled',
    aliases: ['prefilled'],
    value: (record, excludedDefinitionIds) => compactJson(scrubPrefilled(record.meta.prefilled, excludedDefinitionIds)),
  },
  {
    header: 'client',
    field: 'client',
    aliases: ['client'],
    value: (record, excludedDefinitionIds) => compactJson(scrubClient(record.meta.client, excludedDefinitionIds)),
  },
];

export type DefinitionIds = {
  questionIds: Set<string>;
  hiddenIds: Set<string>;
  answerKeys: Set<string>;
};

export function definitionIds(definition: SurveyDefinition): DefinitionIds {
  const questionIds = new Set<string>();
  const hiddenIds = new Set<string>();
  const answerKeys = new Set<string>();
  for (const section of definition.sections) {
    for (const question of section.questions) {
      questionIds.add(question.id);
      if (question.type === 'info') continue;
      answerKeys.add(question.id);
      if ((question.type === 'single' || question.type === 'multi') && question.other === true) {
        answerKeys.add(`${question.id}.other`);
      }
    }
  }
  for (const hidden of definition.hidden ?? []) hiddenIds.add(hidden.id);
  return { questionIds, hiddenIds, answerKeys };
}

export function findUnknownExcludeId(definition: SurveyDefinition, excludeIds: string[]): string | undefined {
  const ids = definitionIds(definition);
  const metaTokens = new Set(META_COLUMN_SPECS.flatMap((spec) => [spec.header, spec.field]));
  for (const id of excludeIds) {
    if (!ids.questionIds.has(id) && !ids.hiddenIds.has(id) && !metaTokens.has(id)) return id;
  }
  return undefined;
}

export function buildColumns(
  definition: SurveyDefinition,
  options: { noMeta: boolean; exclude: ReadonlySet<string> },
): ExportColumn[] {
  const ids = definitionIds(definition);
  const excludedDefinitionIds = new Set<string>();
  for (const token of options.exclude) {
    if (ids.questionIds.has(token) || ids.hiddenIds.has(token)) excludedDefinitionIds.add(token);
  }
  const columns: ExportColumn[] = [];
  const add = (header: string, value: (record: ExportRecord) => string) => {
    columns.push({ header, value });
  };
  const addOther = (questionId: string) => {
    add(`${questionId}.other`, (record) => otherText(record.answers[`${questionId}.other`]));
  };

  if (!options.noMeta) {
    for (const spec of META_COLUMN_SPECS) {
      const excluded = spec.aliases.some(
        (alias) => options.exclude.has(alias) && !ids.questionIds.has(alias) && !ids.hiddenIds.has(alias),
      );
      if (!excluded) add(spec.header, (record) => spec.value(record, excludedDefinitionIds));
    }
  }

  for (const section of definition.sections) {
    for (const question of section.questions) {
      if (question.type === 'info' || options.exclude.has(question.id)) continue;
      switch (question.type) {
        case 'single': {
          add(question.id, (record) => formatValue(record.answers[question.id]));
          if (question.other === true) addOther(question.id);
          break;
        }
        case 'dropdown': {
          add(question.id, (record) => formatValue(record.answers[question.id]));
          break;
        }
        case 'multi': {
          for (const option of question.options) {
            add(`${question.id}.${option.value}`, (record) => {
              const answer = record.answers[question.id];
              return Array.isArray(answer) && answer.includes(option.value) ? '1' : '0';
            });
          }
          if (question.other === true) addOther(question.id);
          break;
        }
        case 'grid': {
          for (const row of question.rows) {
            if (question.mode === 'single') {
              add(`${question.id}.${row.value}`, (record) => {
                const answer = record.answers[question.id];
                if (!isPlainObject(answer)) return '';
                const value = answer[row.value];
                return typeof value === 'string' ? value : '';
              });
            } else {
              add(`${question.id}.${row.value}`, (record) => {
                const answer = record.answers[question.id];
                if (!isPlainObject(answer)) return '';
                const rowAnswer = answer[row.value];
                if (!Array.isArray(rowAnswer)) return '';
                const selected = question.columns
                  .map((column) => column.value)
                  .filter((value) => rowAnswer.includes(value));
                return selected.length === 0 ? '' : JSON.stringify(selected);
              });
            }
          }
          break;
        }
        case 'agree':
        case 'number':
        case 'nps':
        case 'rating':
        case 'slider':
        case 'text':
        case 'longtext':
        case 'date': {
          add(question.id, (record) => formatValue(record.answers[question.id]));
          break;
        }
        case 'boolean': {
          add(question.id, (record) => {
            const value = record.answers[question.id];
            if (typeof value !== 'boolean') return '';
            return value ? 'true' : 'false';
          });
          break;
        }
        case 'ranking': {
          add(question.id, (record) => {
            const value = record.answers[question.id];
            if (!Array.isArray(value) || value.length === 0) return '';
            return JSON.stringify(value);
          });
          break;
        }
        default:
          question satisfies never;
      }
    }
  }

  for (const hidden of definition.hidden ?? []) {
    if (options.exclude.has(hidden.id)) continue;
    add(`hidden.${hidden.id}`, (record) => {
      if (!isPlainObject(record.hidden)) return '';
      return formatValue(record.hidden[hidden.id]);
    });
  }

  return columns;
}

function exceedsRecordDepth(value: unknown): boolean {
  const stack: { value: unknown; depth: number }[] = [{ value, depth: 0 }];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) break;
    if (current.depth > MAX_RECORD_DEPTH) return true;
    const { value: item, depth } = current;
    if (Array.isArray(item)) {
      for (const child of item) stack.push({ value: child, depth: depth + 1 });
    } else if (isPlainObject(item)) {
      for (const key of Object.keys(item)) stack.push({ value: item[key], depth: depth + 1 });
    }
  }
  return false;
}

export function parseExportRecord(text: string): { ok: true; record: ExportRecord } | { ok: false; reason: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (error instanceof RangeError) return { ok: false, reason: 'record nested too deeply' };
    return { ok: false, reason: 'invalid JSON' };
  }
  if (!isPlainObject(parsed)) return { ok: false, reason: 'expected a JSON object' };
  if (exceedsRecordDepth(parsed)) return { ok: false, reason: 'record nested too deeply' };
  if (!isPlainObject(parsed.answers)) return { ok: false, reason: 'missing object "answers"' };
  if (!isPlainObject(parsed.meta)) return { ok: false, reason: 'missing object "meta"' };
  if (typeof parsed.definitionHash !== 'string') return { ok: false, reason: 'missing string "definitionHash"' };
  if (parsed.hidden !== undefined && !isPlainObject(parsed.hidden)) {
    return { ok: false, reason: '"hidden" must be an object' };
  }
  return {
    ok: true,
    record: {
      id: parsed.id,
      submittedAt: parsed.submittedAt,
      durationSeconds: parsed.durationSeconds,
      surveyId: parsed.surveyId,
      definitionHash: parsed.definitionHash,
      answers: parsed.answers,
      hidden: parsed.hidden,
      meta: parsed.meta,
    },
  };
}

export function recordWarnings(
  definition: SurveyDefinition,
  ids: DefinitionIds,
  record: ExportRecord,
  expectedHash: string,
): string[] {
  const warnings: string[] = [];
  if (record.definitionHash !== expectedHash) warnings.push('definitionHash does not match the definition');
  if (record.surveyId !== definition.id) {
    warnings.push(
      record.surveyId === undefined
        ? `surveyId is missing; expected "${definition.id}"`
        : `surveyId does not match "${definition.id}"`,
    );
  }
  const unknownAnswers = Object.keys(record.answers)
    .filter((key) => !ids.answerKeys.has(key))
    .toSorted();
  for (const key of unknownAnswers) warnings.push(`unknown answer id "${key}"`);
  if (isPlainObject(record.hidden)) {
    const unknownHidden = Object.keys(record.hidden)
      .filter((key) => !ids.hiddenIds.has(key))
      .toSorted();
    for (const key of unknownHidden) warnings.push(`unknown hidden id "${key}"`);
  }
  return warnings;
}

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

function formatCsvCell(value: string): string {
  let cell = value;
  if (cell.length > 0 && FORMULA_PREFIX.test(cell)) cell = `'${cell}`;
  if (/[",\r\n]/.test(cell)) cell = `"${cell.replaceAll('"', '""')}"`;
  return cell;
}

export function formatCsvRow(cells: string[]): string {
  return `${cells.map(formatCsvCell).join(',')}\n`;
}

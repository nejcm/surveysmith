import type { QuestionGrid } from '../types.generated.js';

export function mergeGridRowAnswer(
  question: QuestionGrid,
  current: unknown,
  rowValue: string,
  columnValue: string,
  checked?: boolean,
): Record<string, unknown> {
  const declaredRows = new Set(question.rows.map((row) => row.value));
  const next: Record<string, unknown> = {};
  if (typeof current === 'object' && current !== null && !Array.isArray(current)) {
    for (const key of Object.keys(current)) {
      if (declaredRows.has(key)) {
        next[key] = (current as Record<string, unknown>)[key];
      }
    }
  }
  if (declaredRows.has(rowValue)) {
    if (question.mode === 'single') {
      next[rowValue] = columnValue;
    } else {
      const currentRow = next[rowValue];
      const selected = new Set<unknown>(Array.isArray(currentRow) ? currentRow : []);
      const include = checked ?? !selected.has(columnValue);
      if (include) selected.add(columnValue);
      else selected.delete(columnValue);
      const values = question.columns.map((column) => column.value).filter((value) => selected.has(value));
      if (values.length > 0) next[rowValue] = values;
      else delete next[rowValue];
    }
  }
  for (const key of Object.keys(next)) {
    const value = next[key];
    if (Array.isArray(value) && value.length === 0) delete next[key];
  }
  return next;
}

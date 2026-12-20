import type { LocalizedText, QuestionRanking } from '../types.generated.js';

export type RankingMoveDirection = 'up' | 'down';

export type RankingMoveResult = {
  values: string[];
  status: string;
};

// Duplicates resolveLocalizedText in dom/react; replace when that helper moves into this subpath.
function resolveText(value: LocalizedText | undefined, locale?: string): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  if (locale !== undefined && Object.hasOwn(record, locale) && typeof record[locale] === 'string') {
    return record[locale] as string;
  }
  if (Object.hasOwn(record, 'en') && typeof record.en === 'string') return record.en;
  for (const key of Object.keys(record)) {
    const candidate = record[key];
    if (typeof candidate === 'string') return candidate;
  }
  return '';
}

export function moveRankingItem(
  question: QuestionRanking,
  currentValues: readonly string[],
  value: string,
  direction: RankingMoveDirection,
  locale?: string,
): RankingMoveResult | null {
  const index = currentValues.indexOf(value);
  if (index === -1) return null;
  const nextIndex = direction === 'up' ? index - 1 : index + 1;
  if (nextIndex < 0 || nextIndex >= currentValues.length) return null;
  const values = [...currentValues];
  const swapped = values[index]!;
  values[index] = values[nextIndex]!;
  values[nextIndex] = swapped;
  const option = question.options.find((candidate) => candidate.value === value);
  const label = option ? resolveText(option.label, locale) : value;
  return {
    values,
    status: `Item "${label}" moved to position ${nextIndex + 1} of ${values.length}`,
  };
}

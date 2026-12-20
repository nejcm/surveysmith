import type { QuestionRanking } from '../types.generated.js';
import { resolveLocalizedText } from './view.js';

export type RankingMoveDirection = 'up' | 'down';

export type RankingMoveResult = {
  values: string[];
  status: string;
};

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
  const label = option ? resolveLocalizedText(option.label, locale) : value;
  return {
    values,
    status: `Item "${label}" moved to position ${nextIndex + 1} of ${values.length}`,
  };
}

import { describe, expect, test } from 'bun:test';
import type { QuestionGrid, QuestionRanking, SurveyDefinition } from '../src/types.generated';
import {
  SUBMIT_ERROR_MESSAGE,
  agreeInputId,
  gridInputId,
  mergeGridRowAnswer,
  moveRankingItem,
  optionInputId,
  otherInputId,
  otherOptionId,
  rankingMoveId,
  sliderNoneId,
  surveyPrefix,
  textInputId,
} from '../src/adapter';

const def: SurveyDefinition = {
  schemaVersion: 1,
  id: 'sample-survey',
  title: 'Sample',
  sections: [{ id: 's1', questions: [{ id: 'q1', type: 'text', title: 'Q1' }] }],
};

describe('@surveysmith/core/adapter id builders', () => {
  test('surveyPrefix prefixes the survey id with sv-', () => {
    expect(surveyPrefix(def)).toBe('sv-sample-survey');
  });

  test('optionInputId builds deterministic indexed option ids', () => {
    expect(optionInputId(def, 'transport', 0)).toBe('sv-sample-survey-transport-opt-0');
    expect(optionInputId(def, 'transport', 3)).toBe('sv-sample-survey-transport-opt-3');
  });

  test('otherOptionId and otherInputId build distinct ids for Other choice and text', () => {
    expect(otherOptionId(def, 'stalls')).toBe('sv-sample-survey-stalls-other-option');
    expect(otherInputId(def, 'stalls')).toBe('sv-sample-survey-stalls-other');
  });

  test('sliderNoneId and textInputId build deterministic control ids', () => {
    expect(sliderNoneId(def, 'confidence')).toBe('sv-sample-survey-confidence-none');
    expect(textInputId(def, 'feedback')).toBe('sv-sample-survey-feedback-input');
  });

  test('agreeInputId supports numeric scale values and na', () => {
    expect(agreeInputId(def, 'recommend', 1)).toBe('sv-sample-survey-recommend-1');
    expect(agreeInputId(def, 'recommend', 5)).toBe('sv-sample-survey-recommend-5');
    expect(agreeInputId(def, 'recommend', 'na')).toBe('sv-sample-survey-recommend-na');
  });

  test('gridInputId combines row value and column index', () => {
    expect(gridInputId(def, 'ratings', 'variety', 0)).toBe('sv-sample-survey-ratings-variety-col-0');
    expect(gridInputId(def, 'ratings', 'freshness', 2)).toBe('sv-sample-survey-ratings-freshness-col-2');
  });

  test('rankingMoveId builds up and down button ids', () => {
    expect(rankingMoveId(def, 'priorities', 0, 'up')).toBe('sv-sample-survey-priorities-opt-0-up');
    expect(rankingMoveId(def, 'priorities', 2, 'down')).toBe('sv-sample-survey-priorities-opt-2-down');
  });
});

describe('@surveysmith/core/adapter submit error message', () => {
  test('exports the shared submit error text', () => {
    expect(SUBMIT_ERROR_MESSAGE).toBe('Your answers could not be submitted. Please try again.');
  });
});

describe('@surveysmith/core/adapter moveRankingItem', () => {
  const ranking: QuestionRanking = {
    id: 'priorities',
    type: 'ranking',
    title: 'Priorities',
    options: [
      { value: 'speed', label: 'Speed' },
      { value: 'quality', label: { de: 'Qualität', en: 'Quality' } },
      { value: 'price', label: { fr: 'Prix', es: 'Precio' } },
    ],
  };

  test('swaps adjacent items up and down without mutating currentValues', () => {
    const original = ['speed', 'quality', 'price'];
    const movedDown = moveRankingItem(ranking, original, 'speed', 'down');
    expect(movedDown).toEqual({
      values: ['quality', 'speed', 'price'],
      status: 'Item "Speed" moved to position 2 of 3',
    });
    expect(original).toEqual(['speed', 'quality', 'price']);

    const movedUp = moveRankingItem(ranking, movedDown!.values, 'price', 'up');
    expect(movedUp).toEqual({
      values: ['quality', 'price', 'speed'],
      status: 'Item "Prix" moved to position 2 of 3',
    });
  });

  test('returns null at list bounds, on empty or single lists, and for unknown values', () => {
    expect(moveRankingItem(ranking, ['speed', 'quality', 'price'], 'speed', 'up')).toBeNull();
    expect(moveRankingItem(ranking, ['speed', 'quality', 'price'], 'price', 'down')).toBeNull();
    expect(moveRankingItem(ranking, ['speed'], 'speed', 'up')).toBeNull();
    expect(moveRankingItem(ranking, ['speed'], 'speed', 'down')).toBeNull();
    expect(moveRankingItem(ranking, [], 'speed', 'down')).toBeNull();
    expect(moveRankingItem(ranking, ['speed', 'quality'], 'missing', 'down')).toBeNull();
  });

  test('resolves localized labels and falls back to en, first entry, or raw value', () => {
    const order = ['speed', 'quality', 'price', 'custom'];
    expect(moveRankingItem(ranking, order, 'quality', 'up', 'de')?.status).toBe(
      'Item "Qualität" moved to position 1 of 4',
    );
    expect(moveRankingItem(ranking, order, 'quality', 'up', 'it')?.status).toBe(
      'Item "Quality" moved to position 1 of 4',
    );
    expect(moveRankingItem(ranking, order, 'quality', 'up')?.status).toBe('Item "Quality" moved to position 1 of 4');
    expect(moveRankingItem(ranking, order, 'price', 'up', 'es')?.status).toBe('Item "Precio" moved to position 2 of 4');
    expect(moveRankingItem(ranking, order, 'price', 'up', 'de')?.status).toBe('Item "Prix" moved to position 2 of 4');
    expect(moveRankingItem(ranking, order, 'custom', 'up')?.status).toBe('Item "custom" moved to position 3 of 4');
  });
});

describe('@surveysmith/core/adapter mergeGridRowAnswer', () => {
  const singleGrid: QuestionGrid = {
    id: 'ratings',
    type: 'grid',
    title: 'Ratings',
    mode: 'single',
    rows: [
      { value: 'r1', label: 'Row 1' },
      { value: 'r2', label: 'Row 2' },
    ],
    columns: [
      { value: 'c1', label: 'Col 1' },
      { value: 'c2', label: 'Col 2' },
      { value: 'c3', label: 'Col 3' },
    ],
  };

  const multiGrid: QuestionGrid = {
    ...singleGrid,
    id: 'features',
    mode: 'multi',
  };

  test('single mode sets and overwrites declared rows while dropping stale keys', () => {
    const current = { r1: 'c1', stale: 'c2', r2: [] };
    const next = mergeGridRowAnswer(singleGrid, current, 'r1', 'c2');
    expect(next).toEqual({ r1: 'c2' });
    expect(current).toEqual({ r1: 'c1', stale: 'c2', r2: [] });

    const second = mergeGridRowAnswer(singleGrid, next, 'r2', 'c3');
    expect(second).toEqual({ r1: 'c2', r2: 'c3' });
  });

  test('multi mode orders values in question.columns order with explicit checked flag or toggle', () => {
    const first = mergeGridRowAnswer(multiGrid, undefined, 'r1', 'c3', true);
    expect(first).toEqual({ r1: ['c3'] });

    const second = mergeGridRowAnswer(multiGrid, first, 'r1', 'c1', true);
    expect(second).toEqual({ r1: ['c1', 'c3'] });

    const idempotent = mergeGridRowAnswer(multiGrid, second, 'r1', 'c1', true);
    expect(idempotent).toEqual({ r1: ['c1', 'c3'] });

    const toggledOn = mergeGridRowAnswer(multiGrid, idempotent, 'r1', 'c2');
    expect(toggledOn).toEqual({ r1: ['c1', 'c2', 'c3'] });

    const toggledOff = mergeGridRowAnswer(multiGrid, toggledOn, 'r1', 'c2');
    expect(toggledOff).toEqual({ r1: ['c1', 'c3'] });

    const unchecked = mergeGridRowAnswer(multiGrid, toggledOff, 'r1', 'c1', false);
    expect(unchecked).toEqual({ r1: ['c3'] });

    const cleared = mergeGridRowAnswer(multiGrid, unchecked, 'r1', 'c3', false);
    expect(cleared).toEqual({});
  });

  test('keeps declared rows only, prunes empty arrays, and drops stale columns on updated multi rows', () => {
    const current = { r1: ['c3', 'bogus', 'c1'], r2: [], extra: ['c1'] };
    expect(mergeGridRowAnswer(multiGrid, current, 'r1', 'c2', true)).toEqual({ r1: ['c1', 'c2', 'c3'] });
    expect(mergeGridRowAnswer(multiGrid, current, 'undeclared', 'c1', true)).toEqual({
      r1: ['c3', 'bogus', 'c1'],
    });
    expect(mergeGridRowAnswer(singleGrid, current, 'undeclared', 'c1')).toEqual({
      r1: ['c3', 'bogus', 'c1'],
    });
    expect(mergeGridRowAnswer(multiGrid, null, 'r1', 'c1', false)).toEqual({});
    expect(mergeGridRowAnswer(multiGrid, ['not-a-record'], 'r2', 'c2')).toEqual({ r2: ['c2'] });
  });
});

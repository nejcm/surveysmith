import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '../src/types.generated';
import {
  agreeInputId,
  gridInputId,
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

import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Issue, State } from '../src/types';
import type {
  Question,
  QuestionGrid,
  QuestionMulti,
  QuestionRanking,
  QuestionSingle,
  SurveyDefinition,
} from '../src/types.generated';
import {
  AGREE_LABELS,
  RENDERABLE_TYPES,
  RENDERABLE_TYPE_NAMES,
  SUBMIT_ERROR_MESSAGE,
  SV_ATTR,
  SV_CLASS,
  agreeInputId,
  answerAt,
  arrayContains,
  authoredOptionIndex,
  baseErrorKeys,
  buildQuestionMaps,
  errorGroups,
  errorMessage,
  errorTargetId,
  focusIntent,
  gridInputId,
  gridRowAnswer,
  gridRowInvalid,
  isOtherEnabled,
  isRecord,
  markAttr,
  mergeGridRowAnswer,
  moveRankingItem,
  optionInputId,
  orderedOptions,
  otherInputId,
  otherOptionId,
  prefilledKeyMatches,
  primaryControlId,
  progressText,
  questionErrors,
  questionMessage,
  questionPrefilled,
  rankingMoveId,
  rankingOrder,
  readHiddenFields,
  resolveLocalizedText,
  sanitizeHidden,
  selectsOther,
  sliderNoneId,
  surveyPrefix,
  textInputId,
  type FocusIntent,
} from '../src/adapter';
import { sameGridAnswer, sameJson, sameStringArray } from '../src/adapter/prefill';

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

function issue(code: string, path: string, message = ''): Issue {
  return { code, severity: 'error', path, message };
}

describe('@surveysmith/core/adapter view helpers', () => {
  test('resolveLocalizedText handles strings, locale fallbacks, and empty/invalid values', () => {
    expect(resolveLocalizedText('Plain')).toBe('Plain');
    expect(resolveLocalizedText(undefined)).toBe('');
    expect(resolveLocalizedText({ de: 'Hallo', en: 'Hello' }, 'de')).toBe('Hallo');
    expect(resolveLocalizedText({ de: 'Hallo', en: 'Hello' }, 'fr')).toBe('Hello');
    expect(resolveLocalizedText({ fr: 'Bonjour', es: 'Hola' }, 'de')).toBe('Bonjour');
    expect(resolveLocalizedText({} as Record<string, string>)).toBe('');
    expect(resolveLocalizedText(null as unknown as string)).toBe('');
    expect(resolveLocalizedText({ en: 42, fr: 'Salut' } as unknown as Record<string, string>, 'en')).toBe('Salut');
  });

  test('progressText, markAttr, AGREE_LABELS, and RENDERABLE_TYPES expose expected values', () => {
    expect(progressText({ currentPage: 2, totalPages: 4, answered: 3, total: 7 })).toBe(
      'Page 2 of 4 · 3 of 7 answered',
    );
    expect(markAttr(true)).toBe('true');
    expect(markAttr(false)).toBeUndefined();
    expect(AGREE_LABELS).toEqual(['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree']);
    expect(Object.isFrozen(AGREE_LABELS)).toBe(true);
    expect(RENDERABLE_TYPE_NAMES.length).toBe(15);
    expect(Object.isFrozen(RENDERABLE_TYPE_NAMES)).toBe(true);
    expect(RENDERABLE_TYPES.size).toBe(15);
    for (const type of RENDERABLE_TYPE_NAMES) {
      expect(RENDERABLE_TYPES.has(type)).toBe(true);
    }
    expect(RENDERABLE_TYPES.has('custom')).toBe(false);
  });

  test('buildQuestionMaps indexes questions and sections with first-seen precedence', () => {
    const surveyDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'maps',
      title: 'Maps',
      sections: [
        {
          id: 's1',
          title: 'First Section',
          questions: [
            { id: 'q1', type: 'text', title: 'First' },
            { id: 'q2', type: 'boolean', title: 'Second' },
          ],
        },
        {
          id: 's1',
          title: 'Duplicate Section',
          questions: [{ id: 'q1', type: 'longtext', title: 'Duplicate Question' }],
        },
        {
          id: 's2',
          questions: [
            { id: 'q1', type: 'number', title: 'Conflicting Question' },
            { id: 'q3', type: 'info', title: 'Third' },
          ],
        },
      ],
    };
    const maps = buildQuestionMaps(surveyDef);
    expect(maps.sectionMap.get('s1')?.title).toBe('First Section');
    expect(maps.sectionMap.get('s2')?.id).toBe('s2');
    expect(maps.questionMap.get('q1')?.title).toBe('First');
    expect(maps.questionMap.get('q1')?.type).toBe('text');
    expect(maps.questionMap.get('q3')?.type).toBe('info');
    expect(maps.sectionByQuestion.get('q1')).toBe('s1');
    expect(maps.sectionByQuestion.get('q2')).toBe('s1');
    expect(maps.sectionByQuestion.get('q3')).toBe('s2');
  });
});

describe('@surveysmith/core/adapter error helpers', () => {
  const singleWithOther: QuestionSingle = {
    id: 'fav',
    type: 'single',
    title: { en: 'Favorite', de: 'Favorit' },
    other: true,
    options: [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
    ],
  };
  const multiWithOther: QuestionMulti = {
    id: 'tags',
    type: 'multi',
    title: 'Tags',
    other: true,
    options: [
      { value: 'x', label: 'X' },
      { value: 'y', label: 'Y' },
    ],
  };
  const gridQ: QuestionGrid = {
    id: 'matrix',
    type: 'grid',
    title: 'Matrix',
    mode: 'single',
    rows: [
      { value: 'r1', label: 'Row 1' },
      { value: 'r2', label: 'Row 2' },
    ],
    columns: [{ value: 'c1', label: 'Col 1' }],
  };
  const rankingQ: QuestionRanking = {
    id: 'rank',
    type: 'ranking',
    title: 'Rank',
    options: [
      { value: 'first', label: 'First' },
      { value: 'second', label: 'Second' },
    ],
  };
  const singleRankingQ: QuestionRanking = {
    id: 'rank_one',
    type: 'ranking',
    title: 'One',
    options: [{ value: 'only', label: 'Only' }],
  };
  const errorDef: SurveyDefinition = {
    schemaVersion: 1,
    id: 'err',
    title: 'Err',
    sections: [
      {
        id: 's1',
        questions: [
          singleWithOther,
          multiWithOther,
          gridQ,
          rankingQ,
          singleRankingQ,
          { id: 'ag', type: 'agree', title: 'Agree' },
          { id: 'np', type: 'nps', title: 'NPS' },
          { id: 'rt', type: 'rating', title: 'Rating' },
          { id: 'bl', type: 'boolean', title: 'Bool' },
          { id: 'inf', type: 'info', title: 'Info' },
          { id: 'tx', type: 'text', title: 'Text' },
        ],
      },
    ],
  };

  test('errorMessage and questionMessage format all built-in codes and custom errors', () => {
    const builtInCodes = [
      'submission/missing-required',
      'submission/option-not-in-list',
      'submission/wrong-shape',
      'submission/too-short',
      'submission/too-long',
      'submission/invalid-format',
      'submission/exclusive-conflict',
      'submission/other-not-selected',
      'submission/missing-other',
      'submission/out-of-range',
      'submission/step-mismatch',
      'submission/invalid-date',
      'submission/unknown-row-key',
      'submission/invalid-ranking',
      'submission/invalid-value',
    ];
    for (const code of builtInCodes) {
      expect(errorMessage(issue(code, '/answers/tx', 'fallback'))).not.toBe('fallback');
    }
    expect(errorMessage(issue('submission/missing-required', '/answers/tx'))).toBe('Answer this question.');
    expect(errorMessage(issue('unknown/code', '/answers/tx', 'Custom text'))).toBe('Custom text');
    expect(errorMessage(issue('unknown/code', '/answers/tx', ''))).toBe('Check this answer.');

    expect(questionMessage(issue('submission/invalid-value', '/answers/tx', 'Must be even'))).toBe('Must be even');
    expect(questionMessage(issue('submission/invalid-value', '/answers/tx', 'invalid-value'))).toBe(
      'Enter a valid answer.',
    );
    expect(questionMessage(issue('submission/invalid-value', '/answers/tx', ''))).toBe('Enter a valid answer.');
    expect(questionMessage(issue('submission/too-short', '/answers/tx', 'too-short'))).toBe('The answer is too short.');
  });

  test('questionErrors filters missing-required when invalid-value is present', () => {
    const q: Question = { id: 'tx', type: 'text', title: 'Text' };
    expect(questionErrors({ state: { errors: {} } }, q)).toEqual([]);
    const both = [
      issue('submission/invalid-value', '/answers/tx', 'Bad custom'),
      issue('submission/missing-required', '/answers/tx'),
    ];
    expect(questionErrors({ state: { errors: { tx: both } } }, q)).toEqual([both[0]!]);
    const reqOnly = [issue('submission/missing-required', '/answers/tx')];
    expect(questionErrors({ state: { errors: { tx: reqOnly } } }, q)).toEqual(reqOnly);
  });

  test('baseErrorKeys distinguishes base and .other issue paths', () => {
    expect(baseErrorKeys('fav', [])).toEqual({ base: false, other: false });
    expect(baseErrorKeys('fav', [issue('submission/missing-required', '/answers/fav')])).toEqual({
      base: true,
      other: false,
    });
    expect(baseErrorKeys('fav', [issue('submission/missing-other', '/answers/fav.other')])).toEqual({
      base: false,
      other: true,
    });
    expect(
      baseErrorKeys('fav', [
        issue('submission/exclusive-conflict', '/answers/fav'),
        issue('submission/missing-other', '/answers/fav.other'),
      ]),
    ).toEqual({ base: true, other: true });
  });

  test('gridRowInvalid matches base, exact row, and nested row paths without prefix collisions', () => {
    expect(gridRowInvalid('matrix', 'r1', [issue('submission/missing-required', '/answers/matrix')])).toBe(true);
    expect(gridRowInvalid('matrix', 'r1', [issue('submission/missing-required', '/answers/matrix/r1')])).toBe(true);
    expect(gridRowInvalid('matrix', 'r1', [issue('submission/option-not-in-list', '/answers/matrix/r1/0')])).toBe(true);
    expect(gridRowInvalid('matrix', 'r1', [issue('submission/missing-required', '/answers/matrix/r10')])).toBe(false);
    expect(gridRowInvalid('matrix', 'r1', [issue('submission/missing-required', '/answers/other/r1')])).toBe(false);
  });

  test('primaryControlId resolves control ids across all question types and option orders', () => {
    expect(primaryControlId(errorDef, singleWithOther, {})).toBe('sv-err-fav-opt-0');
    expect(primaryControlId(errorDef, singleWithOther, {}, () => ['b', 'a'])).toBe('sv-err-fav-opt-1');
    const emptyOtherOnly: QuestionSingle = { id: 'e1', type: 'single', title: 'E1', other: true, options: [] };
    const emptyNoOther: QuestionSingle = { id: 'e2', type: 'single', title: 'E2', options: [] };
    expect(primaryControlId(errorDef, emptyOtherOnly, {})).toBe('sv-err-e1-other-option');
    expect(primaryControlId(errorDef, emptyNoOther, {})).toBeNull();
    expect(primaryControlId(errorDef, { id: 'ag', type: 'agree', title: 'Agree' }, {})).toBe('sv-err-ag-1');
    expect(primaryControlId(errorDef, { id: 'np', type: 'nps', title: 'NPS' }, {})).toBe('sv-err-np-opt-0');
    expect(primaryControlId(errorDef, { id: 'rt', type: 'rating', title: 'Rating' }, {})).toBe('sv-err-rt-opt-0');
    expect(primaryControlId(errorDef, { id: 'bl', type: 'boolean', title: 'Bool' }, {})).toBe('sv-err-bl-opt-0');
    expect(primaryControlId(errorDef, rankingQ, { rank: ['second', 'first'] })).toBe('sv-err-rank-opt-1-down');
    expect(primaryControlId(errorDef, singleRankingQ, {})).toBe('sv-err-rank_one-opt-0-up');
    expect(primaryControlId(errorDef, gridQ, {})).toBe('sv-err-matrix-r1-col-0');
    expect(primaryControlId(errorDef, { ...gridQ, rows: [] }, {})).toBeNull();
    expect(primaryControlId(errorDef, { id: 'inf', type: 'info', title: 'Info' }, {})).toBeNull();
    expect(primaryControlId(errorDef, { id: 'tx', type: 'text', title: 'Text' }, {})).toBe('sv-err-tx-input');
  });

  test('errorTargetId handles .other and grid row paths', () => {
    const otherIssue = issue('submission/missing-other', '/answers/fav.other');
    expect(errorTargetId({ def: errorDef, state: { answers: { fav: 'other' } } }, singleWithOther, otherIssue)).toBe(
      'sv-err-fav-other',
    );
    expect(errorTargetId({ def: errorDef, state: { answers: { fav: 'a' } } }, singleWithOther, otherIssue)).toBe(
      'sv-err-fav-opt-0',
    );
    expect(
      errorTargetId(
        { def: errorDef, state: { answers: {} } },
        gridQ,
        issue('submission/missing-required', '/answers/matrix/r2'),
      ),
    ).toBe('sv-err-matrix-r2-col-0');
    expect(
      errorTargetId(
        { def: errorDef, state: { answers: {} } },
        gridQ,
        issue('submission/option-not-in-list', '/answers/matrix/r2/0'),
      ),
    ).toBe('sv-err-matrix-r2-col-0');
    expect(
      errorTargetId(
        { def: errorDef, state: { answers: {} } },
        gridQ,
        issue('submission/unknown-row-key', '/answers/matrix/unknown'),
      ),
    ).toBe('sv-err-matrix-r1-col-0');
  });

  test('errorGroups orders by page questions, localizes titles, and deduplicates per target', () => {
    const { questionMap } = buildQuestionMaps(errorDef);
    const groups = errorGroups(
      {
        def: errorDef,
        locale: 'de',
        state: {
          answers: { fav: 'other' },
          page: { sections: ['s1'], questions: ['inf', 'missing', 'fav', 'matrix'] },
          errors: {
            inf: [issue('submission/missing-required', '/answers/inf')],
            fav: [
              issue('submission/missing-other', '/answers/fav.other'),
              issue('submission/missing-other', '/answers/fav.other'),
            ],
            matrix: [
              issue('submission/missing-required', '/answers/matrix/r2'),
              issue('submission/missing-required', '/answers/matrix/r1'),
            ],
          },
        },
      },
      questionMap,
    );
    expect(groups).toEqual([
      { targetId: 'sv-err-fav-other', title: 'Favorit', messages: ['Enter text for Other.'] },
      { targetId: 'sv-err-matrix-r2-col-0', title: 'Matrix', messages: ['Answer this question.'] },
      { targetId: 'sv-err-matrix-r1-col-0', title: 'Matrix', messages: ['Answer this question.'] },
    ]);
  });
});

describe('@surveysmith/core/adapter prefill helpers', () => {
  test('answerAt, arrayContains, and isRecord guard prototypes and sparse arrays', () => {
    expect(answerAt({ q1: 'yes' }, 'q1')).toBe('yes');
    expect(answerAt({}, 'toString')).toBeUndefined();

    const sparse: string[] = [];
    sparse[1] = 'b';
    expect(arrayContains(sparse, 'b')).toBe(true);
    expect(arrayContains(sparse, 'a')).toBe(false);
    expect(arrayContains('not-array', 'a')).toBe(false);

    expect(isRecord({ a: 1 })).toBe(true);
    expect(isRecord(null)).toBe(false);
    expect(isRecord([])).toBe(false);
    expect(isRecord('x')).toBe(false);
  });

  test('sameStringArray compares unordered and ordered string arrays and rejects sparse/non-string', () => {
    const left = ['b', 'a'];
    const right = ['a', 'b'];
    expect(sameStringArray(left, right)).toBe(true);
    expect(left).toEqual(['b', 'a']);
    expect(right).toEqual(['a', 'b']);
    expect(sameStringArray(left, right, true)).toBe(false);
    expect(sameStringArray(['a', 'b'], ['a', 'b'], true)).toBe(true);
    expect(sameStringArray(['a'], ['a', 'b'])).toBe(false);
    expect(sameStringArray(['a', 1], ['a', 1])).toBe(false);

    const sparse: string[] = [];
    sparse[0] = 'a';
    sparse.length = 2;
    expect(sameStringArray(sparse, ['a', 'b'])).toBe(false);
  });

  test('sameGridAnswer and sameJson compare structured answers accurately', () => {
    const singleGrid: QuestionGrid = {
      id: 'g1',
      type: 'grid',
      title: 'G1',
      mode: 'single',
      rows: [
        { value: 'r1', label: 'R1' },
        { value: 'r2', label: 'R2' },
      ],
      columns: [
        { value: 'c1', label: 'C1' },
        { value: 'c2', label: 'C2' },
      ],
    };
    const multiGrid: QuestionGrid = { ...singleGrid, id: 'g2', mode: 'multi' };

    expect(sameGridAnswer(singleGrid, { r2: 'c2', r1: 'c1' }, { r1: 'c1', r2: 'c2' })).toBe(true);
    expect(sameGridAnswer(singleGrid, { r1: 'c1' }, { r1: 'c1', r2: 'c2' })).toBe(false);
    expect(sameGridAnswer(multiGrid, { r1: ['c2', 'c1'] }, { r1: ['c1', 'c2'] })).toBe(true);
    expect(sameGridAnswer(multiGrid, { r1: ['c1'] }, { r1: ['c2'] })).toBe(false);
    expect(sameGridAnswer(singleGrid, null, { r1: 'c1' })).toBe(false);

    expect(sameJson({ a: 1, b: [2, { c: 3 }] }, { b: [2, { c: 3 }], a: 1 })).toBe(true);
    expect(sameJson([1, 2], [2, 1])).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });

  test('prefilledKeyMatches and questionPrefilled respect type semantics and Other', () => {
    const multi: QuestionMulti = {
      id: 'm',
      type: 'multi',
      title: 'M',
      other: true,
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    };
    const ranking: QuestionRanking = {
      id: 'r',
      type: 'ranking',
      title: 'R',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    };
    const text: Question = { id: 't', type: 'text', title: 'T' };

    expect(
      prefilledKeyMatches({ state: { answers: { m: ['b', 'a'] } }, prefilled: { m: ['a', 'b'] } }, multi, 'm'),
    ).toBe(true);
    expect(
      prefilledKeyMatches({ state: { answers: { r: ['b', 'a'] } }, prefilled: { r: ['a', 'b'] } }, ranking, 'r'),
    ).toBe(false);
    expect(
      questionPrefilled({ state: { answers: { m: ['other'], 'm.other': 'x' } }, prefilled: { 'm.other': 'x' } }, multi),
    ).toBe(true);
    expect(questionPrefilled({ state: { answers: { 't.other': 'x' } }, prefilled: { 't.other': 'x' } }, text)).toBe(
      false,
    );
    expect(prefilledKeyMatches({ state: { answers: { t: 'hi' } } }, text, 't')).toBe(false);
  });
});

describe('@surveysmith/core/adapter option and ranking helpers', () => {
  const single: QuestionSingle = {
    id: 's',
    type: 'single',
    title: 'S',
    other: true,
    options: [
      { value: 'a', label: 'A' },
      { value: 'b', label: 'B' },
      { value: 'c', label: 'C' },
    ],
  };
  const multi: QuestionMulti = {
    id: 'm',
    type: 'multi',
    title: 'M',
    other: true,
    options: single.options,
  };
  const ranking: QuestionRanking = {
    id: 'r',
    type: 'ranking',
    title: 'R',
    options: single.options,
  };

  test('isOtherEnabled, selectsOther, and gridRowAnswer', () => {
    expect(isOtherEnabled(single)).toBe(true);
    expect(isOtherEnabled({ ...single, other: false })).toBe(false);
    expect(isOtherEnabled({ id: 't', type: 'text', title: 'T' })).toBe(false);

    expect(selectsOther(single, 'other')).toBe(true);
    expect(selectsOther(single, 'a')).toBe(false);
    expect(selectsOther(multi, ['a', 'other'])).toBe(true);
    expect(selectsOther(multi, ['a'])).toBe(false);
    expect(selectsOther(ranking, ['other'])).toBe(false);

    expect(gridRowAnswer({ g: { r1: 'c1' } }, 'g', 'r1')).toBe('c1');
    expect(gridRowAnswer({ g: { r1: 'c1' } }, 'g', 'toString')).toBeUndefined();
    expect(gridRowAnswer({ g: 'not-record' }, 'g', 'r1')).toBeUndefined();
  });

  test('authoredOptionIndex, orderedOptions, and rankingOrder handle partial, duplicate, and invalid orders', () => {
    expect(authoredOptionIndex(single, 'b')).toBe(1);
    expect(authoredOptionIndex(multi, 'c')).toBe(2);
    expect(authoredOptionIndex(ranking, 'a')).toBe(0);
    expect(authoredOptionIndex(ranking, 'missing')).toBe(-1);

    expect(orderedOptions(single).map((o) => o.value)).toEqual(['a', 'b', 'c']);
    expect(orderedOptions(multi, ['c', 'missing', 123, 'c', 'a']).map((o) => o.value)).toEqual(['c', 'a', 'b']);
    expect(rankingOrder(ranking, { r: ['b', 'c', 'a'] }).map((o) => o.value)).toEqual(['b', 'c', 'a']);
    expect(rankingOrder(ranking, { r: ['c'] }).map((o) => o.value)).toEqual(['c', 'a', 'b']);
    expect(rankingOrder(ranking, {}).map((o) => o.value)).toEqual(['a', 'b', 'c']);
  });

  test('orderedOptions and rankingOrder handle large option lists without call-stack overflow', () => {
    const count = 150_000;
    const options = Array.from({ length: count }, (_, index) => ({
      value: `v${index}`,
      label: `Option ${index}`,
    }));
    const largeRanking: QuestionRanking = {
      id: 'big_rank',
      type: 'ranking',
      title: 'Big Rank',
      options,
    };
    const ordered = orderedOptions(largeRanking, ['v149999', 'v0']);
    expect(ordered.length).toBe(count);
    expect(ordered[0]?.value).toBe('v149999');
    expect(ordered[1]?.value).toBe('v0');
    expect(ordered[2]?.value).toBe('v1');
    expect(ordered[count - 1]?.value).toBe('v149998');

    const unanswered = rankingOrder(largeRanking, {});
    expect(unanswered.length).toBe(count);
    expect(unanswered[0]?.value).toBe('v0');
    expect(unanswered[count - 1]?.value).toBe('v149999');

    const adapterUrl = pathToFileURL(join(import.meta.dir, '../dist/adapter.js')).href;
    const nodeCheck = spawnSync(
      'node',
      [
        '--input-type=module',
        '-e',
        `import { orderedOptions, rankingOrder } from ${JSON.stringify(adapterUrl)};
const q = { id: 'big', type: 'ranking', title: 'Big', options: Array.from({ length: 150000 }, (_, i) => ({ value: 'v' + i, label: 'L' + i })) };
const partial = orderedOptions(q, ['v149999', 'v0']);
if (partial.length !== 150000 || partial[0].value !== 'v149999' || partial[149999].value !== 'v149998') process.exit(1);
const full = rankingOrder(q, {});
if (full.length !== 150000 || full[0].value !== 'v0' || full[149999].value !== 'v149999') process.exit(1);`,
      ],
      { encoding: 'utf8' },
    );
    expect(nodeCheck.status).toBe(0);
  });
});

function focusState(overrides: Partial<State> = {}): State {
  return {
    status: 'in-progress',
    page: { sections: ['s1'], questions: ['q1'] },
    answers: {},
    hidden: {},
    errors: {},
    progress: { currentPage: 1, totalPages: 2, answered: 0, total: 2 },
    canGoBack: false,
    isLastPage: false,
    ...overrides,
  };
}

describe('@surveysmith/core/adapter contract, focus, and query helpers', () => {
  test('exports markup contract attributes and classes', () => {
    expect(SV_ATTR.id).toBe('data-sv-id');
    expect(SV_ATTR.prefilled).toBe('data-sv-prefilled');
    expect(SV_ATTR.rankMove).toBe('data-sv-rank-move');
    expect(SV_CLASS.root).toBe('sv-root');
    expect(SV_CLASS.errorSummary).toBe('sv-error-summary');
    expect(SV_CLASS.visuallyHidden).toBe('sv-visually-hidden');
  });

  test('focusIntent resolves error-summary, page-heading, and null transitions', () => {
    const first = focusState();
    const intents: FocusIntent[] = [
      focusIntent(null, first),
      focusIntent(null, focusState({ errors: { q1: [] } })),
      focusIntent(first, focusState({ answers: { q1: 'a' } })),
      focusIntent(first, focusState({ progress: { currentPage: 2, totalPages: 2, answered: 1, total: 2 } })),
      focusIntent(first, focusState({ status: 'complete' })),
      focusIntent(first, focusState({ status: 'screen-out' })),
    ];
    expect(intents).toEqual([null, 'error-summary', null, 'page-heading', 'page-heading', 'page-heading']);
  });

  test('readHiddenFields and sanitizeHidden enforce allow-list, repeated-param and override rules', () => {
    const hiddenDef: SurveyDefinition = {
      schemaVersion: 1,
      id: 'hidden-query',
      title: 'Hidden query',
      hidden: [
        { id: 'src', values: ['web', 'email'] },
        { id: 'campaign' },
        { id: 'empty_allow', values: [] },
        { id: 'malformed_allow', values: 'web' as unknown as string[] },
      ],
      sections: [{ id: 's1', questions: [{ id: 'q1', type: 'text', title: 'Q1' }] }],
    };

    expect(readHiddenFields(hiddenDef, '?src=bogus&src=email&src=web')).toEqual({ src: 'email' });
    expect(readHiddenFields(hiddenDef, '?src=web&src=email')).toEqual({ src: 'web' });
    expect(readHiddenFields(hiddenDef, '?src=&src=email&campaign=spring%20sale')).toEqual({
      src: 'email',
      campaign: 'spring sale',
    });
    expect(readHiddenFields(hiddenDef, 'src=email')).toEqual({ src: 'email' });
    expect(readHiddenFields(hiddenDef, '')).toEqual({});

    expect(readHiddenFields(hiddenDef, '?src=web&campaign=query', { src: 'email', campaign: 'page' })).toEqual({
      src: 'email',
      campaign: 'page',
    });
    expect(readHiddenFields(hiddenDef, '?src=web&campaign=query', { src: 'bogus', campaign: '' })).toEqual({
      src: 'web',
      campaign: 'query',
    });
    expect(readHiddenFields(hiddenDef, '?src=web', { ghost: 'x' })).toEqual({ src: 'web' });

    expect(readHiddenFields(hiddenDef, '?empty_allow=web&malformed_allow=web')).toEqual({});
    expect(
      sanitizeHidden(hiddenDef, {
        src: 'email',
        campaign: 'spring',
        empty_allow: 'web',
        malformed_allow: 'web',
        ghost: 'x',
      }),
    ).toEqual({ src: 'email', campaign: 'spring' });
    expect(sanitizeHidden(hiddenDef, { src: 'bogus', campaign: '' })).toEqual({});
    expect(sanitizeHidden(def, { src: 'web' })).toEqual({});
    expect(readHiddenFields(def, '?src=web', { src: 'web' })).toEqual({});

    const inherited = Object.create({ src: 'web' }) as Record<string, string>;
    expect(sanitizeHidden(hiddenDef, inherited)).toEqual({});
    expect(readHiddenFields(hiddenDef, '?src=email', inherited)).toEqual({ src: 'email' });
    expect(readHiddenFields(hiddenDef, '', inherited)).toEqual({});

    let getterCalls = 0;
    const withGetter = Object.defineProperty({}, 'src', {
      enumerable: true,
      get() {
        getterCalls += 1;
        return 'web';
      },
    }) as Record<string, string>;
    expect(sanitizeHidden(hiddenDef, withGetter)).toEqual({});
    expect(readHiddenFields(hiddenDef, '?src=email', withGetter)).toEqual({ src: 'email' });
    expect(readHiddenFields(hiddenDef, '', withGetter)).toEqual({});
    expect(getterCalls).toBe(0);

    const proto = JSON.parse('{"__proto__":"polluted"}') as Record<string, string>;
    expect(sanitizeHidden(hiddenDef, proto)).toEqual({});
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty('polluted');
  });
});

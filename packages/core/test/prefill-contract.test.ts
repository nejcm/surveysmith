import { describe, expect, test } from 'bun:test';
import type { SurveyDefinition } from '../src/types.generated';
import type { Answers } from '../src/types';
import { validateSubmission } from '../src/index';
import { parsePrefill } from '../src/agent';

const def = {
  schemaVersion: 1,
  id: 'prefill-contract',
  title: 'Prefill contract',
  sections: [
    {
      id: 's',
      title: 'S',
      questions: [
        { id: 'agree', type: 'agree', title: 'Agree', naOption: true },
        {
          id: 'authored',
          type: 'multi',
          title: 'Authored other option',
          options: [
            { value: 'a', label: 'A' },
            { value: 'other', label: 'Other' },
          ],
        },
        {
          id: 'withOther',
          type: 'multi',
          title: 'With Other',
          other: true,
          options: [
            { value: 'a', label: 'A' },
            { value: 'b', label: 'B' },
          ],
        },
        {
          id: 'gridMulti',
          type: 'grid',
          title: 'Grid multi',
          mode: 'multi',
          rows: [
            { value: 'r1', label: 'R1' },
            { value: 'r2', label: 'R2' },
          ],
          columns: [
            { value: 'x', label: 'X' },
            { value: 'y', label: 'Y' },
          ],
        },
        {
          id: 'gridSingle',
          type: 'grid',
          title: 'Grid single',
          mode: 'single',
          rows: [
            { value: 'r1', label: 'R1' },
            { value: 'r2', label: 'R2' },
          ],
          columns: [
            { value: 'x', label: 'X' },
            { value: 'y', label: 'Y' },
          ],
        },
      ],
    },
  ],
} as SurveyDefinition;

function prefilled(answers: Answers): Answers {
  const result = parsePrefill(def, `#prefill=${encodeURIComponent(JSON.stringify(answers))}`);
  expect(result.rejected).toEqual([]);
  return result.answers;
}

function cleaned(answers: Answers): Answers {
  const result = validateSubmission(def, {
    schemaVersion: 1,
    surveyId: def.id,
    definitionHash: 'sha256:abc',
    answers,
    hidden: {},
    meta: { outcome: 'complete' },
  });
  if (!result.ok) throw new Error(JSON.stringify(result.issues));
  return result.clean.answers;
}

describe('prefill coercion versus submission normalization', () => {
  test.each([
    ['agree number', { agree: 4 }],
    ['agree na', { agree: 'na' }],
    ['multi with Other enabled', { withOther: ['other', 'b', 'a'], 'withOther.other': ' text ' }],
    ['grid multi', { gridMulti: { r1: ['y', 'x'], r2: [] } }],
    ['grid single', { gridSingle: { r1: 'y', r2: '' } }],
  ])('%s: prefill and submission agree', (_name, answers) => {
    expect(prefilled(answers)).toEqual(cleaned(answers));
  });

  test('multi with an authored `other` option and Other off: prefill keeps it, submission drops it', () => {
    const answers = { authored: ['other', 'a'] };
    expect(prefilled(answers)).toEqual({ authored: ['a', 'other'] });
    expect(cleaned(answers)).toEqual({});
  });

  test('prefill reorders values and trims Other text', () => {
    const answers = { withOther: ['other', 'b', 'a'], 'withOther.other': ' text ', gridMulti: { r1: ['y', 'x'] } };
    expect(prefilled(answers)).toEqual({
      withOther: ['a', 'b', 'other'],
      'withOther.other': 'text',
      gridMulti: { r1: ['x', 'y'] },
    });
  });
});

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SurveyDefinition } from '../src/types.generated';
import type { Answers, Issue, Survey } from '../src/types';
import { createSurvey, validateSubmission } from '../src/index';
import { parsePrefill } from '../src/agent';

const rootDir = join(import.meta.dir, '../../..');
const def = JSON.parse(
  readFileSync(join(rootDir, 'fixtures/prefill/developer-tooling-gates.json'), 'utf8'),
) as SurveyDefinition;
const hash = `sha256:${'0'.repeat(64)}`;

const agentPayload: Answers = {
  q14: ['repo_rule_files', 'shared_skills', 'shared_mcp_config', 'committed_plans'],
  q19_agents: ['claude_code', 'cursor'],
  q19_code_host: ['github'],
  q19_tracker: ['linear'],
  q19_review: ['coderabbit'],
  q19_docs: ['markdown_repo'],
};
const q19Ids = ['q19_agents', 'q19_code_host', 'q19_tracker', 'q19_review', 'q19_docs'];

function encode(answers: Answers): string {
  return `#prefill=${encodeURIComponent(JSON.stringify(answers))}`;
}

function summary(issues: Issue[]): string[][] {
  return issues.map((issue) => [issue.code, issue.path]);
}

function surveyFromLink(definition: SurveyDefinition, payload: Answers): Survey {
  return createSurvey(definition, { seed: 1, prefilled: parsePrefill(definition, encode(payload)).answers });
}

function expectValid(definition: SurveyDefinition, survey: Survey): Answers {
  const submission = survey.toSubmission(hash);
  const result = validateSubmission(definition, submission);
  expect(result.ok).toBe(true);
  return submission.answers;
}

describe('deferred prefills behind unanswered gates', () => {
  test('accepts every key of the respondent-agent link', () => {
    expect(parsePrefill(def, encode(agentPayload))).toEqual({ answers: agentPayload, rejected: [], rejectedCount: 0 });
  });

  test('rejects keys the link itself hides', () => {
    const solo = parsePrefill(def, encode({ ...agentPayload, q3: 'just_me' }));
    expect(summary(solo.rejected)).toEqual([['submission/hidden-answer', '/prefill/q14']]);
    expect(Object.keys(solo.answers).toSorted()).toEqual(['q3', ...q19Ids].toSorted());

    const none = parsePrefill(def, encode({ ...agentPayload, q5: 'not_yet_none' }));
    expect(none.answers).toEqual({ q5: 'not_yet_none' });
    expect(none.rejectedCount).toBe(6);
    expect(new Set(none.rejected.map((issue) => issue.code))).toEqual(new Set(['submission/hidden-answer']));
  });

  test('still validates values and Other text on deferred questions', () => {
    const bad = parsePrefill(def, encode({ q19_agents: ['bogus'], q19_chat: 'slack', q99: 'x' }));
    expect(bad.answers).toEqual({});
    expect(summary(bad.rejected)).toEqual([
      ['submission/option-not-in-list', '/prefill/q19_agents/0'],
      ['submission/wrong-shape', '/prefill/q19_chat'],
      ['submission/unknown-id', '/prefill/q99'],
    ]);

    const other = { q19_code_host: ['other'], 'q19_code_host.other': ' Gitea ' };
    expect(parsePrefill(def, encode(other)).answers).toEqual({
      q19_code_host: ['other'],
      'q19_code_host.other': 'Gitea',
    });
    expect(summary(parsePrefill(def, encode({ ...other, q5: 'not_yet_none' })).rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/q19_code_host'],
      ['submission/hidden-answer', '/prefill/q19_code_host.other'],
    ]);
    expect(
      summary(parsePrefill(def, encode({ q19_code_host: ['github'], 'q19_code_host.other': 'Gitea' })).rejected),
    ).toEqual([['submission/other-not-selected', '/prefill/q19_code_host.other']]);
  });

  test('hidden prefills stay off pages and progress until their gates show them', () => {
    const survey = surveyFromLink(def, agentPayload);
    const initial = survey.getState();
    expect(initial.page.questions).toEqual(['q3']);
    expect(initial.progress).toMatchObject({ totalPages: 2, total: 2, answered: 0 });

    survey.setAnswer('q3', '4_6');
    survey.next();
    survey.setAnswer('q5', 'm6_11');
    const shown = survey.getState();
    expect(shown.progress).toMatchObject({ totalPages: 4, total: 9, answered: 8 });
    survey.next();
    expect(survey.getState().page.questions).toEqual(['q14']);
    expect(survey.getState().answers.q14).toEqual(agentPayload.q14);
  });

  test('revealed prefills are editable, submitted and keep their originals in meta', () => {
    const survey = surveyFromLink(def, agentPayload);
    survey.setAnswer('q3', '4_6');
    survey.setAnswer('q5', 'not_yet_some');
    survey.setAnswer('q19_agents', ['cursor']);
    const answers = expectValid(def, survey);
    expect(answers).toEqual({ ...agentPayload, q3: '4_6', q5: 'not_yet_some', q19_agents: ['cursor'] });
    expect(survey.toSubmission(hash).meta.prefilled).toEqual(agentPayload);
  });

  test('prefills whose gates stay closed are dropped from a valid submission', () => {
    const solo = surveyFromLink(def, agentPayload);
    solo.setAnswer('q3', 'just_me');
    solo.setAnswer('q5', 'm6_11');
    const soloAnswers = expectValid(def, solo);
    expect(soloAnswers).not.toHaveProperty('q14');
    expect(Object.keys(soloAnswers).toSorted()).toEqual(['q3', 'q5', ...q19Ids].toSorted());

    const none = surveyFromLink(def, agentPayload);
    none.setAnswer('q3', '4_6');
    none.setAnswer('q5', 'not_yet_none');
    expect(expectValid(def, none)).toEqual({ q3: '4_6', q5: 'not_yet_none' });
    const submission = none.toSubmission(hash);
    expect(submission.meta.prefilled).toEqual(agentPayload);

    const tampered = validateSubmission(def, {
      ...submission,
      answers: { ...submission.answers, q14: ['shared_skills'] },
    });
    expect(tampered.ok).toBe(false);
    if (!tampered.ok) expect(summary(tampered.issues)).toContainEqual(['submission/hidden-answer', '/answers/q14']);
  });

  test('a hidden prefill does not drive questions that depend on it', () => {
    const chain: SurveyDefinition = {
      schemaVersion: 1,
      id: 'deferred-chain',
      title: 'Chain',
      sections: [
        {
          id: 'gate',
          questions: [
            {
              id: 'uses',
              type: 'single',
              title: 'Uses',
              options: [
                { value: 'yes', label: 'Yes' },
                { value: 'no', label: 'No' },
                { value: 'skip', label: 'Skip' },
              ],
            },
          ],
          next: [{ if: { q: 'uses', eq: 'skip' }, goto: 'last' }],
        },
        {
          id: 'middle',
          questions: [
            {
              id: 'which',
              type: 'multi',
              title: 'Which',
              visibleIf: { q: 'uses', eq: 'yes' },
              options: [
                { value: 'a', label: 'A' },
                { value: 'b', label: 'B' },
              ],
            },
            { id: 'why_a', type: 'text', title: 'Why A', visibleIf: { q: 'which', contains: 'a' } },
          ],
        },
        { id: 'last', questions: [{ id: 'note', type: 'text', title: 'Note' }] },
      ],
    };
    const payload = { which: ['a'], why_a: 'because' };
    expect(parsePrefill(chain, encode(payload)).answers).toEqual(payload);
    expect(summary(parsePrefill(chain, encode({ ...payload, uses: 'skip' })).rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/which'],
      ['submission/hidden-answer', '/prefill/why_a'],
    ]);
    expect(summary(parsePrefill(chain, encode({ ...payload, uses: 'no' })).rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/which'],
      ['submission/hidden-answer', '/prefill/why_a'],
    ]);

    const survey = surveyFromLink(chain, payload);
    expect(survey.getState().progress).toMatchObject({ total: 2, answered: 0 });
    survey.setAnswer('uses', 'no');
    expect(survey.getState().progress.total).toBe(2);
    expect(expectValid(chain, survey)).toEqual({ uses: 'no' });
    survey.setAnswer('uses', 'yes');
    expect(survey.getState().progress).toMatchObject({ total: 4, answered: 3 });
    expect(expectValid(chain, survey)).toEqual({ uses: 'yes', ...payload });
  });

  test('a section that might be skipped does not apply its jumps for certain', () => {
    const gate = {
      id: 'g',
      type: 'single',
      title: 'G',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
    };
    const maybeJump = {
      schemaVersion: 1,
      id: 'maybe-jump',
      title: 'Maybe jump',
      sections: [
        { id: 'gate', questions: [gate] },
        {
          id: 'maybe',
          visibleIf: { q: 'g', eq: 'a' },
          questions: [{ id: 'x', type: 'text', title: 'X' }],
          next: [{ goto: 'last' }],
        },
        { id: 'mid', questions: [{ id: 'm', type: 'text', title: 'M' }] },
        { id: 'last', questions: [{ id: 'z', type: 'text', title: 'Z' }] },
      ],
    } as SurveyDefinition;
    expect(parsePrefill(maybeJump, encode({ m: 'hi' })).answers).toEqual({ m: 'hi' });
    expect(summary(parsePrefill(maybeJump, encode({ g: 'a', m: 'hi' })).rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/m'],
    ]);

    const unknownJump = {
      schemaVersion: 1,
      id: 'unknown-jump',
      title: 'Unknown jump',
      sections: [
        { id: 'gate', questions: [gate], next: [{ if: { q: 'g', eq: 'a' }, goto: 'last' }] },
        { id: 'mid', questions: [{ id: 'm', type: 'text', title: 'M' }] },
        { id: 'last', questions: [{ id: 'y', type: 'text', title: 'Y', visibleIf: { q: 'm', answered: false } }] },
      ],
    } as SurveyDefinition;
    expect(parsePrefill(unknownJump, encode({ m: 'x', y: 'v' })).answers).toEqual({ m: 'x', y: 'v' });
    expect(summary(parsePrefill(unknownJump, encode({ g: 'b', m: 'x', y: 'v' })).rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/y'],
    ]);
  });

  test('grid rows the link leaves unanswered stay unknown', () => {
    const grid = {
      schemaVersion: 1,
      id: 'grid-rows',
      title: 'Grid rows',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'ratings',
              type: 'grid',
              title: 'Ratings',
              mode: 'single',
              rows: [
                { value: 'variety', label: 'Variety' },
                { value: 'prices', label: 'Prices' },
              ],
              columns: [
                { value: 'bad', label: 'Bad' },
                { value: 'good', label: 'Good' },
              ],
            },
            { id: 'why', type: 'text', title: 'Why', visibleIf: { q: 'ratings.variety', eq: 'bad' } },
          ],
        },
      ],
    } as SurveyDefinition;
    expect(parsePrefill(grid, encode({ ratings: { prices: 'bad' }, why: 'x' })).rejectedCount).toBe(0);
    expect(summary(parsePrefill(grid, encode({ ratings: { variety: 'good' }, why: 'x' })).rejected)).toEqual([
      ['submission/hidden-answer', '/prefill/why'],
    ]);
  });
});

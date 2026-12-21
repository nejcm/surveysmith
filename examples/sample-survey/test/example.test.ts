import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { analyze, parseCsv } from '../scripts/analyze';
import { responseRecord, toJsonLines, type ResponseRow } from '../scripts/dump';

const exampleDir = join(import.meta.dir, '..');

test('parseCsv handles quotes, embedded newlines and CRLF', () => {
  expect(parseCsv('a,b\r\n"x,y","line 1\nline ""2"""\r\n,,\n')).toEqual([
    ['a', 'b'],
    ['x,y', 'line 1\nline "2"'],
    ['', '', ''],
  ]);
});

test('toJsonLines maps D1 rows to export JSON Lines', () => {
  const row: ResponseRow = {
    id: 'response-1',
    survey_id: 'sample-survey',
    definition_hash: 'sha256:abc',
    outcome: 'complete',
    duration_seconds: 12,
    answers: '{"transport":"car"}',
    hidden: '{"src":"newsletter"}',
    meta: '{"outcome":"stale","prefilled":{},"client":{}}',
  };
  expect(responseRecord(row)).toEqual({
    id: 'response-1',
    schemaVersion: 1,
    surveyId: 'sample-survey',
    definitionHash: 'sha256:abc',
    durationSeconds: 12,
    answers: { transport: 'car' },
    hidden: { src: 'newsletter' },
    meta: { outcome: 'complete', prefilled: {}, client: {} },
  });
  expect(toJsonLines([row])).toBe(`${JSON.stringify(responseRecord(row))}\n`);
  expect(toJsonLines([])).toBe('');
});

test('analyze reads a normalized definition and exported CSV', async () => {
  const definition = JSON.parse(await readFile(join(exampleDir, 'survey.json'), 'utf8')) as SurveyDefinition;
  const csv = [
    'outcome,duration_seconds,transport,transport.other,visits,email,stalls.produce,stalls.bakery,stalls.flowers,stalls.cheese,stalls.none,stalls.other,ratings.variety,ratings.freshness,ratings.prices,hours_fit,shopping_note,incentive,followup,final_note,note,hidden.src',
    'complete,4,car,,weekly,,0,1,0,0,0,,good,ok,great,3,More shade,hours,,,Full path closing,',
    'screen-out,2,walk,,monthly,,0,0,0,0,0,,,,,,,,,,,referral',
  ].join('\n');
  const report = analyze(definition, csv);
  expect(report).toContain('Weekend farmers market visitor feedback (sample-survey)');
  expect(report).toContain('Responses: 2');
  expect(report).toContain('Outcomes: complete=1, screen-out=1');
  expect(report).toContain('Average duration: 3.0 s');
  expect(report).toContain(
    'How did you get here today? (transport): Car=1, On foot=1, Bicycle=0; other selected=0, other written=0',
  );
  expect(report).toContain('hidden.src: website=0, newsletter=0, referral=1');
  expect(() => analyze(definition, 'duration_seconds\n1\n')).toThrow('missing the outcome column');
});

test('analyze counts multi-mode grid JSON arrays and selected Other with empty text', () => {
  const definition = {
    schemaVersion: 1,
    id: 'mini',
    title: 'Mini',
    sections: [
      {
        id: 's',
        questions: [
          {
            id: 'transport',
            type: 'single',
            title: 'Transport',
            other: true,
            options: [{ value: 'car', label: 'Car' }],
          },
          {
            id: 'grid',
            type: 'grid',
            title: 'Grid',
            mode: 'multi',
            rows: [{ value: 'r1', label: 'Row 1' }],
            columns: [
              { value: 'a', label: 'A' },
              { value: 'b', label: 'B' },
            ],
          },
        ],
      },
    ],
  } as unknown as SurveyDefinition;
  const report = analyze(
    definition,
    'outcome,duration_seconds,transport,transport.other,grid.r1\ncomplete,1,other,,"[""a"",""b""]"\n',
  );
  expect(report).toContain('Mini (mini)');
  expect(report).toContain('Transport (transport): Car=0; other selected=1, other written=0');
  expect(report).toContain('Grid (grid): Row 1[A=1/B=1]');
});

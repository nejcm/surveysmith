import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, Section, SurveyDefinition } from '../src/types.generated';
import type { ResolvedPath } from '../src/types';
import { cutPages, resolvePath } from '../src/path';

function text(id: string): Question {
  return { id, type: 'text', title: id };
}

function info(id: string): Question {
  return { id, type: 'info', title: id };
}

function section(id: string, questions: Question[], pagination?: 'section' | 'question'): Section {
  return pagination ? { id, pagination, questions } : { id, questions };
}

function definition(
  pagination: 'single-page' | 'section' | 'question' | undefined,
  sections: Section[],
): SurveyDefinition {
  const def: SurveyDefinition = { schemaVersion: 1, id: 'pagination', title: 'Pagination', sections };
  if (pagination) def.pagination = pagination;
  return def;
}

function path(sections: string[], visible: string[]): ResolvedPath {
  return { sections, visible: new Set(visible), end: 'complete' };
}

describe('cutPages', () => {
  test('single-page merges consecutive sections and ignores sections with no visible questions', () => {
    const def = definition(undefined, [
      section('s1', [text('q1'), text('q2')]),
      section('s2', [text('q3')]),
      section('s3', [text('q4')]),
      section('s4', [text('q5')]),
    ]);
    expect(cutPages(def, path(['s1', 's2', 's3', 's4'], ['q1', 'q2', 'q3', 'q5']))).toEqual([
      { sections: ['s1', 's2', 's4'], questions: ['q1', 'q2', 'q3', 'q5'] },
    ]);
    expect(cutPages(def, path([], []))).toEqual([]);
    expect(cutPages(def, path(['s1', 's2', 's3', 's4'], []))).toEqual([]);
  });

  test('section mode puts each visible section on its own page', () => {
    const def = definition('section', [
      section('s1', [text('q1'), text('q2')]),
      section('s2', [text('q3')]),
      section('s3', [text('q4')]),
    ]);
    expect(cutPages(def, path(['s1', 's2', 's3'], ['q1', 'q2', 'q3', 'q4']))).toEqual([
      { sections: ['s1'], questions: ['q1', 'q2'] },
      { sections: ['s2'], questions: ['q3'] },
      { sections: ['s3'], questions: ['q4'] },
    ]);
    expect(cutPages(def, path(['s1', 's2', 's3'], ['q3']))).toEqual([{ sections: ['s2'], questions: ['q3'] }]);
  });

  test('question mode folds info onto the next answerable question and gives trailing info its own pages', () => {
    const def = definition('question', [
      section('s1', [info('i1'), text('q1'), info('i2'), info('i3'), text('q2'), info('i4'), info('i5')]),
      section('s2', [info('i6'), info('i7')]),
      section('s3', [text('q3')]),
    ]);
    expect(
      cutPages(def, path(['s1', 's2', 's3'], ['i1', 'q1', 'i2', 'i3', 'q2', 'i4', 'i5', 'i6', 'i7', 'q3'])),
    ).toEqual([
      { sections: ['s1'], questions: ['i1', 'q1'] },
      { sections: ['s1'], questions: ['i2', 'i3', 'q2'] },
      { sections: ['s1'], questions: ['i4'] },
      { sections: ['s1'], questions: ['i5'] },
      { sections: ['s2'], questions: ['i6'] },
      { sections: ['s2'], questions: ['i7'] },
      { sections: ['s3'], questions: ['q3'] },
    ]);
  });

  test('question mode hides invisible info and questions', () => {
    const def = definition('question', [section('s1', [info('i1'), info('i2'), text('q1'), text('q2')])]);
    expect(cutPages(def, path(['s1'], ['i2', 'q1']))).toEqual([{ sections: ['s1'], questions: ['i2', 'q1'] }]);
  });

  test('mixed modes flush single-page runs at section and question sections', () => {
    const def = definition('single-page', [
      section('s1', [text('q1')]),
      section('s2', [text('q2')]),
      section('s3', [text('q3'), text('q4')], 'section'),
      section('s4', [text('q5')]),
      section('s5', [info('i1'), text('q6')], 'question'),
      section('s6', [text('q7')]),
      section('s7', [text('q8')]),
    ]);
    expect(
      cutPages(
        def,
        path(['s1', 's2', 's3', 's4', 's5', 's6', 's7'], ['q1', 'q2', 'q3', 'q4', 'q5', 'i1', 'q6', 'q7', 'q8']),
      ),
    ).toEqual([
      { sections: ['s1', 's2'], questions: ['q1', 'q2'] },
      { sections: ['s3'], questions: ['q3', 'q4'] },
      { sections: ['s4'], questions: ['q5'] },
      { sections: ['s5'], questions: ['i1', 'q6'] },
      { sections: ['s6', 's7'], questions: ['q7', 'q8'] },
    ]);
  });

  test('an invisible section between single-page sections does not split or appear', () => {
    const def = definition('single-page', [
      section('s1', [text('q1')]),
      section('s2', [text('q2')]),
      section('s3', [text('q3')]),
    ]);
    expect(cutPages(def, path(['s1', 's2', 's3'], ['q1', 'q3']))).toEqual([
      { sections: ['s1', 's3'], questions: ['q1', 'q3'] },
    ]);
  });

  test('an empty section override does not split a single-page run', () => {
    const def = definition('single-page', [
      section('s1', [text('q1')]),
      section('s2', [text('q2')], 'section'),
      section('s3', [text('q3')], 'question'),
      section('s4', [text('q4')]),
    ]);
    expect(cutPages(def, path(['s1', 's2', 's3', 's4'], ['q1', 'q4']))).toEqual([
      { sections: ['s1', 's4'], questions: ['q1', 'q4'] },
    ]);
  });

  test('sample survey section pagination follows resolved paths', () => {
    const sample = Bun.YAML.parse(
      readFileSync(join(import.meta.dir, '../../../examples/sample-survey/survey.yaml'), 'utf8'),
    ) as SurveyDefinition;

    const full = resolvePath(sample, {
      transport: 'car',
      visits: 'monthly',
      stalls: ['produce'],
      ratings: { variety: 'good', freshness: 'ok', prices: 'great' },
      hours_fit: 4,
      incentive: 'discounts',
    });
    const pages = cutPages(sample, full);
    expect(pages.map((page) => page.sections)).toEqual([['about'], ['shopping'], ['return_visit'], ['closing']]);
    expect(pages[1]?.questions).toEqual(['stalls', 'ratings', 'hours_fit', 'shopping_note']);
    expect(cutPages(sample, resolvePath(sample, { visits: 'never' })).map((page) => page.sections)).toEqual([
      ['about'],
      ['return_visit'],
      ['closing'],
    ]);
    expect(cutPages(sample, resolvePath(sample, { visits: 'rarely' })).map((page) => page.sections)).toEqual([
      ['about'],
      ['closing'],
    ]);
  });
});

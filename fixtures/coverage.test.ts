import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Option, Question, Section, SurveyDefinition } from '../packages/core/src/types.generated';

const rootDir = join(import.meta.dir, '..');
const fixtureExtensions = ['.yaml', '.yml', '.json'];
const firstTypes = ['single', 'multi', 'grid', 'agree', 'text', 'longtext', 'info'] as const;

const runtimeOnlyRows = [
  { row: 'Completion time per response', specMarkers: ['meta.startToken', 'submission/min-time'] },
  { row: 'Hidden field set by the page, not the URL', specMarkers: ['createSurvey', 'State.hidden'] },
  { row: 'Exit transition between screens', specMarkers: ['onExit', 'step-changed'] },
  { row: 'Per-screen times sent with the response', specMarkers: ['meta.client', '4096'] },
];

function loadFixture(path: string): SurveyDefinition {
  const contents = readFileSync(path, 'utf8');
  return (path.endsWith('.json') ? JSON.parse(contents) : Bun.YAML.parse(contents)) as SurveyDefinition;
}

function validFixturePaths(): string[] {
  return readdirSync(join(rootDir, 'fixtures/valid'))
    .filter((name) => fixtureExtensions.some((extension) => name.endsWith(extension)))
    .filter((name) => !name.endsWith('.expect.json'))
    .toSorted()
    .map((name) => join(rootDir, 'fixtures/valid', name));
}

function allQuestions(def: SurveyDefinition): Question[] {
  return def.sections.flatMap((section) => section.questions);
}

function optionsOf(question: Question): Option[] {
  if ('options' in question && Array.isArray(question.options)) {
    return question.options;
  }
  return [];
}

function isLocalizedMap(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).en === 'string'
  );
}

function hasLocaleMap(def: SurveyDefinition): boolean {
  const texts: unknown[] = [def.title, def.description];
  for (const section of def.sections) {
    texts.push(section.title, section.description);
    for (const question of section.questions) {
      texts.push(question.title, question.description);
      for (const option of optionsOf(question)) {
        texts.push(option.label);
      }
      if ('rows' in question && Array.isArray(question.rows)) {
        for (const row of question.rows) texts.push(row.label);
      }
      if ('columns' in question && Array.isArray(question.columns)) {
        for (const column of question.columns) texts.push(column.label);
      }
      if ('naOption' in question && question.naOption) texts.push(question.naOption.label);
    }
  }
  return texts.some(isLocalizedMap);
}

function sectionHasInfoBeforeSixShuffledMultis(section: Section): boolean {
  return section.questions.some((question, index) => {
    if (question.type !== 'info') return false;
    const following = section.questions.slice(index + 1);
    return (
      following.filter(
        (candidate) => candidate.type === 'multi' && candidate.shuffle === true && candidate.other === true,
      ).length >= 6
    );
  });
}

function hasForwardGoto(def: SurveyDefinition): boolean {
  const sectionIndexes = new Map(def.sections.map((section, index) => [section.id, index]));
  return def.sections.some((section, index) =>
    (section.next ?? []).some(
      (rule) => 'goto' in rule && rule.goto !== undefined && (sectionIndexes.get(rule.goto) ?? -1) > index,
    ),
  );
}

const features: [string, (def: SurveyDefinition) => boolean][] = [
  [
    'Extra: first seven types',
    (def) => firstTypes.every((type) => allQuestions(def).some((question) => question.type === type)),
  ],
  [
    'Extra: phase 8a types',
    (def) =>
      ['dropdown', 'number', 'boolean', 'date', 'slider'].every((type) =>
        allQuestions(def).some((question) => question.type === type),
      ),
  ],
  [
    'Extra: phase 8b types',
    (def) => ['nps', 'rating', 'ranking'].every((type) => allQuestions(def).some((question) => question.type === type)),
  ],
  [
    'LP §3 Single choice with "Other" text',
    (def) => allQuestions(def).some((question) => question.type === 'single' && question.other === true),
  ],
  [
    'LP §3 Required questions, rest optional',
    (def) => {
      const answerable = allQuestions(def).filter((question) => question.type !== 'info');
      return (
        answerable.some((question) => question.required === true) &&
        answerable.some((question) => question.required !== true)
      );
    },
  ],
  [
    'LP §3 Skip a section based on an earlier answer',
    (def) => def.sections.some((section) => section.visibleIf !== undefined),
  ],
  ['LP §3 Jump ahead', hasForwardGoto],
  [
    'Extra: next end rule',
    (def) =>
      def.sections.some((section) =>
        (section.next ?? []).some((rule) => 'end' in rule && (rule.end === 'complete' || rule.end === 'screen-out')),
      ),
  ],
  [
    'LP §3 Hide a question inside a section that stays visible',
    (def) => allQuestions(def).some((question) => question.visibleIf !== undefined),
  ],
  [
    'LP §3 Multi choice with "Other"',
    (def) => allQuestions(def).some((question) => question.type === 'multi' && question.other === true),
  ],
  [
    'Extra: multi with Other and exclusive',
    (def) =>
      allQuestions(def).some(
        (question) =>
          question.type === 'multi' &&
          question.other === true &&
          optionsOf(question).some((option) => option.exclusive === true),
      ),
  ],
  [
    'LP §3 An option that unselects the others',
    (def) =>
      allQuestions(def).some(
        (question) => question.type === 'multi' && optionsOf(question).some((option) => option.exclusive === true),
      ),
  ],
  [
    'Extra: shuffled multi',
    (def) => allQuestions(def).some((question) => question.type === 'multi' && question.shuffle === true),
  ],
  [
    'LP §3 Grid, one answer per row',
    (def) => allQuestions(def).some((question) => question.type === 'grid' && question.mode === 'single'),
  ],
  [
    'Extra: grid multi mode',
    (def) => allQuestions(def).some((question) => question.type === 'grid' && question.mode === 'multi'),
  ],
  [
    'Extra: grid 6x5',
    (def) =>
      allQuestions(def).some(
        (question) =>
          question.type === 'grid' &&
          question.mode === 'single' &&
          question.rows.length === 6 &&
          question.columns.length === 5,
      ),
  ],
  [
    'Extra: grid 7x7',
    (def) =>
      allQuestions(def).some(
        (question) =>
          question.type === 'grid' &&
          question.mode === 'single' &&
          question.rows.length === 7 &&
          question.columns.length === 7,
      ),
  ],
  [
    'LP §3 Optional follow-up text',
    (def) => allQuestions(def).some((question) => question.type === 'longtext' && question.visibleIf !== undefined),
  ],
  [
    'LP §3 Agree scale plus "Don\'t know"',
    (def) => allQuestions(def).some((question) => question.type === 'agree' && question.naOption !== undefined),
  ],
  ['LP §3 Long text', (def) => allQuestions(def).some((question) => question.type === 'longtext')],
  [
    'LP §3 Yes/No consent',
    (def) =>
      allQuestions(def).some((question) => {
        if (question.type !== 'single') return false;
        const values = new Set(optionsOf(question).map((option) => option.value));
        return values.has('yes') && values.has('no');
      }),
  ],
  [
    'LP §3 Optional email',
    (def) =>
      allQuestions(def).some(
        (question) => question.type === 'text' && question.format === 'email' && question.required !== true,
      ),
  ],
  [
    'LP §3 Hidden `src` value from the URL',
    (def) =>
      (def.hidden ?? []).some((field) => field.id === 'src' && Array.isArray(field.values) && field.values.length > 0),
  ],
  ['Extra: hidden field open-ended', (def) => (def.hidden ?? []).some((field) => field.values === undefined)],
  ['LP §3 Intro text', (def) => allQuestions(def).some((question) => question.type === 'info')],
  [
    'LP §3 Six option groups, shuffled, each with "Other"',
    (def) => def.sections.some((section) => sectionHasInfoBeforeSixShuffledMultis(section)),
  ],
  [
    'LP §3 One question per screen, a grid alone on its screen',
    (def) => def.pagination === 'question' && def.sections.some((section) => section.pagination !== undefined),
  ],
  [
    'Extra: endings',
    (def) =>
      def.endings !== undefined && (def.endings.complete !== undefined || def.endings['screen-out'] !== undefined),
  ],
  ['Extra: locale map', hasLocaleMap],
];

test('coverage feature list and fixture sources are populated', () => {
  expect(features.length).toBeGreaterThan(0);
  expect(validFixturePaths().length).toBeGreaterThan(0);
});

test('runtime-only LP §3 rows are recorded with spec markers', () => {
  expect(runtimeOnlyRows).toHaveLength(4);
  const spec = readFileSync(join(rootDir, 'docs/spec.md'), 'utf8');
  for (const entry of runtimeOnlyRows) {
    if (!entry.row || entry.specMarkers.length === 0) {
      throw new Error('runtime-only LP §3 row entry must name the row and spec markers');
    }
    for (const marker of entry.specMarkers) {
      if (!spec.includes(marker)) {
        throw new Error(`spec does not mention "${marker}" for runtime-only LP §3 row "${entry.row}"`);
      }
    }
  }
});

test('no valid fixture or sample puts exclusive on a non-multi option', () => {
  const paths = [...validFixturePaths(), join(rootDir, 'examples/sample-survey/survey.yaml')];
  for (const path of paths) {
    const def = loadFixture(path);
    for (const question of allQuestions(def)) {
      if (question.type === 'multi') continue;
      for (const option of optionsOf(question)) {
        if (option.exclusive === true) {
          throw new Error(`${path}: non-multi question "${question.id}" option "${option.value}" has exclusive: true`);
        }
      }
    }
  }
});

for (const [name, predicate] of features) {
  test(`valid fixtures and sample survey cover feature: ${name}`, () => {
    const paths = [...validFixturePaths(), join(rootDir, 'examples/sample-survey/survey.yaml')];
    const definitions = paths.map(loadFixture);
    if (!definitions.some(predicate)) {
      throw new Error(`No valid fixture or the sample survey covers feature "${name}"`);
    }
  });
}

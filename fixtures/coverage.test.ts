import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Option, Question, Section, SurveyDefinition } from '../packages/core/src/types.generated';

const rootDir = join(import.meta.dir, '..');
const fixtureExtensions = ['.yaml', '.yml', '.json'];
const firstTypes = ['single', 'multi', 'grid', 'agree', 'text', 'longtext', 'info'] as const;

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
    'first-seven-types',
    (def) => firstTypes.every((type) => allQuestions(def).some((question) => question.type === type)),
  ],
  [
    'single-with-other',
    (def) => allQuestions(def).some((question) => question.type === 'single' && question.other === true),
  ],
  [
    'required-and-optional',
    (def) => {
      const answerable = allQuestions(def).filter((question) => question.type !== 'info');
      return (
        answerable.some((question) => question.required === true) &&
        answerable.some((question) => question.required !== true)
      );
    },
  ],
  ['section-visible-if', (def) => def.sections.some((section) => section.visibleIf !== undefined)],
  ['next-goto-jump', hasForwardGoto],
  [
    'next-end-rule',
    (def) =>
      def.sections.some((section) =>
        (section.next ?? []).some((rule) => 'end' in rule && (rule.end === 'complete' || rule.end === 'screen-out')),
      ),
  ],
  ['question-visible-if', (def) => allQuestions(def).some((question) => question.visibleIf !== undefined)],
  [
    'multi-with-other',
    (def) => allQuestions(def).some((question) => question.type === 'multi' && question.other === true),
  ],
  [
    'multi-with-other-and-exclusive',
    (def) =>
      allQuestions(def).some(
        (question) =>
          question.type === 'multi' &&
          question.other === true &&
          optionsOf(question).some((option) => option.exclusive === true),
      ),
  ],
  [
    'exclusive-option',
    (def) =>
      allQuestions(def).some(
        (question) => question.type === 'multi' && optionsOf(question).some((option) => option.exclusive === true),
      ),
  ],
  [
    'shuffled-multi',
    (def) => allQuestions(def).some((question) => question.type === 'multi' && question.shuffle === true),
  ],
  [
    'grid-single',
    (def) => allQuestions(def).some((question) => question.type === 'grid' && question.mode === 'single'),
  ],
  ['grid-multi', (def) => allQuestions(def).some((question) => question.type === 'grid' && question.mode === 'multi')],
  [
    'grid-6x5',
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
    'grid-7x7',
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
    'agree-with-na-option',
    (def) => allQuestions(def).some((question) => question.type === 'agree' && question.naOption !== undefined),
  ],
  ['longtext-question', (def) => allQuestions(def).some((question) => question.type === 'longtext')],
  [
    'yes-no-consent-single',
    (def) =>
      allQuestions(def).some((question) => {
        if (question.type !== 'single') return false;
        const values = new Set(optionsOf(question).map((option) => option.value));
        return values.has('yes') && values.has('no');
      }),
  ],
  [
    'optional-email-text',
    (def) =>
      allQuestions(def).some(
        (question) => question.type === 'text' && question.format === 'email' && question.required !== true,
      ),
  ],
  [
    'hidden-field-with-values',
    (def) => (def.hidden ?? []).some((field) => Array.isArray(field.values) && field.values.length > 0),
  ],
  ['hidden-field-open-ended', (def) => (def.hidden ?? []).some((field) => field.values === undefined)],
  ['info-block', (def) => allQuestions(def).some((question) => question.type === 'info')],
  [
    'six-shuffled-multi-under-one-info',
    (def) => def.sections.some((section) => sectionHasInfoBeforeSixShuffledMultis(section)),
  ],
  ['pagination-question', (def) => def.pagination === 'question'],
  ['section-pagination-override', (def) => def.sections.some((section) => section.pagination !== undefined)],
  [
    'endings',
    (def) =>
      def.endings !== undefined && (def.endings.complete !== undefined || def.endings['screen-out'] !== undefined),
  ],
  ['locale-map', hasLocaleMap],
];

test('coverage feature list and fixture sources are populated', () => {
  expect(features.length).toBeGreaterThan(0);
  expect(validFixturePaths().length).toBeGreaterThan(0);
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

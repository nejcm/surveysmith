import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, SurveyDefinition } from '../src/types.generated';
import type { Answers } from '../src/types';
import { createSurvey, hashDefinition, resolvePath, validateSubmission } from '../src/index';

const PARITY_SEED = 20261218;
const ITERATIONS_PER_FIXTURE = 200;
const rootDir = join(import.meta.dir, '../../..');

function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function randomInt(random: () => number, maxExclusive: number): number {
  return Math.floor(random() * maxExclusive);
}

function pick<T>(random: () => number, items: readonly T[]): T {
  return items[randomInt(random, items.length)]!;
}

function loadFixture(path: string): SurveyDefinition {
  const contents = readFileSync(path, 'utf8');
  return (path.endsWith('.json') ? JSON.parse(contents) : Bun.YAML.parse(contents)) as SurveyDefinition;
}

const SUPPORTED_TYPES = new Set([
  'single',
  'multi',
  'grid',
  'agree',
  'text',
  'longtext',
  'info',
  'dropdown',
  'number',
  'boolean',
  'date',
  'slider',
  'nps',
  'rating',
  'ranking',
]);

function schemaOnlyFixtures(): string[] {
  return readdirSync(join(rootDir, 'fixtures/schema-only'))
    .filter((name) => /\.(yaml|yml|json)$/.test(name) && !name.endsWith('.expect.json'))
    .toSorted()
    .map((name) => join(rootDir, 'fixtures/schema-only', name))
    .filter((path) => {
      const def = loadFixture(path);
      return def.sections.every((section) => section.questions.every((question) => SUPPORTED_TYPES.has(question.type)));
    });
}

function validFixturePaths(): string[] {
  const paths = readdirSync(join(rootDir, 'fixtures/valid'))
    .filter((name) => /\.(yaml|yml|json)$/.test(name) && !name.endsWith('.expect.json'))
    .toSorted()
    .map((name) => join(rootDir, 'fixtures/valid', name));
  paths.push(...schemaOnlyFixtures());
  paths.push(join(rootDir, 'examples/sample-survey/survey.yaml'));
  return paths;
}

type Decision = { base: unknown; other?: string } | 'skip';

function randomText(random: () => number, minLength: number, maxLength: number): string {
  const lower = Math.max(1, minLength);
  const upper = Math.max(lower, Math.min(maxLength, lower + 12));
  const length = lower + randomInt(random, upper - lower + 1);
  const alphabet = 'abcdefghijklmnopqrstuvwxyz ';
  let text = '';
  for (let index = 0; index < length; index += 1) text += alphabet[randomInt(random, alphabet.length)];
  if (text.trim() === '') text = `a${text.slice(1)}`;
  return text;
}

function randomEmail(random: () => number, minLength: number, maxLength: number): string {
  const lower = Math.max(6, minLength);
  const upper = Math.max(lower, maxLength);
  const length = lower + randomInt(random, Math.min(12, upper - lower) + 1);
  return `${'a'.repeat(Math.max(1, length - 5))}@b.co`;
}

function generateAnswer(question: Question, random: () => number, required: boolean): Decision {
  if (!required && random() < 0.3) return 'skip';
  switch (question.type) {
    case 'single':
    case 'dropdown': {
      if (question.type === 'single' && question.other === true && random() < 0.2) {
        return { base: 'other', other: `text${randomInt(random, 1000)}` };
      }
      return { base: pick(random, question.options).value };
    }
    case 'multi': {
      const exclusive = question.options.filter((option) => option.exclusive === true);
      if (exclusive.length > 0 && random() < 0.3) {
        return { base: [pick(random, exclusive).value] };
      }
      const normal = question.options.filter((option) => option.exclusive !== true);
      const selected: string[] = [];
      for (const option of normal) {
        if (random() < 0.35) selected.push(option.value);
      }
      let other: string | undefined;
      if (question.other === true && random() < 0.25) {
        selected.push('other');
        other = `text${randomInt(random, 1000)}`;
      }
      if (selected.length === 0) {
        if (normal.length > 0) selected.push(pick(random, normal).value);
        else if (question.other === true) {
          selected.push('other');
          other = `text${randomInt(random, 1000)}`;
        }
      }
      if (random() < 0.5) selected.reverse();
      return other === undefined ? { base: selected } : { base: selected, other };
    }
    case 'grid': {
      const rows = required ? question.rows : question.rows.filter(() => random() < 0.7);
      const chosenRows = rows.length > 0 ? rows : [pick(random, question.rows)];
      const result: Record<string, unknown> = {};
      for (const row of chosenRows) {
        if (question.mode === 'single') {
          result[row.value] = pick(random, question.columns).value;
        } else {
          const columns = question.columns.filter(() => random() < 0.5);
          const chosenColumns = columns.length > 0 ? columns : [pick(random, question.columns)];
          const values = chosenColumns.map((column) => column.value);
          if (random() < 0.5) values.reverse();
          result[row.value] = values;
        }
      }
      return { base: result };
    }
    case 'agree':
      if (question.naOption !== undefined && random() < 0.2) return { base: 'na' };
      return { base: 1 + randomInt(random, 5) };
    case 'text':
    case 'longtext': {
      const minLength = question.minLength ?? 1;
      const maxLength = Math.min(question.maxLength ?? 5000, 5000);
      if (question.type === 'text' && question.format === 'email') {
        return { base: randomEmail(random, minLength, maxLength) };
      }
      return { base: randomText(random, minLength, maxLength) };
    }
    case 'number': {
      const min = question.min ?? 0;
      const max = question.max ?? min + 10;
      if (question.step !== undefined && question.step > 0) {
        const steps = Math.floor((max - min) / question.step);
        return { base: min + question.step * randomInt(random, steps + 1) };
      }
      return { base: min + random() * (max - min) };
    }
    case 'boolean':
      return { base: random() < 0.5 };
    case 'nps':
      return { base: randomInt(random, 11) };
    case 'rating':
      return { base: 1 + randomInt(random, question.max ?? 5) };
    case 'date':
      return { base: pick(random, ['2024-02-29', '2023-01-15', '2025-12-31']) };
    case 'slider': {
      const step = question.step ?? 1;
      const steps = Math.floor((question.max - question.min) / step);
      return { base: question.min + step * randomInt(random, steps + 1) };
    }
    case 'ranking': {
      const values = question.options.map((option) => option.value);
      for (let index = values.length - 1; index > 0; index -= 1) {
        const swapIndex = randomInt(random, index + 1);
        const temp = values[index]!;
        values[index] = values[swapIndex]!;
        values[swapIndex] = temp;
      }
      return { base: values };
    }
    case 'info':
      return 'skip';
    default:
      return 'skip';
  }
}

function randomHidden(def: SurveyDefinition, random: () => number): Record<string, string> {
  const hidden: Record<string, string> = {};
  for (const field of def.hidden ?? []) {
    if (random() < 0.25) continue;
    if (Array.isArray(field.values) && field.values.length > 0) {
      const values = field.values;
      hidden[field.id] = pick(random, values);
    } else {
      hidden[field.id] = `hidden${randomInt(random, 1000)}`;
    }
  }
  return hidden;
}

function runSequence(
  def: SurveyDefinition,
  random: () => number,
  hash: string,
  index: number,
): {
  status: string;
  hiddenTamper: boolean;
  optionTampers: number;
  optionTamperTypes: Record<string, number>;
  backRevisions: number;
  hiddenRetained: number;
} {
  const survey = createSurvey(def, {
    seed: randomInt(random, 1000000),
    hidden: randomHidden(def, random),
  });
  const questionsById = new Map<string, Question>();
  for (const section of def.sections) {
    for (const question of section.questions) questionsById.set(question.id, question);
  }
  const decided = new Map<string, Decision>();
  const answered = new Set<string>();
  let backRevisions = 0;

  function decide(question: Question): Decision {
    const existing = decided.get(question.id);
    if (existing !== undefined) return existing;
    const decision = generateAnswer(question, random, question.required === true);
    decided.set(question.id, decision);
    return decision;
  }

  let guard = 0;
  while (survey.getState().status === 'in-progress') {
    guard += 1;
    if (guard > 500) throw new Error(`parity: too many pages for ${def.id}`);
    for (let answerGuard = 0; answerGuard < 200; answerGuard += 1) {
      const state = survey.getState();
      let acted = false;
      for (const questionId of state.page.questions) {
        const question = questionsById.get(questionId);
        if (!question || question.type === 'info' || answered.has(questionId)) continue;
        const decision = decide(question);
        if (decision === 'skip') continue;
        survey.setAnswer(question.id, decision.base);
        if (decision.other !== undefined) survey.setAnswer(`${question.id}.other`, decision.other);
        answered.add(questionId);
        acted = true;
        break;
      }
      if (!acted) break;
    }
    if (survey.getState().canGoBack && random() < 0.4) {
      survey.back();
      const backState = survey.getState();
      const candidates = backState.page.questions.filter((id) => {
        const question = questionsById.get(id);
        return question !== undefined && question.type !== 'info';
      });
      if (candidates.length > 0) {
        const question = questionsById.get(pick(random, candidates))!;
        let decision = generateAnswer(question, random, true);
        if (decision !== 'skip' && question.type === 'single' && question.options.length > 0) {
          const current = backState.answers[question.id];
          if (decision.base === current) {
            const alternatives = question.options.filter((option) => option.value !== current);
            if (alternatives.length > 0) decision = { base: pick(random, alternatives).value };
          }
        }
        if (decision !== 'skip') {
          survey.setAnswer(question.id, decision.base);
          if (decision.other !== undefined) survey.setAnswer(`${question.id}.other`, decision.other);
          decided.set(question.id, decision);
          answered.add(question.id);
          backRevisions += 1;
        }
      }
    }
    const beforePage = JSON.stringify(survey.getState().page);
    const beforeProgress = JSON.stringify(survey.getState().progress);
    survey.next();
    const after = survey.getState();
    if (Object.keys(after.errors).length > 0) {
      throw new Error(
        `parity: validation errors in ${def.id} sequence ${index}: ${JSON.stringify(after.errors)} answers=${JSON.stringify(after.answers)}`,
      );
    }
    if (
      after.status === 'in-progress' &&
      JSON.stringify(after.page) === beforePage &&
      JSON.stringify(after.progress) === beforeProgress
    ) {
      throw new Error(`parity: stalled in ${def.id} sequence ${index}`);
    }
  }

  const finalAnswers = survey.getState().answers;
  const submission = survey.toSubmission(hash, index % 5 === 0 ? { client: { sequence: index } } : undefined);
  const validated = validateSubmission(def, submission);
  expect({ ok: validated.ok, def: def.id, index, issues: validated.ok ? [] : validated.issues }).toEqual({
    ok: true,
    def: def.id,
    index,
    issues: [],
  });

  let hiddenTamper = false;
  let hiddenRetained = 0;
  const optionTamperTypes: Record<string, number> = {};
  let optionTampers = 0;
  const path = resolvePath(def, submission.answers, submission.hidden);
  let hiddenCandidate: Question | undefined;
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (question.type === 'info') continue;
      if (!path.visible.has(question.id)) {
        hiddenCandidate ??= question;
        if (Object.hasOwn(finalAnswers, question.id) || Object.hasOwn(finalAnswers, `${question.id}.other`)) {
          hiddenRetained += 1;
        }
        continue;
      }
      let tamperedAnswers: Answers | undefined;
      let expectedPath: string | undefined;
      let expectedCode: string | undefined;
      if (question.type === 'single' || question.type === 'dropdown') {
        tamperedAnswers = { ...submission.answers, [question.id]: '__not_an_option__' };
        expectedPath = `/answers/${question.id}`;
        expectedCode = 'submission/option-not-in-list';
      } else if (question.type === 'multi') {
        tamperedAnswers = { ...submission.answers, [question.id]: ['__not_an_option__'] };
        expectedPath = `/answers/${question.id}/0`;
        expectedCode = 'submission/option-not-in-list';
      } else if (question.type === 'grid' && question.rows.length > 0) {
        const row = question.rows[0]!;
        tamperedAnswers = {
          ...submission.answers,
          [question.id]:
            question.mode === 'single' ? { [row.value]: '__not_an_option__' } : { [row.value]: ['__not_an_option__'] },
        };
        expectedPath =
          question.mode === 'single'
            ? `/answers/${question.id}/${row.value}`
            : `/answers/${question.id}/${row.value}/0`;
        expectedCode = 'submission/option-not-in-list';
      } else if (question.type === 'number' || question.type === 'slider') {
        tamperedAnswers = { ...submission.answers, [question.id]: '__not_a_number__' };
        expectedPath = `/answers/${question.id}`;
        expectedCode = 'submission/wrong-shape';
      } else if (question.type === 'boolean') {
        tamperedAnswers = { ...submission.answers, [question.id]: '__not_a_boolean__' };
        expectedPath = `/answers/${question.id}`;
        expectedCode = 'submission/wrong-shape';
      } else if (question.type === 'date') {
        tamperedAnswers = { ...submission.answers, [question.id]: '2026-02-30' };
        expectedPath = `/answers/${question.id}`;
        expectedCode = 'submission/invalid-date';
      } else if (question.type === 'nps' || question.type === 'rating') {
        tamperedAnswers = { ...submission.answers, [question.id]: '__not_a_number__' };
        expectedPath = `/answers/${question.id}`;
        expectedCode = 'submission/wrong-shape';
      } else if (question.type === 'ranking') {
        tamperedAnswers = { ...submission.answers, [question.id]: ['__not_an_option__'] };
        expectedPath = `/answers/${question.id}`;
        expectedCode = 'submission/invalid-ranking';
      }
      if (!tamperedAnswers || !expectedPath || !expectedCode) continue;
      const result = validateSubmission(def, { ...submission, answers: tamperedAnswers });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues.map((issue) => [issue.code, issue.path])).toContainEqual([expectedCode, expectedPath]);
      }
      optionTampers += 1;
      optionTamperTypes[question.type] = (optionTamperTypes[question.type] ?? 0) + 1;
    }
  }
  if (hiddenCandidate) {
    const tampered = {
      ...submission,
      answers: { ...submission.answers, [hiddenCandidate.id]: 'hidden-value' },
    };
    const result = validateSubmission(def, tampered);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.map((issue) => [issue.code, issue.path])).toContainEqual([
        'submission/hidden-answer',
        `/answers/${hiddenCandidate.id}`,
      ]);
    }
    hiddenTamper = true;
  }
  return {
    status: survey.getState().status,
    hiddenTamper,
    optionTampers,
    optionTamperTypes,
    backRevisions,
    hiddenRetained,
  };
}

test('parity: state-machine submissions are accepted and tampered submissions rejected', async () => {
  const fixtures = validFixturePaths();
  const totalIterations = fixtures.length * ITERATIONS_PER_FIXTURE;
  console.log(
    `parity seed=${PARITY_SEED} fixtures=${fixtures.length} iterationsPerFixture=${ITERATIONS_PER_FIXTURE} totalIterations=${totalIterations}`,
  );
  let totalHiddenTampered = 0;
  let totalOptionTampers = 0;
  const optionTamperTypes: Record<string, number> = {
    single: 0,
    multi: 0,
    grid: 0,
    dropdown: 0,
    number: 0,
    boolean: 0,
    date: 0,
    slider: 0,
    nps: 0,
    rating: 0,
    ranking: 0,
  };
  let totalBackRevisions = 0;
  let totalHiddenRetained = 0;
  let totalSequences = 0;
  for (let fixtureIndex = 0; fixtureIndex < fixtures.length; fixtureIndex += 1) {
    const path = fixtures[fixtureIndex]!;
    const def = loadFixture(path);
    const hash = await hashDefinition(def);
    for (let iteration = 0; iteration < ITERATIONS_PER_FIXTURE; iteration += 1) {
      const seed = PARITY_SEED + fixtureIndex * 1000003 + iteration;
      const random = seededRandom(seed);
      const result = runSequence(def, random, hash, iteration);
      if (result.hiddenTamper) totalHiddenTampered += 1;
      totalOptionTampers += result.optionTampers;
      for (const [type, count] of Object.entries(result.optionTamperTypes)) {
        optionTamperTypes[type] = (optionTamperTypes[type] ?? 0) + count;
      }
      totalBackRevisions += result.backRevisions;
      totalHiddenRetained += result.hiddenRetained;
      totalSequences += 1;
    }
  }
  console.log(
    `parity completed sequences=${totalSequences} hiddenTampered=${totalHiddenTampered} optionTampers=${totalOptionTampers} optionTamperTypes=${JSON.stringify(optionTamperTypes)} backRevisions=${totalBackRevisions} hiddenRetainedInState=${totalHiddenRetained}`,
  );
  expect(totalSequences).toBe(totalIterations);
  expect(totalSequences).toBeGreaterThanOrEqual(2000);
  expect(totalHiddenTampered).toBeGreaterThan(0);
  expect(totalOptionTampers).toBeGreaterThan(0);
  expect(optionTamperTypes.single).toBeGreaterThan(0);
  expect(optionTamperTypes.multi).toBeGreaterThan(0);
  expect(optionTamperTypes.grid).toBeGreaterThan(0);
  expect(optionTamperTypes.dropdown).toBeGreaterThan(0);
  expect(optionTamperTypes.number).toBeGreaterThan(0);
  expect(optionTamperTypes.boolean).toBeGreaterThan(0);
  expect(optionTamperTypes.date).toBeGreaterThan(0);
  expect(optionTamperTypes.slider).toBeGreaterThan(0);
  expect(optionTamperTypes.nps).toBeGreaterThan(0);
  expect(optionTamperTypes.rating).toBeGreaterThan(0);
  expect(optionTamperTypes.ranking).toBeGreaterThan(0);
  expect(totalBackRevisions).toBeGreaterThan(0);
  expect(totalHiddenRetained).toBeGreaterThan(0);
});

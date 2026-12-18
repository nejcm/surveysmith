import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Question, SurveyDefinition } from '../src/types.generated';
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

function validFixturePaths(): string[] {
  const paths = readdirSync(join(rootDir, 'fixtures/valid'))
    .filter((name) => /\.(yaml|yml|json)$/.test(name) && !name.endsWith('.expect.json'))
    .toSorted()
    .map((name) => join(rootDir, 'fixtures/valid', name));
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
  optionTamper: boolean;
  hiddenQuestionCount: number;
  optionQuestionCount: number;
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
    if (guard > 200) throw new Error(`parity: too many pages for ${def.id}`);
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

  const submission = survey.toSubmission(hash, index % 5 === 0 ? { client: { sequence: index } } : undefined);
  const validated = validateSubmission(def, submission);
  expect({ ok: validated.ok, def: def.id, index, issues: validated.ok ? [] : validated.issues }).toEqual({
    ok: true,
    def: def.id,
    index,
    issues: [],
  });

  let hiddenTamper = false;
  let optionTamper = false;
  let hiddenQuestionCount = 0;
  let optionQuestionCount = 0;
  const path = resolvePath(def, submission.answers, submission.hidden);
  let hiddenCandidate: Question | undefined;
  let optionCandidate: Question | undefined;
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (question.type === 'info') continue;
      if (!path.visible.has(question.id)) {
        hiddenQuestionCount += 1;
        hiddenCandidate ??= question;
        continue;
      }
      if (
        optionCandidate === undefined &&
        (question.type === 'single' ||
          question.type === 'dropdown' ||
          question.type === 'multi' ||
          question.type === 'grid')
      ) {
        if (question.type !== 'grid' || question.rows.length > 0) {
          optionQuestionCount += 1;
          optionCandidate = question;
        }
      }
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
  if (optionCandidate) {
    if (optionCandidate.type === 'single' || optionCandidate.type === 'dropdown') {
      const tampered = {
        ...submission,
        answers: { ...submission.answers, [optionCandidate.id]: '__not_an_option__' },
      };
      const result = validateSubmission(def, tampered);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues.map((issue) => [issue.code, issue.path])).toContainEqual([
          'submission/option-not-in-list',
          `/answers/${optionCandidate.id}`,
        ]);
      }
      optionTamper = true;
    } else if (optionCandidate.type === 'multi') {
      const tampered = {
        ...submission,
        answers: { ...submission.answers, [optionCandidate.id]: ['__not_an_option__'] },
      };
      const result = validateSubmission(def, tampered);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues.map((issue) => [issue.code, issue.path])).toContainEqual([
          'submission/option-not-in-list',
          `/answers/${optionCandidate.id}/0`,
        ]);
      }
      optionTamper = true;
    } else if (optionCandidate.type === 'grid') {
      const row = optionCandidate.rows[0];
      if (row !== undefined) {
        const invalid = '__not_an_option__';
        const value = optionCandidate.mode === 'single' ? invalid : [invalid];
        const tampered = {
          ...submission,
          answers: {
            ...submission.answers,
            [optionCandidate.id]: { [row.value]: value },
          },
        };
        const result = validateSubmission(def, tampered);
        expect(result.ok).toBe(false);
        if (!result.ok) {
          expect(result.issues.map((issue) => [issue.code, issue.path])).toContainEqual([
            'submission/option-not-in-list',
            optionCandidate.mode === 'single'
              ? `/answers/${optionCandidate.id}/${row.value}`
              : `/answers/${optionCandidate.id}/${row.value}/0`,
          ]);
        }
        optionTamper = true;
      }
    }
  }
  return {
    status: survey.getState().status,
    hiddenTamper,
    optionTamper,
    hiddenQuestionCount,
    optionQuestionCount,
  };
}

test('parity: state-machine submissions are accepted and tampered submissions rejected', async () => {
  const fixtures = validFixturePaths();
  const totalIterations = fixtures.length * ITERATIONS_PER_FIXTURE;
  console.log(
    `parity seed=${PARITY_SEED} fixtures=${fixtures.length} iterationsPerFixture=${ITERATIONS_PER_FIXTURE} totalIterations=${totalIterations}`,
  );
  let totalHiddenTampered = 0;
  let totalOptionTampered = 0;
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
      if (result.optionTamper) totalOptionTampered += 1;
      totalSequences += 1;
    }
  }
  console.log(
    `parity completed sequences=${totalSequences} hiddenTampered=${totalHiddenTampered} optionTampered=${totalOptionTampered}`,
  );
  expect(totalSequences).toBe(totalIterations);
  expect(totalSequences).toBeGreaterThanOrEqual(2000);
  expect(totalHiddenTampered).toBeGreaterThan(0);
  expect(totalOptionTampered).toBeGreaterThan(0);
});

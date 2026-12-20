import type { Question, QuestionGrid, QuestionMulti, SurveyDefinition } from './types.generated.js';
import type { Answers, HiddenValues, Issue, QuestionType, Submission, SubmissionMeta } from './types.js';
import { BUILTIN_TYPE_NAMES } from './types.js';
import {
  answerIssue,
  codePointLength,
  declaredHidden,
  escapePointerSegment,
  isPlainObject,
  ownProp,
  setOwn,
} from './record.js';
import {
  defaultIsEmpty,
  findCustomType,
  isOtherEnabled,
  otherTextValue,
  type AnswerLookupContext,
} from './answer-state.js';
import { validateQuestionValue, validateRequiredAnswer } from './answers.js';
import { buildTypeRegistry } from './question-types.js';
import { indexDefinition, type DefinitionIndex } from './references.js';
import { resolvePath } from './path.js';

export type ValidateSubmissionOptions = {
  maxClientBytes?: number;
  types?: readonly QuestionType[];
};

export type SubmissionValidationResult =
  | { ok: true; clean: Submission }
  | { ok: false; issues: Issue[]; truncated?: true };

type KeyTarget = { kind: 'question'; question: Question } | { kind: 'other'; question: Question };

declare const TextEncoder: { new (): { encode(input: string): Uint8Array } };

const MAX_SUBMISSION_ISSUES = 100;
const TOP_LEVEL_KEYS: ReadonlySet<string> = new Set([
  'schemaVersion',
  'surveyId',
  'definitionHash',
  'answers',
  'hidden',
  'meta',
]);
const META_KEYS: ReadonlySet<string> = new Set(['outcome', 'prefilled', 'startToken', 'client']);

function classifyKey(key: string, index: DefinitionIndex): KeyTarget | null {
  const direct = index.questionsById.get(key);
  if (direct) {
    if (direct.question.type === 'info') return null;
    return { kind: 'question', question: direct.question };
  }
  const dot = key.indexOf('.');
  if (dot <= 0 || key.slice(dot + 1) !== 'other') return null;
  const base = index.questionsById.get(key.slice(0, dot));
  if (!base) return null;
  const question = base.question;
  if ((question.type === 'single' || question.type === 'multi') && isOtherEnabled(question)) {
    return { kind: 'other', question };
  }
  return null;
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).length;
}

function validOtherText(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return trimmed !== '' && codePointLength(trimmed) <= 5000;
}

function validatePrefilledEntry(
  def: SurveyDefinition,
  prefilled: Record<string, unknown>,
  key: string,
  target: KeyTarget,
  types: readonly QuestionType[] | undefined,
  add: (code: string, path: string) => void,
): void {
  const keyPath = `/meta/prefilled/${escapePointerSegment(key)}`;
  const value = ownProp(prefilled, key);
  if (value === undefined) {
    add('submission/invalid-metadata', keyPath);
    return;
  }
  if (target.kind === 'other') {
    if (!validOtherText(value)) add('submission/invalid-metadata', keyPath);
    return;
  }
  const question = target.question;
  const temp: Answers = {};
  setOwn(temp, question.id, value);
  const context: AnswerLookupContext = { def, hidden: {}, types };
  const issues = validateQuestionValue(question, temp, { root: '/meta/prefilled', context }).filter(
    (issue) => issue.code !== 'submission/missing-other' && issue.code !== 'submission/other-not-selected',
  );
  if (issues.length > 0) add('submission/invalid-metadata', keyPath);
}

function orderMulti(question: QuestionMulti, values: readonly unknown[]): string[] {
  const selected = new Set(values);
  const result = question.options.map((option) => option.value).filter((value) => selected.has(value));
  if (isOtherEnabled(question) && selected.has('other')) result.push('other');
  return result;
}

function normalizeGrid(question: QuestionGrid, raw: Record<string, unknown>): Record<string, unknown> | null {
  const clean: Record<string, unknown> = {};
  for (const row of question.rows) {
    const value = ownProp(raw, row.value);
    if (value === undefined) continue;
    if (question.mode === 'single') {
      if (typeof value !== 'string' || value === '') continue;
      setOwn(clean, row.value, value);
      continue;
    }
    if (!Array.isArray(value) || value.length === 0) continue;
    const remaining = new Set<unknown>(value);
    const ordered: string[] = [];
    for (const column of question.columns) {
      if (remaining.has(column.value)) {
        ordered.push(column.value);
        remaining.delete(column.value);
      }
    }
    if (ordered.length > 0) setOwn(clean, row.value, ordered);
  }
  return Object.keys(clean).length > 0 ? clean : null;
}

function normalizeQuestionAnswer(
  question: Question,
  answers: Answers,
  out: Answers,
  types: readonly QuestionType[] | undefined,
): void {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return;
  switch (question.type) {
    case 'single': {
      if (typeof raw !== 'string' || raw === '') return;
      if (raw === 'other' && isOtherEnabled(question)) {
        const text = otherTextValue(answers, id);
        if (text === undefined) return;
        setOwn(out, id, raw);
        setOwn(out, `${id}.other`, text);
        return;
      }
      setOwn(out, id, raw);
      return;
    }
    case 'multi': {
      if (!Array.isArray(raw) || raw.length === 0) return;
      const ordered = orderMulti(question, raw);
      if (ordered.length === 0) return;
      if (ordered.includes('other')) {
        if (!isOtherEnabled(question)) return;
        const text = otherTextValue(answers, id);
        if (text === undefined) return;
        setOwn(out, id, ordered);
        setOwn(out, `${id}.other`, text);
        return;
      }
      setOwn(out, id, ordered);
      return;
    }
    case 'grid': {
      if (!isPlainObject(raw)) return;
      const clean = normalizeGrid(question, raw);
      if (clean) setOwn(out, id, clean);
      return;
    }
    case 'agree':
      setOwn(out, id, raw);
      return;
    case 'text':
    case 'longtext':
      if (typeof raw !== 'string' || raw.trim() === '') return;
      setOwn(out, id, raw);
      return;
    case 'dropdown':
    case 'date':
      if (typeof raw !== 'string' || raw === '') return;
      setOwn(out, id, raw);
      return;
    case 'number':
    case 'slider':
    case 'nps':
    case 'rating':
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return;
      setOwn(out, id, raw === 0 ? 0 : raw);
      return;
    case 'ranking':
      if (!Array.isArray(raw) || raw.length === 0) return;
      setOwn(out, id, raw.slice());
      return;
    case 'boolean':
      if (typeof raw !== 'boolean') return;
      setOwn(out, id, raw);
      return;
    case 'info':
      return;
    default: {
      const custom = findCustomType(question, types);
      if (!custom || (custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw))) return;
      setOwn(out, id, raw);
    }
  }
}

export function buildVisibleAnswers(
  def: SurveyDefinition,
  visible: ReadonlySet<string>,
  answers: Answers,
  types?: readonly QuestionType[],
): Answers {
  const out: Answers = {};
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (!visible.has(question.id) || question.type === 'info') continue;
      normalizeQuestionAnswer(question, answers, out, types);
    }
  }
  return out;
}

function normalizePrefilled(meta: Record<string, unknown>, index: DefinitionIndex): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const prefilled = ownProp(meta, 'prefilled');
  if (!isPlainObject(prefilled)) return out;
  for (const key of Object.keys(prefilled)) {
    const target = classifyKey(key, index);
    if (!target) continue;
    const value = ownProp(prefilled, key);
    if (target.kind === 'other') {
      if (typeof value === 'string') setOwn(out, key, value.trim());
      continue;
    }
    let normalized = value;
    if (target.question.type === 'multi' && Array.isArray(value)) normalized = orderMulti(target.question, value);
    else if (target.question.type === 'ranking' && Array.isArray(value)) normalized = value.slice();
    else if (target.question.type === 'grid' && isPlainObject(value))
      normalized = normalizeGrid(target.question, value) ?? {};
    setOwn(out, key, normalized);
  }
  return out;
}

function validateSubmissionChecked(
  def: SurveyDefinition,
  submission: unknown,
  options: ValidateSubmissionOptions,
  types: readonly QuestionType[] | undefined,
): SubmissionValidationResult {
  const issues: Issue[] = [];
  let truncated = false;
  const record = (issue: Issue): void => {
    if (issues.length >= MAX_SUBMISSION_ISSUES) {
      truncated = true;
      return;
    }
    issues.push(issue);
  };
  const add = (code: string, path: string): void => {
    record(answerIssue(code, path, code.slice(code.indexOf('/') + 1)));
  };
  const fail = (): SubmissionValidationResult =>
    truncated ? { ok: false, issues, truncated: true } : { ok: false, issues };
  const shape = (path: string): void => {
    add('submission/invalid-shape', path);
  };

  if (!isPlainObject(submission)) {
    shape('');
    return fail();
  }

  for (const key of Object.keys(submission)) {
    if (truncated) break;
    if (!TOP_LEVEL_KEYS.has(key)) shape('');
  }
  const readMap = (key: string): Record<string, unknown> | null => {
    if (!Object.hasOwn(submission, key)) {
      shape(`/${key}`);
      return null;
    }
    const value = ownProp(submission, key);
    if (!isPlainObject(value)) {
      shape(`/${key}`);
      return null;
    }
    return value;
  };
  if (!Object.hasOwn(submission, 'schemaVersion')) shape('/schemaVersion');
  else if (ownProp(submission, 'schemaVersion') !== 1) {
    add('submission/schema-version', '/schemaVersion');
  }
  if (!Object.hasOwn(submission, 'surveyId')) shape('/surveyId');
  else if (ownProp(submission, 'surveyId') !== def.id) {
    add('submission/survey-mismatch', '/surveyId');
  }
  if (!Object.hasOwn(submission, 'definitionHash')) shape('/definitionHash');
  else if (typeof ownProp(submission, 'definitionHash') !== 'string') shape('/definitionHash');

  const answers = readMap('answers');
  const hidden = readMap('hidden');
  const meta = readMap('meta');
  const index = indexDefinition(def);
  let clientJson: string | undefined;

  if (meta) {
    for (const key of Object.keys(meta)) {
      if (truncated) break;
      if (!META_KEYS.has(key)) shape(`/meta/${escapePointerSegment(key)}`);
    }
    const outcome = ownProp(meta, 'outcome');
    if (outcome !== 'complete' && outcome !== 'screen-out') {
      add('submission/invalid-metadata', '/meta/outcome');
    }
    if (Object.hasOwn(meta, 'prefilled')) {
      const prefilled = ownProp(meta, 'prefilled');
      if (!isPlainObject(prefilled)) {
        add('submission/invalid-metadata', '/meta/prefilled');
      } else {
        for (const key of Object.keys(prefilled)) {
          if (truncated) break;
          const target = classifyKey(key, index);
          if (!target) {
            add('submission/invalid-metadata', `/meta/prefilled/${escapePointerSegment(key)}`);
            continue;
          }
          validatePrefilledEntry(def, prefilled, key, target, types, add);
        }
      }
    }
    if (Object.hasOwn(meta, 'startToken') && typeof ownProp(meta, 'startToken') !== 'string') {
      add('submission/invalid-metadata', '/meta/startToken');
    }
    if (Object.hasOwn(meta, 'client')) {
      const client = ownProp(meta, 'client');
      if (!isPlainObject(client)) {
        add('submission/wrong-shape', '/meta/client');
      } else {
        let serialized: string | undefined;
        try {
          serialized = JSON.stringify(client);
        } catch {
          serialized = undefined;
        }
        if (typeof serialized !== 'string' || !serialized.startsWith('{')) {
          add('submission/wrong-shape', '/meta/client');
        } else {
          const limit = options.maxClientBytes ?? 4096;
          if (utf8Bytes(serialized) > limit) {
            add('submission/client-too-large', '/meta/client');
          } else {
            clientJson = serialized;
          }
        }
      }
    }
  }

  if (hidden) {
    for (const key of Object.keys(hidden)) {
      if (truncated) break;
      const keyPath = `/hidden/${escapePointerSegment(key)}`;
      const field = index.hiddenById.get(key);
      if (!field) {
        add('submission/unknown-hidden', keyPath);
        continue;
      }
      const value = ownProp(hidden, key);
      if (typeof value !== 'string' || value.length === 0) {
        record(
          answerIssue(
            'submission/wrong-shape',
            keyPath,
            'Expected non-empty string.',
            `Send a non-empty string for ${key}`,
          ),
        );
        continue;
      }
      if (field.values !== undefined && !(Array.isArray(field.values) && field.values.includes(value))) {
        add('submission/unknown-hidden-value', keyPath);
      }
    }
  }

  let visible: Set<string> | null = null;
  if (answers && hidden) {
    const safeHidden = declaredHidden(def, hidden as HiddenValues);
    const path = resolvePath(def, answers, safeHidden, types);
    visible = path.visible;
    if (meta) {
      const outcome = ownProp(meta, 'outcome');
      if ((outcome === 'complete' || outcome === 'screen-out') && outcome !== path.end) {
        add('submission/invalid-metadata', '/meta/outcome');
      }
    }
    for (const key of Object.keys(answers)) {
      if (truncated) break;
      const keyPath = `/answers/${escapePointerSegment(key)}`;
      const target = classifyKey(key, index);
      if (!target) {
        add('submission/unknown-id', keyPath);
        continue;
      }
      if (!path.visible.has(target.question.id)) {
        add('submission/hidden-answer', keyPath);
      }
    }
    const context: AnswerLookupContext = { def, hidden: safeHidden, types };
    for (const entry of index.questionsById.values()) {
      if (truncated) break;
      const question = entry.question;
      if (!path.visible.has(question.id) || question.type === 'info') continue;
      if (!BUILTIN_TYPE_NAMES.has(question.type) && !findCustomType(question, types)) {
        record(
          answerIssue('submission/invalid-value', `/answers/${escapePointerSegment(question.id)}`, 'invalid-value'),
        );
        continue;
      }
      for (const issue of validateQuestionValue(question, answers, { root: '/answers', context })) record(issue);
      if (truncated) break;
      for (const issue of validateRequiredAnswer(question, answers, { root: '/answers', context })) record(issue);
    }
  }

  if (issues.length > 0 || !answers || !hidden || !meta || !visible) return fail();

  const cleanAnswers = buildVisibleAnswers(def, visible, answers, types);
  const cleanHidden = declaredHidden(def, hidden as HiddenValues);
  const metaClean: SubmissionMeta = {
    outcome: ownProp(meta, 'outcome') as 'complete' | 'screen-out',
    prefilled: normalizePrefilled(meta, index),
    client: clientJson === undefined ? {} : (JSON.parse(clientJson) as Record<string, unknown>),
  };
  if (Object.hasOwn(meta, 'startToken')) metaClean.startToken = ownProp(meta, 'startToken') as string;
  const clean: Submission = {
    schemaVersion: 1,
    surveyId: def.id,
    definitionHash: ownProp(submission, 'definitionHash') as string,
    answers: cleanAnswers,
    hidden: cleanHidden,
    meta: metaClean,
  };
  return { ok: true, clean };
}

export function validateSubmission(
  def: SurveyDefinition,
  submission: unknown,
  options: ValidateSubmissionOptions = {},
): SubmissionValidationResult {
  const types = options.types;
  buildTypeRegistry(types ?? []);
  try {
    return validateSubmissionChecked(def, submission, options, types);
  } catch {
    return {
      ok: false,
      issues: [answerIssue('submission/invalid-shape', '', 'Invalid.', 'Bad shape')],
    };
  }
}

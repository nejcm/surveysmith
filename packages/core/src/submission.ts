import type { Question, SurveyDefinition } from './types.generated.js';
import type { Answers, HiddenValues, Issue, QuestionType, Submission, SubmissionMeta } from './types.js';
import {
  answerIssue,
  codePointLength,
  declaredHidden,
  escapePointerSegment,
  isPlainObject,
  ownProp,
  setOwn,
} from './record.js';
import { builtinType, isDisplay } from './builtin-types.js';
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
    if (isDisplay(direct.question)) return null;
    return { kind: 'question', question: direct.question };
  }
  const dot = key.indexOf('.');
  if (dot <= 0 || key.slice(dot + 1) !== 'other') return null;
  const base = index.questionsById.get(key.slice(0, dot));
  if (!base) return null;
  const question = base.question;
  if (builtinType(question.type)?.other && isOtherEnabled(question)) {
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

function normalizeQuestionAnswer(
  question: Question,
  answers: Answers,
  out: Answers,
  types: readonly QuestionType[] | undefined,
): void {
  const id = question.id;
  const raw = ownProp(answers, id);
  if (raw === undefined) return;
  const builtin = builtinType(question.type);
  if (!builtin) {
    const custom = findCustomType(question, types);
    if (!custom || (custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw))) return;
    setOwn(out, id, raw);
    return;
  }
  const value = builtin.clean(raw, question);
  if (value === undefined) return;
  if (builtin.other?.(value) && isOtherEnabled(question)) {
    const text = otherTextValue(answers, id);
    if (text === undefined) return;
    setOwn(out, id, value);
    setOwn(out, `${id}.other`, text);
    return;
  }
  setOwn(out, id, value);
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
      if (!visible.has(question.id) || isDisplay(question)) continue;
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
    const canonical = builtinType(target.question.type)?.canonical;
    setOwn(out, key, canonical ? canonical(value, target.question) : value);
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
      if (!path.visible.has(question.id) || isDisplay(question)) continue;
      if (!builtinType(question.type) && !findCustomType(question, types)) {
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

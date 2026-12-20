import type { Question, QuestionGrid, SurveyDefinition } from '../types.generated.js';
import type { Answers, Issue, QuestionType } from '../types.js';
import { answerIssue, codePointLength, escapePointerSegment, isPlainObject, ownProp, setOwn } from '../record.js';
import { defaultIsEmpty, findCustomType, isOtherEnabled } from '../answer-state.js';
import { validateQuestionValue } from '../answers.js';
import { builtinType } from '../builtin-types.js';
import { canonicalJson } from '../hash.js';
import { indexDefinition } from '../references.js';
import { resolvePath } from '../path.js';

export const PREFILL_WARNING_LENGTH = 2000;
export const PREFILL_ISSUE_LIMIT = 100;

export type ParsePrefillResult = {
  answers: Answers;
  rejected: Issue[];
  rejectedCount: number;
  truncated?: true;
};

export type BuildPrefillUrlOptions = {
  onWarning?: (message: string) => void;
};

function prefillIssue(code: string, path: string, hint?: string): Issue {
  return answerIssue(code, path, code.slice(code.indexOf('/') + 1), hint);
}

function keyPath(key: string): string {
  return `/prefill/${escapePointerSegment(key)}`;
}

function keyForPath(path: string): string {
  const rest = path.startsWith('/prefill/') ? path.slice('/prefill/'.length) : path;
  const slash = rest.indexOf('/');
  return slash === -1 ? rest : rest.slice(0, slash);
}

function ownStrings(list: readonly unknown[]): Set<string> {
  const strings = new Set<string>();
  for (let position = 0; position < list.length; position += 1) {
    const value = ownProp(list, String(position));
    if (typeof value === 'string') strings.add(value);
  }
  return strings;
}

function selectsOther(question: Question, value: unknown): boolean {
  if (builtinType(question.type)?.other?.(value) !== true) return false;
  return !Array.isArray(value) || ownStrings(value).has('other');
}

function isVisible(
  def: SurveyDefinition,
  accepted: Answers,
  questionId: string,
  types?: readonly QuestionType[],
): boolean {
  return resolvePath(def, accepted, {}, types).visible.has(questionId);
}

function validateBase(
  def: SurveyDefinition,
  question: Question,
  raw: unknown,
  hasOther: boolean,
  rawOther: unknown,
  accepted: Answers,
  types?: readonly QuestionType[],
): Issue[] {
  const temp: Answers = types?.length ? { ...accepted } : {};
  setOwn(temp, question.id, raw);
  if (hasOther) setOwn(temp, `${question.id}.other`, rawOther);
  return validateQuestionValue(question, temp, {
    root: '/prefill',
    context: { def, hidden: {}, types },
  }).filter((issue) => issue.code !== 'submission/other-not-selected');
}

function otherTextIssues(id: string, value: unknown, path: string): Issue[] {
  if (typeof value !== 'string') {
    return [prefillIssue('submission/wrong-shape', path, `a string for ${id}.other`)];
  }
  const trimmed = value.trim();
  if (trimmed === '') {
    return [prefillIssue('submission/missing-other', path, `Provide ${id}.other text`)];
  }
  if (codePointLength(trimmed) > 5000) {
    return [prefillIssue('submission/too-long', path, 'At most 5000 characters')];
  }
  return [];
}

type Coercer<Q extends Question = Question> = (raw: unknown, question: Q) => unknown;

const nonEmptyString: Coercer = (raw) => (typeof raw === 'string' && raw !== '' ? raw : undefined);
const nonBlankString: Coercer = (raw) => (typeof raw === 'string' && raw.trim() !== '' ? raw : undefined);
const finiteNumber: Coercer = (raw) =>
  typeof raw === 'number' && Number.isFinite(raw) ? (raw === 0 ? 0 : raw) : undefined;

function orderedSubset(selected: ReadonlySet<string>, choices: readonly { value: string }[]): string[] {
  return choices.map((choice) => choice.value).filter((value) => selected.has(value));
}

function coerceGrid(raw: unknown, question: QuestionGrid): unknown {
  if (!isPlainObject(raw)) return undefined;
  const normalized: Record<string, unknown> = {};
  let answered = false;
  for (const row of question.rows) {
    if (!Object.hasOwn(raw, row.value)) continue;
    const rowValue = ownProp(raw, row.value);
    if (question.mode === 'single') {
      if (typeof rowValue !== 'string' || rowValue === '') continue;
      setOwn(normalized, row.value, rowValue);
      answered = true;
      continue;
    }
    if (!Array.isArray(rowValue) || rowValue.length === 0) continue;
    const ordered = orderedSubset(ownStrings(rowValue), question.columns);
    if (ordered.length > 0) {
      setOwn(normalized, row.value, ordered);
      answered = true;
    }
  }
  return answered ? normalized : undefined;
}

// Kept apart from submission normalization on purpose: prefill rules differ (multi with an authored `other` option).
const PREFILL_COERCERS: { readonly [T in Question['type']]: Coercer<Extract<Question, { type: T }>> | undefined } = {
  single: nonEmptyString,
  multi(raw, question) {
    if (!Array.isArray(raw) || raw.length === 0) return undefined;
    const selected = ownStrings(raw);
    const ordered = orderedSubset(selected, question.options);
    if (isOtherEnabled(question) && selected.has('other')) ordered.push('other');
    return ordered.length > 0 ? ordered : undefined;
  },
  grid: coerceGrid,
  agree: (raw) => (typeof raw === 'number' || raw === 'na' ? raw : undefined),
  text: nonBlankString,
  longtext: nonBlankString,
  info: undefined,
  dropdown: nonEmptyString,
  number: finiteNumber,
  boolean: (raw) => (typeof raw === 'boolean' ? raw : undefined),
  date: nonEmptyString,
  slider: finiteNumber,
  nps: finiteNumber,
  rating: finiteNumber,
  ranking: (raw) => (Array.isArray(raw) && raw.length > 0 ? raw.slice() : undefined),
};

function prefillCoercer(type: string): Coercer | undefined {
  return typeof type === 'string' && Object.hasOwn(PREFILL_COERCERS, type)
    ? (PREFILL_COERCERS[type as Question['type']] as Coercer | undefined)
    : undefined;
}

function invalidPrefill(): ParsePrefillResult {
  return {
    answers: {},
    rejected: [prefillIssue('submission/prefill-invalid', '/prefill', 'Rebuild the link with buildPrefillUrl')],
    rejectedCount: 1,
  };
}

export function buildPrefillUrl(
  def: SurveyDefinition,
  answers: Answers,
  baseUrl: string,
  options: BuildPrefillUrlOptions = {},
): string {
  const hashIndex = baseUrl.indexOf('#');
  const base = hashIndex === -1 ? baseUrl : baseUrl.slice(0, hashIndex);
  const link = `${base}#prefill=${encodeURIComponent(canonicalJson(answers))}`;
  if (link.length > PREFILL_WARNING_LENGTH) {
    options.onWarning?.(`Prefill URL for "${def.id}" is ${link.length} characters (over ${PREFILL_WARNING_LENGTH}).`);
  }
  return link;
}

export function parsePrefill(
  def: SurveyDefinition,
  urlFragment: string,
  types?: readonly QuestionType[],
): ParsePrefillResult {
  if (typeof urlFragment !== 'string') return { answers: {}, rejected: [], rejectedCount: 0 };
  let fragment = urlFragment;
  if (fragment.startsWith('#')) fragment = fragment.slice(1);
  if (fragment === '' || !fragment.startsWith('prefill=')) {
    return { answers: {}, rejected: [], rejectedCount: 0 };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeURIComponent(fragment.slice('prefill='.length)));
  } catch {
    return invalidPrefill();
  }
  if (!isPlainObject(parsed)) return invalidPrefill();

  const index = indexDefinition(def);
  const accepted: Answers = {};
  const rejected: Issue[] = [];
  const seen = new Set<string>();
  const rejectedKnownKeys = new Set<string>();
  let rejectedUnknownKeys = 0;
  let truncated = false;
  const consumed = new Set<string>();
  const record = (entry: Issue): void => {
    const marker = `${entry.code}\u0000${entry.path}`;
    if (seen.has(marker)) return;
    seen.add(marker);
    if (rejected.length >= PREFILL_ISSUE_LIMIT) {
      truncated = true;
      return;
    }
    rejected.push(entry);
  };
  const recordKnown = (entry: Issue): void => {
    rejectedKnownKeys.add(keyForPath(entry.path));
    record(entry);
  };
  const recordKnownAll = (issues: Issue[]): void => {
    for (const entry of issues) recordKnown(entry);
  };

  for (const entry of index.questionsById.values()) {
    const question = entry.question;
    const custom = findCustomType(question, types);
    const coerce = custom ? undefined : prefillCoercer(question.type);
    if (!custom && !coerce) continue;
    if (Object.hasOwn(parsed, question.id)) {
      consumed.add(question.id);
      const path = keyPath(question.id);
      const raw = ownProp(parsed, question.id);
      if (!isVisible(def, accepted, question.id, types)) {
        recordKnown(prefillIssue('submission/hidden-answer', path, 'Do not prefill hidden answers'));
      } else {
        const otherKey = `${question.id}.other`;
        const hasOther = isOtherEnabled(question) && Object.hasOwn(parsed, otherKey);
        const issues = validateBase(
          def,
          question,
          raw,
          hasOther,
          hasOther ? ownProp(parsed, otherKey) : undefined,
          accepted,
          types,
        );
        if (issues.length > 0) {
          recordKnownAll(issues);
        } else if (custom) {
          if (!(custom.isEmpty ? custom.isEmpty(raw) : defaultIsEmpty(raw))) setOwn(accepted, question.id, raw);
        } else if (coerce) {
          const normalized = coerce(raw, question);
          if (normalized !== undefined) setOwn(accepted, question.id, normalized);
        }
      }
    }

    if (!isOtherEnabled(question)) continue;
    const otherKey = `${question.id}.other`;
    if (!Object.hasOwn(parsed, otherKey)) continue;
    consumed.add(otherKey);
    const path = keyPath(otherKey);
    const rawOther = ownProp(parsed, otherKey);
    if (!isVisible(def, accepted, question.id, types)) {
      recordKnown(prefillIssue('submission/hidden-answer', path, 'Do not prefill hidden answers'));
      continue;
    }
    const acceptedSelectsOther = selectsOther(question, ownProp(accepted, question.id));
    const rawBaseSelectsOther =
      Object.hasOwn(parsed, question.id) && selectsOther(question, ownProp(parsed, question.id));
    if (acceptedSelectsOther) {
      const issues = otherTextIssues(question.id, rawOther, path);
      if (issues.length > 0) recordKnownAll(issues);
      else setOwn(accepted, otherKey, (rawOther as string).trim());
      continue;
    }
    if (rawBaseSelectsOther) {
      const issues = otherTextIssues(question.id, rawOther, path);
      if (issues.length > 0) recordKnownAll(issues);
      else recordKnown(prefillIssue('submission/other-not-selected', path, `Select Other for ${question.id}`));
      continue;
    }
    if (typeof rawOther === 'string' && rawOther.trim() === '') continue;
    recordKnown(prefillIssue('submission/other-not-selected', path, `Select Other for ${question.id}`));
  }

  for (const key of Object.keys(parsed)) {
    if (consumed.has(key)) continue;
    rejectedUnknownKeys += 1;
    if (rejected.length >= PREFILL_ISSUE_LIMIT) {
      truncated = true;
      continue;
    }
    record(prefillIssue('submission/unknown-id', keyPath(key), 'Use a question id from the definition'));
  }

  const result: ParsePrefillResult = {
    answers: accepted,
    rejected,
    rejectedCount: rejectedKnownKeys.size + rejectedUnknownKeys,
  };
  if (truncated) result.truncated = true;
  return result;
}

import { describe, expect, test } from 'bun:test';
import type { Condition, Issue, Question, QuestionType, Submission, SurveyDefinition } from '../src/index';
import { builtinTypes, createSurvey, defineQuestionType, evaluate, validateSubmission } from '../src/index';
import { validateDefinition } from '../src/validate';
import { parsePrefill } from '../src/agent';

type Row = { name: string; question: Question; types?: readonly QuestionType[] };

const abc = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C' },
];
const gridShape = {
  rows: [
    { value: 'r1', label: 'R1' },
    { value: 'r2', label: 'R2' },
  ],
  columns: [
    { value: 'c1', label: 'C1' },
    { value: 'c2', label: 'C2' },
  ],
};

function q(question: Record<string, unknown>): Question {
  return { id: 'q', title: 'Q', ...question } as unknown as Question;
}

const builtinRows: Row[] = [
  { name: 'single', question: q({ type: 'single', options: abc }) },
  { name: 'single with Other', question: q({ type: 'single', options: abc, other: true }) },
  {
    name: 'single with authored other option, Other off',
    question: q({ type: 'single', options: [...abc, { value: 'other', label: 'Other' }] }),
  },
  { name: 'multi', question: q({ type: 'multi', options: abc }) },
  { name: 'multi with Other', question: q({ type: 'multi', options: abc, other: true }) },
  {
    name: 'multi with exclusive option',
    question: q({ type: 'multi', options: [...abc, { value: 'none', label: 'None', exclusive: true }] }),
  },
  {
    name: 'multi with authored other option, Other off',
    question: q({ type: 'multi', options: [...abc, { value: 'other', label: 'Other' }] }),
  },
  { name: 'grid single', question: q({ type: 'grid', mode: 'single', ...gridShape }) },
  { name: 'grid multi', question: q({ type: 'grid', mode: 'multi', ...gridShape }) },
  { name: 'agree', question: q({ type: 'agree' }) },
  { name: 'agree with naOption', question: q({ type: 'agree', naOption: { label: 'N/A' } }) },
  { name: 'text', question: q({ type: 'text' }) },
  { name: 'text email minLength 3', question: q({ type: 'text', format: 'email', minLength: 3 }) },
  { name: 'longtext', question: q({ type: 'longtext' }) },
  { name: 'info', question: q({ type: 'info' }) },
  { name: 'dropdown', question: q({ type: 'dropdown', options: abc }) },
  { name: 'dropdown with schema-invalid Other', question: q({ type: 'dropdown', options: abc, other: true }) },
  { name: 'number', question: q({ type: 'number' }) },
  { name: 'number min 1 max 9 step 2', question: q({ type: 'number', min: 1, max: 9, step: 2 }) },
  { name: 'boolean', question: q({ type: 'boolean' }) },
  { name: 'date', question: q({ type: 'date' }) },
  { name: 'slider min 0 max 10', question: q({ type: 'slider', min: 0, max: 10 }) },
  { name: 'nps', question: q({ type: 'nps' }) },
  { name: 'rating', question: q({ type: 'rating' }) },
  { name: 'rating max 7', question: q({ type: 'rating', max: 7 }) },
  { name: 'ranking', question: q({ type: 'ranking', options: abc }) },
];

const sparse: unknown[] = [];
sparse[1] = 'a';

const builtinCorpus: unknown[] = [
  undefined,
  null,
  '',
  '  ',
  'a',
  'zz',
  'other',
  'na',
  0,
  -0,
  1,
  3,
  7,
  11,
  2.5,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  true,
  false,
  [],
  ['a'],
  ['a', 'a'],
  ['b', 'a'],
  ['a', 'other'],
  ['other'],
  ['none', 'a'],
  [1],
  sparse,
  ['c', 'b', 'a'],
  {},
  { r1: 'c1' },
  { r1: ['c2', 'c1'] },
  { zz: 'c1' },
  { r1: '' },
  { r1: [] },
  { r2: 'c2', r1: 'c1' },
  { r2: ['c1'], r1: ['c2', 'c1'] },
  '2024-02-29',
  '2023-02-30',
  'a@b.co',
];

function show(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (typeof value === 'number') return Object.is(value, -0) ? '-0' : String(value);
  if (typeof value === 'string') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${Array.from({ length: value.length }, (_, index) => (index in value ? show(value[index]) : '<hole>')).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .map((key) => `${JSON.stringify(key)}:${show(record[key])}`)
      .join(',')}}`;
  }
  return String(value);
}

function issueText(issue: Issue): string {
  const text = `${issue.code}@${issue.path}`;
  return issue.code === 'submission/invalid-value' ? `${text}:${JSON.stringify(issue.message)}` : text;
}

function codes(issues: readonly Issue[]): string {
  return issues.length === 0 ? '-' : issues.map(issueText).join(' ');
}

function isJsonRepresentable(value: unknown): boolean {
  if (value === undefined || Object.is(value, -0)) return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value))
    return (
      Array.from({ length: value.length }, (_, i) => i in value).every(Boolean) && value.every(isJsonRepresentable)
    );
  if (typeof value === 'object' && value !== null) return Object.values(value).every(isJsonRepresentable);
  return true;
}

function selectsOtherLiteral(value: unknown): boolean {
  return value === 'other' || (Array.isArray(value) && value.includes('other'));
}

function definition(question: Question): SurveyDefinition {
  return { schemaVersion: 1, id: 'contract', title: 'Contract', sections: [{ id: 's', questions: [question] }] };
}

function submission(answers: Record<string, unknown>, prefilled: Record<string, unknown> = {}): unknown {
  return {
    schemaVersion: 1,
    surveyId: 'contract',
    definitionHash: 'h',
    answers,
    hidden: {},
    meta: { outcome: 'complete', prefilled },
  };
}

function withOther(question: Question, value: unknown): Record<string, unknown> {
  const answers: Record<string, unknown> = { q: value };
  if ((question as { other?: unknown }).other === true && selectsOtherLiteral(value)) answers['q.other'] = ' txt ';
  return answers;
}

function submitResult(
  def: SurveyDefinition,
  input: unknown,
  types: readonly QuestionType[] | undefined,
  pick: (clean: Submission) => unknown,
): string {
  const result = validateSubmission(def, input, { types });
  return result.ok ? `ok ${show(pick(result.clean))}` : codes(result.issues);
}

function valueReport(row: Row, value: unknown): string {
  const { question, types } = row;
  const optional = definition({ ...question, required: false } as Question);
  const required = definition({ ...question, required: true } as Question);

  const survey = createSurvey(required, { seed: 1, types });
  survey.setAnswer('q', value);
  survey.setAnswer('q.other', '  txt  ');
  const stored = survey.getState();
  const draft = survey.toSubmission('h').answers;
  const answered = evaluate(
    { q: 'q', answered: true },
    { def: optional, answers: stored.answers, visible: new Set(['q']), types },
  );
  survey.next();
  const after = survey.getState();
  const nextIssues = Object.values(after.errors).flat();

  const answers = withOther(question, value);
  const submit = submitResult(optional, submission(answers), types, (clean) => clean.answers);
  const requiredSubmit = validateSubmission(required, submission(answers), { types });
  const missingRequired =
    !requiredSubmit.ok && requiredSubmit.issues.some((issue) => issue.code === 'submission/missing-required');
  const prefilled = submitResult(optional, submission({}, answers), types, (clean) => clean.meta.prefilled);

  const parts = [
    `set ${show(stored.answers)} answered=${stored.progress.answered} cond=${answered}`,
    `draft ${show(draft)}`,
    `next ${after.status} ${codes(nextIssues)}`,
    `submit ${submit}${missingRequired ? ' required=missing' : ''}`,
    `meta ${prefilled}`,
  ];
  if (isJsonRepresentable(value)) {
    const parsed = parsePrefill(optional, `#prefill=${encodeURIComponent(JSON.stringify(answers))}`, types);
    parts.push(`prefill ${show(parsed.answers)} ${codes(parsed.rejected)}`);
  }
  const facade = builtinTypes.find((entry) => entry.type === question.type);
  if (facade) {
    const messages = facade.validate(value, question, { def: optional, answers: {}, hidden: {} });
    parts.push(`facade ${messages === null ? 'null' : messages.join(' ')} empty=${facade.isEmpty?.(value)}`);
  }
  return `${show(value)}\n  ${parts.join('\n  ')}`;
}

function rowReport(row: Row, corpus: readonly unknown[]): string {
  const order = createSurvey(definition(row.question), { seed: 1, types: row.types }).getOptionOrder('q');
  return [`optionOrder ${show(order)}`, ...corpus.map((value) => valueReport(row, value))].join('\n');
}

describe('built-in type contract', () => {
  test('every built-in type has a table row', () => {
    const covered = new Set<string>(builtinRows.map((row) => row.question.type));
    expect(builtinTypes.map((entry) => entry.type).filter((type) => !covered.has(type))).toEqual([]);
    expect(builtinTypes).toHaveLength(15);
  });

  for (const row of builtinRows) {
    test(row.name, () => {
      expect(rowReport(row, builtinCorpus)).toMatchSnapshot();
    });
  }
});

const conditionTargets: Record<
  Question['type'],
  { question: Question; literal: string | number | boolean; answer: unknown }
> = {
  single: { question: q({ type: 'single', options: abc }), literal: 'a', answer: 'a' },
  multi: { question: q({ type: 'multi', options: abc }), literal: 'a', answer: ['a'] },
  grid: { question: q({ type: 'grid', mode: 'single', ...gridShape }), literal: 'c1', answer: { r1: 'c1' } },
  agree: { question: q({ type: 'agree' }), literal: 3, answer: 3 },
  text: { question: q({ type: 'text' }), literal: 'abc', answer: 'abc' },
  longtext: { question: q({ type: 'longtext' }), literal: 'abc', answer: 'abc' },
  info: { question: q({ type: 'info' }), literal: 'x', answer: 'x' },
  dropdown: { question: q({ type: 'dropdown', options: abc }), literal: 'a', answer: 'a' },
  number: { question: q({ type: 'number' }), literal: 3, answer: 3 },
  boolean: { question: q({ type: 'boolean' }), literal: true, answer: true },
  date: { question: q({ type: 'date' }), literal: '2024-01-01', answer: '2024-01-01' },
  slider: { question: q({ type: 'slider', min: 0, max: 10 }), literal: 3, answer: 3 },
  nps: { question: q({ type: 'nps' }), literal: 5, answer: 5 },
  rating: { question: q({ type: 'rating' }), literal: 3, answer: 3 },
  ranking: { question: q({ type: 'ranking', options: abc }), literal: 'a', answer: ['a', 'b', 'c'] },
};

const operators = ['eq', 'ne', 'in', 'notIn', 'gt', 'gte', 'lt', 'lte', 'contains', 'answered'] as const;

function leaf(operator: (typeof operators)[number], literal: string | number | boolean): Condition {
  if (operator === 'answered') return { q: 'q', answered: true };
  if (operator === 'in' || operator === 'notIn') return { q: 'q', [operator]: [literal] } as Condition;
  return { q: 'q', [operator]: literal } as Condition;
}

const probeLiterals = ['zz', 99, true] as const;

function conditionDefinition(question: Question, condition: Condition): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'contract',
    title: 'Contract',
    sections: [
      { id: 's1', questions: [{ ...question, required: true } as Question] },
      { id: 's2', questions: [{ id: 'gated', type: 'info', title: 'Gated', visibleIf: condition }] },
    ],
  };
}

function definitionCodes(question: Question, condition: Condition): string {
  const root = '/sections/1/questions/0/visibleIf';
  const issues = validateDefinition(conditionDefinition(question, condition))
    .filter((issue) => issue.path.startsWith(root))
    .map((issue) => ({ ...issue, path: issue.path.slice(root.length) }));
  return codes(issues);
}

function conditionReport(type: Question['type']): string {
  const { question, literal, answer } = conditionTargets[type];
  const visible = new Set(['q']);
  return operators
    .map((operator) => {
      const condition = leaf(operator, literal);
      const def = conditionDefinition(question, condition);
      const onAnswered = evaluate(condition, { def, answers: { q: answer }, visible });
      const onEmpty = evaluate(condition, { def, answers: {}, visible });
      const probes = (operator === 'answered' ? [] : probeLiterals).map(
        (probe) => `${show(probe)}: ${definitionCodes(question, leaf(operator, probe))}`,
      );
      return [
        `${operator} ${show(literal)}: ${definitionCodes(question, condition)} answered=${onAnswered} unanswered=${onEmpty}`,
        ...probes,
      ].join(' | ');
    })
    .join('\n');
}

describe('condition operator contract', () => {
  test('every built-in type has a condition target', () => {
    expect(builtinTypes.map((entry) => entry.type).toSorted()).toEqual(Object.keys(conditionTargets).toSorted());
  });

  for (const type of Object.keys(conditionTargets) as Question['type'][]) {
    test(type, () => {
      expect(conditionReport(type)).toMatchSnapshot();
    });
  }
});

const tag = defineQuestionType({
  type: 'tag',
  validate: (value) => (typeof value === 'string' && value.startsWith('#') ? null : ['needs a hash', 'second message']),
  isEmpty: (value) => value === undefined || value === '#',
});
const plain = defineQuestionType({
  type: 'plain',
  validate: (value) => (value === 'x' ? [] : ['not x']),
});
const boom = defineQuestionType({
  type: 'boom',
  validate: () => {
    throw new Error('boom');
  },
});
const weird = defineQuestionType({
  type: 'weird',
  validate: () => 'not an array' as unknown as string[],
});
const prototypeNamed = ['constructor', '__proto__', 'hasOwnProperty'].map((type) =>
  defineQuestionType({ type, validate: (value) => (value === 'x' ? null : ['not x']) }),
);
const customTypes = [tag, plain, boom, weird, ...prototypeNamed];

const customRows: Row[] = [
  ...customTypes.map((type) => ({
    name: `registered ${type.type}`,
    question: q({ type: type.type }),
    types: customTypes,
  })),
  { name: 'unregistered ghost', question: q({ type: 'ghost' }), types: customTypes },
  ...prototypeNamed.map((type) => ({
    name: `unregistered ${type.type}`,
    question: q({ type: type.type }),
    types: [tag],
  })),
];

const customCorpus: unknown[] = [undefined, null, '', '#', '#x', 'x', 0, [], {}];

function issueMessages(issues: readonly Issue[]): string[] {
  return issues.map((issue) => issue.message);
}

describe('custom type contract', () => {
  for (const row of customRows) {
    test(row.name, () => {
      expect(rowReport(row, customCorpus)).toMatchSnapshot();
    });
  }

  test('custom validator messages reach page errors and submission issues verbatim', () => {
    const def = definition(q({ type: 'tag' }));
    const survey = createSurvey(def, { types: [tag] });
    survey.setAnswer('q', 'x');
    survey.next();
    expect(issueMessages(survey.getState().errors.q ?? [])).toEqual(['needs a hash', 'second message']);
    const result = validateSubmission(def, submission({ q: 'x' }), { types: [tag] });
    expect(!result.ok && issueMessages(result.issues)).toEqual(['needs a hash', 'second message']);
  });

  test('registration rejects duplicates, built-in shadowing and bad shapes', () => {
    const def = definition(q({ type: 'tag' }));
    const shadow = defineQuestionType({ type: 'single', validate: () => null });
    for (const types of [[tag, tag], [shadow]]) {
      expect(() => createSurvey(def, { types })).toThrow(TypeError);
      expect(() => validateSubmission(def, submission({}), { types })).toThrow(TypeError);
    }
    expect(() => createSurvey(def, { types: [tag, tag] })).toThrow('Duplicate type "tag"');
    expect(() => createSurvey(def, { types: [shadow] })).toThrow('Duplicate type "single"');
    expect(() => defineQuestionType({ type: ' ', validate: () => null })).toThrow('Bad question type');
    expect(() => defineQuestionType({ type: 'x' } as unknown as QuestionType)).toThrow('Bad question type');
  });
});

function storedAfterSet(question: Question, value: unknown): unknown {
  const survey = createSurvey(definition(question));
  survey.setAnswer('q', value);
  return Object.hasOwn(survey.getState().answers, 'q') ? survey.getState().answers.q : 'cleared';
}

function missingOtherReport(question: Question, value: unknown): string {
  const def = definition({ ...question, required: true } as Question);
  const survey = createSurvey(def, { seed: 1 });
  survey.setAnswer('q', value);
  const answered = survey.getState().progress.answered;
  survey.next();
  const submit = validateSubmission(def, submission({ q: value }));
  const parsed = parsePrefill(def, `#prefill=${encodeURIComponent(JSON.stringify({ q: value }))}`);
  return [
    `${question.type} ${show(value)} answered=${answered}`,
    `  next ${survey.getState().status} ${codes(Object.values(survey.getState().errors).flat())}`,
    `  submit ${submit.ok ? `ok ${show(submit.clean.answers)}` : codes(submit.issues)}`,
    `  prefill ${show(parsed.answers)} ${codes(parsed.rejected)}`,
  ].join('\n');
}

describe('Other selected without Other text', () => {
  test('single and multi with Other', () => {
    const single = q({ type: 'single', options: abc, other: true });
    const multi = q({ type: 'multi', options: abc, other: true });
    const report = [
      missingOtherReport(single, 'other'),
      missingOtherReport(multi, ['other']),
      missingOtherReport(multi, ['a', 'other']),
    ].join('\n');
    expect(report).toMatchSnapshot();
  });
});

describe('base behaviours preserved on purpose', () => {
  test('Q1: multi with an authored other option and Other off drops the whole answer from clean answers', () => {
    const options = [...abc, { value: 'other', label: 'Other' }];
    const multi = definition(q({ type: 'multi', options }));
    const single = definition(q({ type: 'single', options }));
    const multiResult = validateSubmission(multi, submission({ q: ['a', 'other'] }));
    const singleResult = validateSubmission(single, submission({ q: 'other' }));
    expect(multiResult.ok && multiResult.clean.answers).toEqual({});
    expect(singleResult.ok && singleResult.clean.answers).toEqual({ q: 'other' });
  });

  test('Q2: setAnswer clears by a different rule than emptiness', () => {
    expect(storedAfterSet(q({ type: 'text' }), '  ')).toBe('  ');
    expect(storedAfterSet(q({ type: 'grid', mode: 'single', ...gridShape }), { r1: '' })).toEqual({ r1: '' });
    expect(storedAfterSet(q({ type: 'dropdown', options: abc }), [])).toBe('cleared');
    expect(storedAfterSet(q({ type: 'single', options: abc }), [])).toEqual([]);
  });

  test('Q3: agree passes any defined value through submission normalization', () => {
    const survey = createSurvey(definition(q({ type: 'agree' })));
    survey.setAnswer('q', 'zz');
    expect(survey.toSubmission('h').answers).toEqual({ q: 'zz' });
    const numeric = createSurvey(definition(q({ type: 'number' })));
    numeric.setAnswer('q', 'zz');
    expect(numeric.toSubmission('h').answers).toEqual({});
  });

  test('Q4: schema-invalid Other on a dropdown is honoured by validation and ignored by answer state', () => {
    const def = definition(q({ type: 'dropdown', options: abc, other: true, required: true }));
    const survey = createSurvey(def);
    survey.setAnswer('q', 'other');
    expect(survey.getState().progress.answered).toBe(1);
    survey.next();
    expect(codes(Object.values(survey.getState().errors).flat())).toBe('submission/missing-other@/answers/q.other');
    const result = validateSubmission(def, submission({ q: 'other', 'q.other': 'txt' }));
    expect(!result.ok && codes(result.issues)).toBe('submission/unknown-id@/answers/q.other');
  });
});

import type { HiddenField, Question, QuestionGrid, Section, SurveyDefinition } from './types.generated.js';
import { builtinType, isOtherEnabled } from './builtin-types.js';

type QuestionEntry = {
  question: Question;
  index: number;
  sectionIndex: number;
  questionIndex: number;
};

export type DefinitionIndex = {
  def: SurveyDefinition;
  questionsById: Map<string, QuestionEntry>;
  sectionsById: Map<string, { section: Section; index: number }>;
  hiddenById: Map<string, HiddenField>;
  sectionStart: number[];
  sectionEnd: number[];
};

export function indexDefinition(def: SurveyDefinition): DefinitionIndex {
  const questionsById = new Map<string, QuestionEntry>();
  const sectionsById = new Map<string, { section: Section; index: number }>();
  const hiddenById = new Map<string, HiddenField>();
  const sectionStart: number[] = [];
  const sectionEnd: number[] = [];
  let questionIndex = 0;

  def.sections.forEach((section, sectionIndex) => {
    if (!sectionsById.has(section.id)) sectionsById.set(section.id, { section, index: sectionIndex });
    sectionStart.push(questionIndex);
    section.questions.forEach((question, localQuestionIndex) => {
      if (!questionsById.has(question.id)) {
        questionsById.set(question.id, {
          question,
          index: questionIndex,
          sectionIndex,
          questionIndex: localQuestionIndex,
        });
      }
      questionIndex += 1;
    });
    sectionEnd.push(questionIndex);
  });

  for (const field of def.hidden ?? []) {
    if (!hiddenById.has(field.id)) hiddenById.set(field.id, field);
  }

  return { def, questionsById, sectionsById, hiddenById, sectionStart, sectionEnd };
}

export type Target =
  | { kind: 'question'; entry: QuestionEntry; question: Question }
  | { kind: 'grid-row'; entry: QuestionEntry; grid: QuestionGrid; rowValue: string }
  | { kind: 'other'; entry: QuestionEntry; question: Question }
  | { kind: 'hidden'; field: HiddenField; id: string };

type ReferenceErrorCode =
  | 'logic/unknown-question'
  | 'logic/unknown-hidden'
  | 'logic/unknown-grid-row'
  | 'logic/unknown-other';

export type ResolveReferenceResult = { ok: true; target: Target } | { ok: false; code: ReferenceErrorCode };

export function resolveReference(index: DefinitionIndex, q: string): ResolveReferenceResult {
  if (q.startsWith('hidden.')) {
    const id = q.slice('hidden.'.length);
    const field = index.hiddenById.get(id);
    if (!field) return { ok: false, code: 'logic/unknown-hidden' };
    return { ok: true, target: { kind: 'hidden', field, id } };
  }

  const dot = q.indexOf('.');
  if (dot === -1) {
    const entry = index.questionsById.get(q);
    if (!entry) return { ok: false, code: 'logic/unknown-question' };
    return { ok: true, target: { kind: 'question', entry, question: entry.question } };
  }

  const baseId = q.slice(0, dot);
  const suffix = q.slice(dot + 1);
  const entry = index.questionsById.get(baseId);
  if (!entry) return { ok: false, code: 'logic/unknown-question' };

  if (entry.question.type === 'grid') {
    const row = entry.question.rows.find((candidate) => candidate.value === suffix);
    if (!row) return { ok: false, code: 'logic/unknown-grid-row' };
    return { ok: true, target: { kind: 'grid-row', entry, grid: entry.question, rowValue: suffix } };
  }

  if (suffix === 'other') {
    const question = entry.question;
    if (builtinType(question.type)?.other && isOtherEnabled(question)) {
      return { ok: true, target: { kind: 'other', entry, question } };
    }
    return { ok: false, code: 'logic/unknown-other' };
  }

  return { ok: false, code: 'logic/unknown-grid-row' };
}

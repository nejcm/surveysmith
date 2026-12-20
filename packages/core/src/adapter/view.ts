import type { LocalizedText, Question, Section, SurveyDefinition } from '../types.generated.js';
import type { Progress } from '../types.js';

export type HeadingTag = 'h3' | 'h4';

export const RENDERABLE_TYPE_NAMES = Object.freeze([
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
] as const);

export type RenderableType = (typeof RENDERABLE_TYPE_NAMES)[number];
export type RenderableQuestion = Extract<Question, { type: RenderableType }>;

export const RENDERABLE_TYPES: ReadonlySet<string> = new Set(RENDERABLE_TYPE_NAMES);

export const AGREE_LABELS: readonly string[] = Object.freeze([
  'Strongly disagree',
  'Disagree',
  'Neutral',
  'Agree',
  'Strongly agree',
]);

export function resolveLocalizedText(value: LocalizedText | undefined, locale?: string): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  if (locale !== undefined && Object.hasOwn(record, locale) && typeof record[locale] === 'string') {
    return record[locale] as string;
  }
  if (Object.hasOwn(record, 'en') && typeof record.en === 'string') return record.en;
  for (const key of Object.keys(record)) {
    const candidate = record[key];
    if (typeof candidate === 'string') return candidate;
  }
  return '';
}

export function progressText(progress: Progress): string {
  return `Page ${progress.currentPage} of ${progress.totalPages} · ${progress.answered} of ${progress.total} answered`;
}

export function markAttr(mark: boolean): 'true' | undefined {
  return mark ? 'true' : undefined;
}

export type QuestionMaps = {
  questionMap: Map<string, RenderableQuestion>;
  sectionMap: Map<string, Section>;
  sectionByQuestion: Map<string, string>;
};

export function buildQuestionMaps(def: SurveyDefinition): QuestionMaps {
  const questionMap = new Map<string, RenderableQuestion>();
  const sectionMap = new Map<string, Section>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id)) {
        questionMap.set(question.id, question as RenderableQuestion);
        sectionByQuestion.set(question.id, section.id);
      }
    }
  }
  return { questionMap, sectionMap, sectionByQuestion };
}

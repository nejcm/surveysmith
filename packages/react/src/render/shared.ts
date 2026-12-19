import type { Answers, Issue, LocalizedText, Progress, Question, State, SurveyDefinition } from '@surveysmith/core';

export type HeadingTag = 'h3' | 'h4';

const RENDERABLE_TYPE_NAMES = [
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
] as const;

export type RenderableType = (typeof RENDERABLE_TYPE_NAMES)[number];
export type RenderableQuestion = Extract<Question, { type: RenderableType }>;

export const AGREE_LABELS = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];

const ERROR_MESSAGES: Record<string, string> = {
  'submission/missing-required': 'Answer this question.',
  'submission/option-not-in-list': 'Choose one of the available options.',
  'submission/wrong-shape': 'Enter a valid answer.',
  'submission/too-short': 'The answer is too short.',
  'submission/too-long': 'The answer is too long.',
  'submission/invalid-format': 'Enter a valid email address.',
  'submission/exclusive-conflict': 'Choose either an exclusive option or other options, not both.',
  'submission/other-not-selected': 'Select Other before entering Other text.',
  'submission/missing-other': 'Enter text for Other.',
  'submission/out-of-range': 'Choose a value in the allowed range.',
  'submission/step-mismatch': 'Choose a value on an allowed step.',
  'submission/invalid-date': 'Enter a real date in YYYY-MM-DD format.',
  'submission/unknown-row-key': 'Choose an option for this row.',
  'submission/invalid-ranking': 'Rank every item once in the order you prefer.',
  'submission/invalid-value': 'Enter a valid answer.',
};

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

export function errorMessage(issue: Issue): string {
  return ERROR_MESSAGES[issue.code] ?? (issue.message !== '' ? issue.message : 'Check this answer.');
}

export function progressText(progress: Progress): string {
  return `Page ${progress.currentPage} of ${progress.totalPages} · ${progress.answered} of ${progress.total} answered`;
}

export type RenderInput = {
  def: SurveyDefinition;
  state: State;
  rankingStatus?: Record<string, string>;
  locale?: string;
  unstyled?: boolean;
  prefilled?: Answers;
  rejectedCount?: number;
  optionOrder?: (questionId: string) => string[];
  submitting?: boolean;
  submitError?: string | null;
  exitHook?: boolean;
  skipAnimations?: boolean;
  pageKey?: number;
};

export function markAttr(mark: boolean): 'true' | undefined {
  return mark ? 'true' : undefined;
}

export type QuestionMaps = {
  questionMap: Map<string, RenderableQuestion>;
  sectionMap: Map<string, SurveyDefinition['sections'][number]>;
  sectionByQuestion: Map<string, string>;
};

export function buildQuestionMaps(def: SurveyDefinition): QuestionMaps {
  const questionMap = new Map<string, RenderableQuestion>();
  const sectionMap = new Map<string, SurveyDefinition['sections'][number]>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id)) {
        questionMap.set(question.id, question as RenderableQuestion);
      }
      if (!sectionByQuestion.has(question.id)) sectionByQuestion.set(question.id, section.id);
    }
  }
  return { questionMap, sectionMap, sectionByQuestion };
}

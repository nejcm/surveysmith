import type { Answers, State, SurveyDefinition } from '@surveysmith/core';

export {
  AGREE_LABELS,
  buildQuestionMaps,
  errorMessage,
  markAttr,
  progressText,
  resolveLocalizedText,
} from '@surveysmith/core/adapter';
export type { HeadingTag, QuestionMaps, RenderableQuestion, RenderableType } from '@surveysmith/core/adapter';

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

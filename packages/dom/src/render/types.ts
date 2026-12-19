import type { Answers, Issue, Question, State, SurveyDefinition } from '@surveysmith/core';
import type { VNode, VNodeChild } from '../vdom.js';

export type RendererContext = {
  question: Omit<Question, 'type'> & { type: string };
  value: unknown;
  setAnswer(value: unknown): void;
  errors: readonly Issue[];
  prefilled: boolean;
};

export type Renderer = (ctx: RendererContext) => {
  el: HTMLElement;
  update(ctx: RendererContext): void;
  focus(): void;
};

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
};

export type TreeInput = RenderInput & {
  customControl?: (question: Question, chrome: QuestionChrome, id: string) => VNode;
};

export type HeadingTag = 'h3' | 'h4';

export const RENDERABLE_TYPE_NAMES = [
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

type RenderableType = (typeof RENDERABLE_TYPE_NAMES)[number];

export type RenderableQuestion = Extract<Question, { type: RenderableType }>;

export type QuestionChrome = {
  id: string;
  prefix: string;
  errors: Issue[];
  prefilled: boolean;
  titleChildren: VNodeChild[];
  descriptionNode: VNode | null;
  prefilledNode: VNode | null;
  errorNode: VNode | null;
  describedBy: string | undefined;
  required: boolean;
};

import type { ComponentType } from 'react';
import type { Question, SurveyDefinition } from '@surveysmith/core';
import type { QuestionRendererProps } from './context.js';
import type { RenderableQuestion, RenderableType } from './shared.js';
import { AgreeRenderer } from './types/agree.js';
import { BooleanRenderer } from './types/boolean.js';
import { DateRenderer } from './types/date.js';
import { DropdownRenderer } from './types/dropdown.js';
import { GridRenderer } from './types/grid.js';
import { InfoRenderer } from './types/info.js';
import { LongtextRenderer } from './types/longtext.js';
import { MultiRenderer } from './types/multi.js';
import { NumberRenderer } from './types/number.js';
import { NpsRenderer } from './types/nps.js';
import { RankingRenderer } from './types/ranking.js';
import { RatingRenderer } from './types/rating.js';
import { SingleRenderer } from './types/single.js';
import { SliderRenderer } from './types/slider.js';
import { TextRenderer } from './types/text.js';

export type QuestionRenderer = ComponentType<QuestionRendererProps>;

export const QUESTION_RENDERERS: Partial<Record<RenderableType, QuestionRenderer>> = {
  single: SingleRenderer,
  multi: MultiRenderer,
  grid: GridRenderer,
  agree: AgreeRenderer,
  text: TextRenderer,
  longtext: LongtextRenderer,
  info: InfoRenderer,
  dropdown: DropdownRenderer,
  number: NumberRenderer,
  boolean: BooleanRenderer,
  date: DateRenderer,
  slider: SliderRenderer,
  nps: NpsRenderer,
  rating: RatingRenderer,
  ranking: RankingRenderer,
};

export function rendererFor(type: string): QuestionRenderer | undefined {
  if (!Object.hasOwn(QUESTION_RENDERERS, type)) return undefined;
  return QUESTION_RENDERERS[type as RenderableType];
}

export function assertRenderable(def: SurveyDefinition): void {
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (rendererFor(question.type) === undefined) {
        throw new Error(`surveysmith: unsupported question type "${question.type}" for question "${question.id}"`);
      }
    }
  }
}

export const RENDERABLE_TYPES: ReadonlySet<string> = new Set(Object.keys(QUESTION_RENDERERS));

export function isRenderableQuestion(question: Question): question is RenderableQuestion {
  return RENDERABLE_TYPES.has(question.type);
}

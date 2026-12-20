import type { ComponentType } from 'react';
import type { Question, QuestionType, SurveyDefinition } from '@surveysmith/core';
import { RENDERABLE_TYPES, RENDERABLE_TYPE_NAMES } from '@surveysmith/core/adapter';
import type { QuestionRendererProps, Renderer } from './context.js';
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

function isComponent(value: unknown): boolean {
  if (typeof value === 'function') return true;
  if (!value || typeof value !== 'object' || !('$$typeof' in value)) return false;
  const kind = value.$$typeof;
  return (
    kind === Symbol.for('react.memo') || kind === Symbol.for('react.forward_ref') || kind === Symbol.for('react.lazy')
  );
}

const builtInTypeNames: readonly string[] = RENDERABLE_TYPE_NAMES;

export function assertRenderable(
  def: SurveyDefinition,
  renderers?: Readonly<Record<string, Renderer>>,
  types?: readonly QuestionType[],
): void {
  for (const type of Object.keys(renderers ?? {})) {
    if (builtInTypeNames.includes(type))
      throw new TypeError(`surveysmith: cannot override built-in renderer "${type}"`);
  }
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (builtInTypeNames.includes(question.type)) continue;
      if (!renderers || !Object.hasOwn(renderers, question.type) || !isComponent(renderers[question.type])) {
        throw new Error(
          `surveysmith: unsupported question type "${question.type}" for question "${question.id}" (missing renderer)`,
        );
      }
      if (!types?.some((type) => type.type === question.type)) {
        throw new TypeError(`surveysmith: missing validator for "${question.type}" on question "${question.id}"`);
      }
    }
  }
}

export { RENDERABLE_TYPES };

export function isRenderableQuestion(question: Question): question is RenderableQuestion {
  return builtInTypeNames.includes(question.type);
}

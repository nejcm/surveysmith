import type { QuestionType, SurveyDefinition } from '@nejcm/surveysmith-core';
import { RENDERABLE_TYPE_NAMES } from '@nejcm/surveysmith-core/adapter';
import type { Renderer } from './types.js';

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
      if (!renderers || !Object.hasOwn(renderers, question.type) || typeof renderers[question.type] !== 'function') {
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

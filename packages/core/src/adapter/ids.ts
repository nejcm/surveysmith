import type { SurveyDefinition } from '../types.generated.js';

export function surveyPrefix(def: SurveyDefinition): string {
  return `sv-${def.id}`;
}

export function optionInputId(def: SurveyDefinition, questionId: string, optionIndex: number): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${optionIndex}`;
}

export function otherOptionId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-other-option`;
}

export function otherInputId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-other`;
}

export function sliderNoneId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-none`;
}

export function textInputId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-input`;
}

export function agreeInputId(def: SurveyDefinition, questionId: string, value: number | 'na'): string {
  return `${surveyPrefix(def)}-${questionId}-${value}`;
}

export function gridInputId(def: SurveyDefinition, questionId: string, rowValue: string, columnIndex: number): string {
  return `${surveyPrefix(def)}-${questionId}-${rowValue}-col-${columnIndex}`;
}

export function rankingMoveId(
  def: SurveyDefinition,
  questionId: string,
  index: number,
  direction: 'up' | 'down',
): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${index}-${direction}`;
}

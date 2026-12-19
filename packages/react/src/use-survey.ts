import type { State, Survey, SurveyDefinition, SurveyOptions } from '@surveysmith/core';
import { createSurvey } from '@surveysmith/core';
import { useState, useSyncExternalStore } from 'react';

export type UseSurveyResult = {
  survey: Survey;
  state: State;
};

export function useSurvey(definition: SurveyDefinition, options: SurveyOptions = {}): UseSurveyResult {
  const [survey] = useState(() => createSurvey(definition, options));
  const state = useSyncExternalStore(survey.subscribe, survey.getState, survey.getState);
  return { survey, state };
}

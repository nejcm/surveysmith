import type { State, Survey, SurveyDefinition, SurveyOptions } from '@nejcm/surveysmith-core';
import { createSurvey } from '@nejcm/surveysmith-core';
import { useMemo, useState, useSyncExternalStore } from 'react';
import { definitionKey } from './definition-key.js';

export type UseSurveyResult = {
  survey: Survey;
  state: State;
};

export function useSurvey(definition: SurveyDefinition, options: SurveyOptions = {}): UseSurveyResult {
  const key = useMemo(() => definitionKey(definition), [definition]);
  const [entry, setEntry] = useState(() => ({ key, survey: createSurvey(definition, options) }));
  let active = entry;
  if (entry.key !== key) {
    active = { key, survey: createSurvey(definition, options) };
    setEntry(active);
  }
  const state = useSyncExternalStore(active.survey.subscribe, active.survey.getState, active.survey.getState);
  return { survey: active.survey, state };
}

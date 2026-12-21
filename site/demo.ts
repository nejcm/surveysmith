import type { SurveyDefinition } from '@nejcm/surveysmith-core';
import { mount } from '@nejcm/surveysmith-dom';
import definition from './survey.json';

mount(document.getElementById('demo')!, definition as SurveyDefinition, {
  onSubmit({ answers }) {
    document.getElementById('receipt')!.textContent = 'Local submission ' + JSON.stringify(answers);
  },
});

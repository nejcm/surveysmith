import type { SurveyDefinition } from '@surveysmith/core';
import { mount } from '@surveysmith/dom';
import definition from './survey.json';

mount(document.getElementById('demo')!, definition as SurveyDefinition, {
  onSubmit({ answers }) {
    document.getElementById('receipt')!.textContent = 'Local submission ' + JSON.stringify(answers);
  },
});

import type { Question, QuestionSingle, State, Survey, SurveyDefinition, SurveyOptions } from '@surveysmith/core';
import { createSurvey } from '@surveysmith/core';
import { createElement, useState, useSyncExternalStore, type ReactNode } from 'react';

export type UseSurveyResult = {
  survey: Survey;
  state: State;
};

export function useSurvey(definition: SurveyDefinition, options: SurveyOptions = {}): UseSurveyResult {
  const [survey] = useState(() => createSurvey(definition, options));
  const state = useSyncExternalStore(survey.subscribe, survey.getState, survey.getState);
  return { survey, state };
}

export type SurveyProps = {
  definition: SurveyDefinition;
  options?: SurveyOptions;
};

function questionById(definition: SurveyDefinition, id: string): Question | undefined {
  for (const section of definition.sections) {
    const found = section.questions.find((question) => question.id === id);
    if (found !== undefined) return found;
  }
  return undefined;
}

function labelText(value: Question['title']): string {
  if (typeof value === 'string') return value;
  return value.en ?? Object.values(value)[0] ?? '';
}

function isSingle(question: Question | undefined): question is QuestionSingle {
  return question?.type === 'single';
}

export function Survey({ definition, options }: SurveyProps): ReactNode {
  const { survey, state } = useSurvey(definition, options);
  if (state.status !== 'in-progress') {
    return createElement('p', { className: 'sv-root' }, state.status === 'screen-out' ? 'Survey ended' : 'Thank you');
  }
  const singles = state.page.questions.map((id) => questionById(definition, id)).filter(isSingle);
  return createElement(
    'div',
    { className: 'sv-root' },
    ...singles.map((question) =>
      createElement(
        'fieldset',
        { key: question.id, className: 'sv-question', 'data-sv-id': question.id, 'data-sv-type': 'single' },
        createElement('legend', null, labelText(question.title)),
        ...question.options.map((option) =>
          createElement(
            'label',
            { key: option.value, className: 'sv-option' },
            createElement('input', {
              type: 'radio',
              name: question.id,
              value: option.value,
              checked: state.answers[question.id] === option.value,
              onChange: (event: { target: unknown }) => {
                const target = event.target as { value: string };
                survey.setAnswer(question.id, target.value);
              },
            }),
            labelText(option.label),
          ),
        ),
      ),
    ),
    createElement(
      'div',
      { className: 'sv-actions' },
      state.canGoBack ? createElement('button', { type: 'button', onClick: () => survey.back() }, 'Back') : null,
      createElement('button', { type: 'button', onClick: () => survey.next() }, state.isLastPage ? 'Submit' : 'Next'),
    ),
  );
}

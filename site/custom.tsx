import { createSurvey, defineQuestionType, hashDefinition, validateSubmission } from '@surveysmith/core';
import type { Question, Survey, SurveyDefinition } from '@surveysmith/core';
import { errorMessage, useSurvey } from '@surveysmith/react';
import { createRoot } from 'react-dom/client';

const tag = defineQuestionType({
  type: 'tag',
  validate(value) {
    return typeof value === 'string' && /^#[a-z]+$/.test(value) ? null : ['Use # followed by lowercase letters.'];
  },
});
const types = [tag];
const question = { id: 'topic', type: tag.type, title: 'Topic tag', required: true };
const definition: SurveyDefinition = {
  schemaVersion: 1,
  id: 'topics',
  title: 'Topics',
  sections: [{ id: 'main', questions: [question as Question] }],
};

async function submit(form: HTMLFormElement, survey: Survey) {
  const output = form.querySelector('output')!;
  survey.setAnswer(question.id, new FormData(form).get(question.id));
  survey.next();
  const state = survey.getState();
  const issues = state.errors[question.id];
  if (issues?.length) {
    const invalid = issues.find((issue) => issue.code === 'submission/invalid-value');
    output.value = invalid?.message ?? errorMessage(issues[0]!);
    return;
  }
  if (state.status === 'in-progress') return;
  form.querySelector('input')!.readOnly = true;
  form.querySelector('button')!.disabled = true;
  const body = survey.toSubmission(await hashDefinition(definition));
  const result = validateSubmission(definition, body, { types });
  output.value = result.ok ? 'Local submission ' + JSON.stringify(result.clean.answers) : 'Submission rejected.';
}

const form = document.querySelector<HTMLFormElement>('#dom')!;
const domSurvey = createSurvey(definition, { types });
form.addEventListener('submit', (event) => {
  event.preventDefault();
  void submit(form, domSurvey);
});

function TagForm() {
  const { survey } = useSurvey(definition, { types });
  return (
    <form
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        void submit(event.currentTarget, survey);
      }}
    >
      <label>
        {question.title} <input name={question.id} required />
      </label>
      <button>Submit</button>
      <output />
    </form>
  );
}
createRoot(document.getElementById('react')!).render(<TagForm />);

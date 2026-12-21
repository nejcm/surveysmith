import { defineQuestionType, validateSubmission } from '@nejcm/surveysmith-core';
import type { Question, Submission, SurveyDefinition } from '@nejcm/surveysmith-core';
import { mount, type Renderer } from '@nejcm/surveysmith-dom';
import { Survey, type RendererContext } from '@nejcm/surveysmith-react';
import { createRoot } from 'react-dom/client';

const tag = defineQuestionType({
  type: 'tag',
  validate(value) {
    return typeof value === 'string' && /^#[a-z]+$/.test(value) ? null : ['Use # followed by lowercase letters.'];
  },
});
const types = [tag];
const topic = {
  id: 'topic',
  type: tag.type,
  title: 'Topic tag',
  required: true,
  visibleIf: { not: { q: 'skip', eq: true } },
};
const definition: SurveyDefinition = {
  schemaVersion: 1,
  id: 'topics',
  title: 'Topics',
  pagination: 'section',
  sections: [
    { id: 'main', questions: [{ id: 'skip', type: 'boolean', title: 'Skip the tag?' }, topic as Question] },
    { id: 'review', questions: [{ id: 'ready', type: 'info', title: 'Ready to submit?' }] },
  ],
};

function submit(def: SurveyDefinition, output: string) {
  return (body: Submission) => {
    const result = validateSubmission(def, body, { types });
    if (!result.ok) throw Error('Submission rejected');
    document.getElementById(output)!.textContent = 'Local submission ' + JSON.stringify(result.clean.answers);
  };
}

const renderTag: Renderer = ({ value, setAnswer }) => {
  const el = document.createElement('input');
  el.className = 'sv-text-input';
  el.value = String(value ?? '');
  el.addEventListener('input', () => setAnswer(el.value.trimStart()));
  return {
    el,
    update(ctx) {
      const next = String(ctx.value ?? '');
      if (el.value !== next) el.value = next;
    },
    focus() {
      el.focus();
      el.select();
    },
  };
};

function Tag({ value, setAnswer, controlProps }: RendererContext) {
  return (
    <input
      {...controlProps}
      className="sv-text-input"
      value={String(value ?? '')}
      onChange={(event) => setAnswer(event.currentTarget.value.trimStart())}
    />
  );
}

const reactDefinition = { ...definition, id: 'react-topics' };
export function TagSurvey() {
  return (
    <Survey
      definition={reactDefinition}
      types={types}
      renderers={{ tag: Tag }}
      onSubmit={submit(reactDefinition, 'react-result')}
    />
  );
}

if (typeof document !== 'undefined') {
  mount(document.getElementById('dom')!, definition, {
    types,
    renderers: { tag: renderTag },
    onSubmit: submit(definition, 'dom-result'),
  });
  createRoot(document.getElementById('react')!).render(<TagSurvey />);
}

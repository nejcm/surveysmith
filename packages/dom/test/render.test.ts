import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Issue, State, SurveyDefinition } from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from '../src/contract';
import { focusIntent, pageSignature } from '../src/focus';
import { errorMessage, progressText, renderSurvey, resolveLocalizedText } from '../src/render';

function fullDef(): SurveyDefinition {
  return {
    schemaVersion: 1,
    id: 'dom-test',
    title: 'DOM Test',
    description: 'Test survey',
    pagination: 'section',
    sections: [
      {
        id: 's1',
        title: 'Section One',
        description: 'Section notes',
        questions: [
          {
            id: 'role',
            type: 'single',
            title: 'Role',
            description: 'Pick a role',
            required: true,
            other: true,
            options: [
              { value: 'a', label: 'Alpha' },
              { value: 'b', label: 'Beta' },
            ],
          },
          {
            id: 'tools',
            type: 'multi',
            title: 'Tools',
            required: true,
            shuffle: true,
            other: true,
            options: [
              { value: 'x', label: 'X' },
              { value: 'y', label: 'Y' },
              { value: 'none', label: 'None', exclusive: true },
            ],
          },
          { id: 'email', type: 'text', title: 'Email', format: 'email', required: true },
          { id: 'note', type: 'longtext', title: 'Note', description: 'Long text' },
          {
            id: 'scale',
            type: 'agree',
            title: 'Scale',
            required: true,
            naOption: { label: 'Not sure' },
          },
          {
            id: 'matrix',
            type: 'grid',
            title: 'Matrix',
            description: 'Grid help',
            mode: 'single',
            required: true,
            rows: [
              { value: 'r1', label: 'Row one' },
              { value: 'r2', label: 'Row two' },
            ],
            columns: [
              { value: 'c1', label: 'Low' },
              { value: 'c2', label: 'High' },
            ],
          },
          { id: 'intro', type: 'info', title: 'Intro', description: 'Info text' },
        ],
      },
    ],
  };
}

function stateFor(questions: string[], overrides: Partial<State> = {}): State {
  return {
    status: 'in-progress',
    page: { sections: ['s1'], questions },
    answers: {},
    hidden: {},
    errors: {},
    progress: {
      currentPage: 1,
      totalPages: 1,
      answered: 0,
      total: questions.filter((id) => id !== 'intro').length,
    },
    canGoBack: false,
    isLastPage: true,
    ...overrides,
  };
}

const order = (id: string): string[] => {
  if (id === 'role') return ['b', 'a'];
  if (id === 'tools') return ['y', 'x', 'none'];
  return [];
};

function render(overrides: Partial<Parameters<typeof renderSurvey>[0]> = {}): string {
  const def = overrides.def ?? fullDef();
  return renderSurvey({
    def,
    state: overrides.state ?? stateFor(['role']),
    optionOrder: order,
    ...overrides,
  });
}

describe('markup contract snapshot', () => {
  test('class names and data attributes are stable', () => {
    expect(SV_CLASS).toEqual({
      root: 'sv-root',
      unstyled: 'sv-unstyled',
      header: 'sv-header',
      title: 'sv-title',
      description: 'sv-description',
      notice: 'sv-notice',
      prefillNotice: 'sv-prefill-notice',
      prefillRejected: 'sv-prefill-rejected',
      progress: 'sv-progress',
      form: 'sv-form',
      page: 'sv-page',
      pageHeading: 'sv-page-heading',
      section: 'sv-section',
      sectionTitle: 'sv-section-title',
      sectionDescription: 'sv-section-description',
      question: 'sv-question',
      questionTitle: 'sv-question-title',
      questionDescription: 'sv-question-description',
      fieldset: 'sv-fieldset',
      label: 'sv-label',
      options: 'sv-options',
      option: 'sv-option',
      optionInput: 'sv-option-input',
      optionLabel: 'sv-option-label',
      other: 'sv-other-field',
      otherInput: 'sv-other-input',
      textInput: 'sv-text-input',
      textarea: 'sv-textarea',
      grid: 'sv-grid',
      gridRow: 'sv-grid-row',
      gridRowLabel: 'sv-grid-row-label',
      gridOptions: 'sv-grid-options',
      gridOption: 'sv-grid-option',
      gridTitle: 'sv-grid-title',
      agree: 'sv-agree',
      agreeValue: 'sv-agree-value',
      info: 'sv-info',
      infoTitle: 'sv-info-title',
      required: 'sv-required',
      errorSummary: 'sv-error-summary',
      errorSummaryTitle: 'sv-error-summary-title',
      errorSummaryList: 'sv-error-summary-list',
      errorSummaryLink: 'sv-error-summary-link',
      error: 'sv-error',
      errorMessage: 'sv-error-message',
      prefilledNote: 'sv-prefilled-note',
      badge: 'sv-badge',
      actions: 'sv-actions',
      button: 'sv-button',
      buttonNext: 'sv-button-next',
      buttonBack: 'sv-button-back',
      buttonSubmit: 'sv-button-submit',
      ending: 'sv-ending',
      endingTitle: 'sv-ending-title',
      endingDescription: 'sv-ending-description',
      status: 'sv-status',
      submitError: 'sv-submit-error',
      visuallyHidden: 'sv-visually-hidden',
    });
    expect(SV_ATTR).toEqual({
      id: 'data-sv-id',
      type: 'data-sv-type',
      state: 'data-sv-state',
      prefilled: 'data-sv-prefilled',
      page: 'data-sv-page',
      section: 'data-sv-section',
      value: 'data-sv-value',
      row: 'data-sv-row',
      notice: 'data-sv-notice',
      progress: 'data-sv-progress',
      pageHeading: 'data-sv-page-heading',
      errorSummary: 'data-sv-error-summary',
      otherFor: 'data-sv-other-for',
      otherInput: 'data-sv-other-input',
      action: 'data-sv-action',
    });
  });

  test('root, header, progress, form and actions markup', () => {
    const html = render({
      state: stateFor(['role'], {
        progress: { currentPage: 1, totalPages: 2, answered: 1, total: 3 },
        canGoBack: true,
        isLastPage: false,
        answers: { role: 'a' },
      }),
    });
    expect(html).toContain('<div class="sv-root" data-sv-id="dom-test" data-sv-state="in-progress">');
    expect(html).toContain('<h1 class="sv-title">DOM Test</h1>');
    expect(html).toContain('<p class="sv-description">Test survey</p>');
    expect(html).toContain('<p class="sv-progress" data-sv-progress>Page 1 of 2 · 1 of 3 answered</p>');
    expect(html).toContain('<form class="sv-form" novalidate>');
    expect(html).toContain('<section class="sv-page" data-sv-page="1">');
    expect(html).toContain('<section class="sv-section" data-sv-section="s1">');
    expect(html).toContain('<p class="sv-section-description">Section notes</p>');
    expect(html).toContain(
      '<h2 class="sv-page-heading" id="sv-dom-test-page-heading" data-sv-page-heading tabindex="-1">Section One</h2>',
    );
    expect(html).toContain(
      '<button type="button" class="sv-button sv-button-back" data-sv-action="back">Back</button>',
    );
    expect(html).toContain(
      '<button type="submit" class="sv-button sv-button-next" data-sv-action="next">Next</button>',
    );
    expect(html).not.toContain('sv-button-submit');
    expect(html).not.toContain('sv-error-summary');
  });

  test('last page has a submit button and no back button when canGoBack is false', () => {
    const html = render({ state: stateFor(['role'], { isLastPage: true, canGoBack: false }) });
    expect(html).toContain(
      '<button type="submit" class="sv-button sv-button-submit" data-sv-action="submit">Submit</button>',
    );
    expect(html).not.toContain('sv-button-back');
  });
});

describe('question renderers', () => {
  test('single renders radios in option order, required marker, description and Other', () => {
    const html = render({
      state: stateFor(['role'], {
        answers: { role: 'other', 'role.other': 'Designer' },
      }),
    });
    expect(html).toContain('<div class="sv-question" data-sv-id="role" data-sv-type="single" data-sv-state="normal">');
    expect(html).toContain('<fieldset class="sv-fieldset" aria-describedby="sv-dom-test-role-description">');
    expect(html).toContain(
      '<legend class="sv-question-title sv-label">Role<span class="sv-required" aria-hidden="true"> *</span><span class="sv-visually-hidden"> (required)</span></legend>',
    );
    expect(html).toContain('<p class="sv-question-description" id="sv-dom-test-role-description">Pick a role</p>');
    expect(html.indexOf('>Beta<')).toBeGreaterThan(-1);
    expect(html.indexOf('>Beta<')).toBeLessThan(html.indexOf('>Alpha<'));
    expect(html.indexOf('>Alpha<')).toBeLessThan(html.indexOf('>Other<'));
    expect(html).toContain('id="sv-dom-test-role-opt-1" name="sv-dom-test-role" value="b" aria-required="true"');
    expect(html).toContain('id="sv-dom-test-role-opt-0" name="sv-dom-test-role" value="a" aria-required="true"');
    expect(html).toContain('id="sv-dom-test-role-other-option" name="sv-dom-test-role" value="other" checked');
    expect(html).toContain('id="sv-dom-test-role-other" data-sv-other-input="role" value="Designer"');
    expect(html).not.toContain('data-sv-other-for="role" hidden');
    expect(html).not.toContain('id="sv-dom-test-role-other" data-sv-other-input="role" value="Designer" disabled');
  });

  test('single hides and disables Other text until Other is selected', () => {
    const html = render({ state: stateFor(['role'], { answers: { role: 'a' } }) });
    expect(html).toContain('data-sv-other-for="role" hidden');
    expect(html).toContain('data-sv-other-input="role" value="" disabled');
    expect(html).toContain('value="a" checked');
  });

  test('multi renders checkboxes in option order with exclusive option and Other', () => {
    const html = render({
      state: stateFor(['tools'], {
        answers: { tools: ['y', 'other'], 'tools.other': 'Custom' },
      }),
    });
    expect(html).toContain('<div class="sv-question" data-sv-id="tools" data-sv-type="multi" data-sv-state="normal">');
    expect(html.indexOf('>Y<')).toBeLessThan(html.indexOf('>X<'));
    expect(html.indexOf('>X<')).toBeLessThan(html.indexOf('>None<'));
    expect(html.indexOf('>None<')).toBeLessThan(html.indexOf('>Other<'));
    expect(html).toContain('type="checkbox" id="sv-dom-test-tools-opt-1" name="sv-dom-test-tools" value="y" checked');
    expect(html).toContain('type="checkbox" id="sv-dom-test-tools-opt-0" name="sv-dom-test-tools" value="x"');
    expect(html).toContain('type="checkbox" id="sv-dom-test-tools-opt-2" name="sv-dom-test-tools" value="none"');
    expect(html).toContain(
      'type="checkbox" id="sv-dom-test-tools-other-option" name="sv-dom-test-tools" value="other" checked',
    );
    expect(html).toContain('data-sv-other-input="tools" value="Custom"');
  });

  test('text and longtext render labeled native controls with escaping', () => {
    const html = render({
      state: stateFor(['email', 'note'], {
        answers: { email: 'a@b.co', note: 'Line <b>& "quote"' },
      }),
    });
    expect(html).toContain(
      '<label class="sv-question-title sv-label" for="sv-dom-test-email-input">Email<span class="sv-required" aria-hidden="true"> *</span><span class="sv-visually-hidden"> (required)</span></label>',
    );
    expect(html).toContain(
      '<input class="sv-text-input" type="email" id="sv-dom-test-email-input" name="sv-dom-test-email" value="a@b.co" aria-required="true">',
    );
    expect(html).toContain('<label class="sv-question-title sv-label" for="sv-dom-test-note-input">Note</label>');
    expect(html).toContain(
      '<textarea class="sv-textarea" id="sv-dom-test-note-input" name="sv-dom-test-note" rows="4" aria-describedby="sv-dom-test-note-description">Line &lt;b&gt;&amp; &quot;quote&quot;</textarea>',
    );
    expect(html).not.toContain('Line <b>');
  });

  test('info renders title and description without form controls', () => {
    const html = render({ state: stateFor(['intro']) });
    expect(html).toContain(
      '<div class="sv-question sv-info" data-sv-id="intro" data-sv-type="info" data-sv-state="normal">',
    );
    expect(html).toContain('<h3 class="sv-info-title sv-question-title">Intro</h3>');
    expect(html).toContain('<p class="sv-question-description">Info text</p>');
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain('type="text"');
  });

  test('agree renders a five-point native radio scale plus naOption', () => {
    const html = render({
      state: stateFor(['scale'], { answers: { scale: 3 } }),
    });
    expect(html).toContain('class="sv-options sv-agree"');
    for (let value = 1; value <= 5; value += 1) {
      expect(html).toContain(`type="radio" id="sv-dom-test-scale-${value}" name="sv-dom-test-scale" value="${value}"`);
    }
    expect(html).toContain('id="sv-dom-test-scale-3" name="sv-dom-test-scale" value="3" checked');
    expect(html).toContain(
      '<span class="sv-agree-value" aria-hidden="true">3</span><span class="sv-option-label">Neutral</span>',
    );
    expect(html).toContain('type="radio" id="sv-dom-test-scale-na" name="sv-dom-test-scale" value="na"');
    expect(html).toContain('<span class="sv-option-label">Not sure</span>');

    const withoutNa = render({
      def: {
        ...fullDef(),
        sections: [
          {
            id: 's1',
            questions: [{ id: 'scale', type: 'agree', title: 'Scale' }],
          },
        ],
      },
      state: stateFor(['scale']),
    });
    expect(withoutNa).not.toContain('value="na"');
  });

  test('grid renders one fieldset per row with legends, native inputs and no table roles', () => {
    const html = render({
      state: stateFor(['matrix'], {
        answers: { matrix: { r1: 'c2' } },
        errors: {
          matrix: [
            {
              code: 'submission/unknown-row-key',
              severity: 'error',
              path: '/answers/matrix/r2',
              message: 'Rows',
            },
          ],
        },
      }),
    });
    expect(html).toContain(
      '<h3 class="sv-question-title sv-grid-title" id="sv-dom-test-matrix-title">Matrix<span class="sv-required" aria-hidden="true"> *</span><span class="sv-visually-hidden"> (required)</span></h3>',
    );
    expect(html).toContain('<p class="sv-question-description" id="sv-dom-test-matrix-description">Grid help</p>');
    expect((html.match(/<fieldset class="sv-grid-row"/g) ?? []).length).toBe(2);
    expect(html).toContain(
      '<fieldset class="sv-grid-row" data-sv-row="r1"><legend class="sv-grid-row-label">Row one</legend>',
    );
    expect(html).toContain(
      '<fieldset class="sv-grid-row" data-sv-row="r2"><legend class="sv-grid-row-label">Row two</legend>',
    );
    expect(html).toContain(
      'type="radio" id="sv-dom-test-matrix-r1-col-1" name="sv-dom-test-matrix-r1" value="c2" checked',
    );
    expect(html).toContain('type="radio" id="sv-dom-test-matrix-r1-col-0" name="sv-dom-test-matrix-r1" value="c1"');
    expect(html).toContain('type="radio" id="sv-dom-test-matrix-r2-col-0" name="sv-dom-test-matrix-r2" value="c1"');
    expect(html).not.toContain('<table');
    expect(html).not.toContain('role="table"');
    expect(html).not.toContain('role="grid"');
    expect(html).not.toContain('role="row"');
    expect(html).not.toContain('role="cell"');
    expect(html).not.toContain('role="columnheader"');
    expect(html).not.toContain('aria-rowcount');
    expect((html.match(/id="sv-dom-test-matrix-r1-col-0"/g) ?? []).length).toBe(1);
  });

  test('multi grid uses native checkboxes and checked row arrays', () => {
    const def = fullDef();
    const grid = def.sections[0]?.questions.find((question) => question.id === 'matrix');
    if (!grid || grid.type !== 'grid') throw new Error('missing grid');
    grid.mode = 'multi';
    const html = render({
      def,
      state: stateFor(['matrix'], { answers: { matrix: { r1: ['c1', 'c2'] } } }),
    });
    expect(html).toContain(
      'type="checkbox" id="sv-dom-test-matrix-r1-col-0" name="sv-dom-test-matrix-r1" value="c1" checked',
    );
    expect(html).toContain(
      'type="checkbox" id="sv-dom-test-matrix-r1-col-1" name="sv-dom-test-matrix-r1" value="c2" checked',
    );
    expect(html).not.toContain('type="radio"');
  });
});

describe('prefill and rejected notices', () => {
  const rejected: Issue[] = [
    { code: 'submission/option-not-in-list', severity: 'error', path: '/prefill/role/a', message: 'Options' },
    { code: 'submission/unknown-id', severity: 'error', path: '/prefill/ghost', message: 'Question' },
  ];

  test('marks prefilled fields and shows prefill and rejected notices with counts', () => {
    const html = render({
      state: stateFor(['role', 'email'], {
        answers: { role: 'other', 'role.other': 'Designer', email: 'a@b.co' },
      }),
      prefilled: { role: 'other', 'role.other': 'Designer', email: 'a@b.co' },
      rejected,
    });
    expect(html).toContain(
      '<p class="sv-notice sv-prefill-notice" role="status" data-sv-notice="prefilled">3 answers were prefilled, please review</p>',
    );
    expect(html).toContain(
      '<p class="sv-notice sv-prefill-rejected" role="status" data-sv-notice="prefill-rejected">2 prefilled answers were invalid and ignored.</p>',
    );
    expect(html).toContain(
      '<div class="sv-question" data-sv-id="role" data-sv-type="single" data-sv-state="normal" data-sv-prefilled="true">',
    );
    expect(html).toContain(
      '<p class="sv-prefilled-note" id="sv-dom-test-role-prefilled">Prefilled — please review</p>',
    );
    expect(html).toContain(
      'id="sv-dom-test-role-other-option" name="sv-dom-test-role" value="other" checked aria-required="true" data-sv-prefilled="true" aria-describedby="sv-dom-test-role-description sv-dom-test-role-prefilled"',
    );
    expect(html).toContain(
      'id="sv-dom-test-role-opt-0" name="sv-dom-test-role" value="a" aria-required="true" aria-describedby="sv-dom-test-role-description sv-dom-test-role-prefilled"',
    );
    expect(html).toContain(
      'id="sv-dom-test-role-other" data-sv-other-input="role" value="Designer" data-sv-prefilled="true"',
    );
    expect(html).toContain(
      '<div class="sv-question" data-sv-id="email" data-sv-type="text" data-sv-state="normal" data-sv-prefilled="true">',
    );
    expect(html).toContain(
      'value="a@b.co" aria-required="true" data-sv-prefilled="true" aria-describedby="sv-dom-test-email-prefilled"',
    );
  });

  test('uses singular wording for one rejected prefill answer and omits empty notices', () => {
    const one = render({
      state: stateFor(['role']),
      prefilled: {},
      rejected: [
        { code: 'submission/prefill-invalid', severity: 'error', path: '/prefill', message: 'prefill-invalid' },
      ],
    });
    expect(one).toContain('1 prefilled answer was invalid and ignored.');
    expect(one).not.toContain('sv-prefill-notice');
    const none = render({ state: stateFor(['role']) });
    expect(none).not.toContain('sv-prefill-notice');
    expect(none).not.toContain('sv-prefill-rejected');
    expect(none).not.toContain('data-sv-prefilled');
  });
});

describe('errors', () => {
  test('renders an error summary at the top linking to each field with readable messages', () => {
    const html = render({
      state: stateFor(['role', 'email'], {
        errors: {
          role: [
            {
              code: 'submission/missing-required',
              severity: 'error',
              path: '/answers/role',
              message: 'Answer role',
            },
          ],
          email: [
            {
              code: 'submission/invalid-format',
              severity: 'error',
              path: '/answers/email',
              message: 'Email',
            },
          ],
        },
        progress: { currentPage: 1, totalPages: 1, answered: 0, total: 2 },
      }),
    });
    const summaryIndex = html.indexOf('<div class="sv-error-summary" role="alert" tabindex="-1" data-sv-error-summary');
    const headingIndex = html.indexOf('data-sv-page-heading');
    expect(summaryIndex).toBeGreaterThan(-1);
    expect(summaryIndex).toBeLessThan(headingIndex);
    expect(html).toContain('aria-labelledby="sv-dom-test-error-summary-title"');
    expect(html).toContain(
      '<h2 class="sv-error-summary-title" id="sv-dom-test-error-summary-title">There is a problem</h2>',
    );
    expect(html).toContain(
      '<li><a class="sv-error-summary-link" href="#sv-dom-test-role-opt-1">Role: Answer this question.</a></li>',
    );
    expect(html).toContain(
      '<li><a class="sv-error-summary-link" href="#sv-dom-test-email-input">Email: Enter a valid email address.</a></li>',
    );
    expect(html).toContain('<p class="sv-error" id="sv-dom-test-role-error">Answer this question.</p>');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('aria-describedby="sv-dom-test-role-description sv-dom-test-role-error"');
    expect(html).toContain(
      'id="sv-dom-test-email-input" name="sv-dom-test-email" value="" aria-invalid="true" aria-required="true" aria-describedby="sv-dom-test-email-error"',
    );
  });

  test('error summary targets Other text and grid rows specifically', () => {
    const html = render({
      state: stateFor(['role', 'matrix'], {
        answers: { role: 'other' },
        errors: {
          role: [
            {
              code: 'submission/missing-other',
              severity: 'error',
              path: '/answers/role.other',
              message: 'Add role',
            },
          ],
          matrix: [
            {
              code: 'submission/option-not-in-list',
              severity: 'error',
              path: '/answers/matrix/r2/1',
              message: 'Options',
            },
          ],
        },
      }),
    });
    expect(html).toContain('href="#sv-dom-test-role-other"');
    expect(html).toContain('Role: Enter text for Other.');
    expect(html).toContain('href="#sv-dom-test-matrix-r2-col-0"');
    expect(html).toContain('Matrix: Choose one of the available options.');
  });

  test('error messages fall back to issue text and do not render when empty', () => {
    expect(errorMessage({ code: 'custom/code', severity: 'error', path: '/x', message: 'Custom issue' })).toBe(
      'Custom issue',
    );
    expect(errorMessage({ code: 'custom/code', severity: 'error', path: '/x', message: '' })).toBe(
      'Check this answer.',
    );
    const html = render({ state: stateFor(['role']) });
    expect(html).not.toContain('There is a problem');
    expect(html).not.toContain('sv-error');
  });
});

describe('focus target logic', () => {
  test('selects error summary, page heading or nothing from state changes', () => {
    const first = stateFor(['role']);
    expect(focusIntent(null, first)).toBeNull();
    expect(focusIntent(first, stateFor(['role'], { errors: { role: [] } }))).toBe('error-summary');
    expect(focusIntent(first, stateFor(['email']))).toBe('page-heading');
    expect(focusIntent(first, stateFor(['role'], { answers: { role: 'a' } }))).toBeNull();
    expect(focusIntent(first, stateFor(['role'], { status: 'complete' }))).toBe('page-heading');
    expect(
      focusIntent(first, stateFor(['role'], { progress: { currentPage: 1, totalPages: 2, answered: 1, total: 2 } })),
    ).toBeNull();
    expect(
      focusIntent(
        stateFor(['role'], { progress: { currentPage: 1, totalPages: 2, answered: 0, total: 2 } }),
        stateFor(['email'], { progress: { currentPage: 2, totalPages: 2, answered: 0, total: 2 } }),
      ),
    ).toBe('page-heading');
    expect(pageSignature(first)).toContain('in-progress');
  });
});

describe('localization, escaping, progress and endings', () => {
  test('resolves localized text by locale, then en, then first key', () => {
    expect(resolveLocalizedText('Plain')).toBe('Plain');
    expect(resolveLocalizedText({ en: 'English', de: 'Deutsch' }, 'de')).toBe('Deutsch');
    expect(resolveLocalizedText({ de: 'Deutsch', fr: 'Français' }, 'es')).toBe('Deutsch');
    expect(resolveLocalizedText({ en: 'English', de: 'Deutsch' }, 'fr')).toBe('English');
    expect(resolveLocalizedText(undefined)).toBe('');
  });

  test('uses locale map on page output', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'i18n',
      title: { en: 'English title', de: 'Deutscher Titel' },
      sections: [
        {
          id: 's',
          title: { en: 'English section', de: 'Deutscher Abschnitt' },
          questions: [
            {
              id: 'pick',
              type: 'single',
              title: { en: 'English question', de: 'Deutsche Frage' },
              options: [{ value: 'yes', label: { en: 'Yes', de: 'Ja' } }],
            },
          ],
        },
      ],
    };
    const html = render({
      def,
      locale: 'de',
      state: stateFor(['pick'], { page: { sections: ['s'], questions: ['pick'] } }),
    });
    expect(html).toContain('Deutscher Titel');
    expect(html).toContain('Deutscher Abschnitt');
    expect(html).toContain('Deutsche Frage');
    expect(html).toContain('>Ja<');
  });

  test('escapes hostile definition text and answer values in markup and attributes', () => {
    const def: SurveyDefinition = {
      schemaVersion: 1,
      id: 'escape',
      title: '<script>alert(1)</script>',
      description: 'A & B "quoted"',
      sections: [
        {
          id: 's',
          questions: [
            {
              id: 'pick',
              type: 'single',
              title: '<b>Title</b>',
              options: [{ value: 'v"<x>', label: '<img onerror=alert(1)>' }],
            },
            { id: 'note', type: 'longtext', title: 'Note' },
          ],
        },
      ],
    };
    const html = render({
      def,
      state: stateFor(['pick', 'note'], {
        page: { sections: ['s'], questions: ['pick', 'note'] },
        answers: { pick: 'v"<x>', note: '</textarea><script>alert(2)</script>' },
      }),
      prefilled: { pick: 'v"<x>', note: '</textarea><script>alert(2)</script>' },
      rejected: [
        {
          code: 'custom/x',
          severity: 'error',
          path: '/prefill/x',
          message: '<b>bad</b>',
        },
      ],
    });
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('A &amp; B &quot;quoted&quot;');
    expect(html).toContain('value="v&quot;&lt;x&gt;"');
    expect(html).toContain('&lt;/textarea&gt;&lt;script&gt;alert(2)&lt;/script&gt;');
    expect(html).toContain('&lt;img onerror=alert(1)&gt;');
  });

  test('unstyled mode adds a hook class and progress text is stable', () => {
    const html = render({ unstyled: true, state: stateFor(['role']) });
    expect(html).toContain('<div class="sv-root sv-unstyled"');
    expect(progressText({ currentPage: 2, totalPages: 3, answered: 4, total: 10 })).toBe(
      'Page 2 of 3 · 4 of 10 answered',
    );
    expect(
      render({
        state: stateFor(['role'], {
          progress: { currentPage: 0, totalPages: 0, answered: 0, total: 0 },
        }),
      }),
    ).not.toContain('sv-progress');
  });

  test('ending screens use configured endings and fallback headings', () => {
    const def = fullDef();
    def.endings = {
      complete: { title: 'All done', description: 'Saved.' },
      'screen-out': { title: 'Not eligible' },
    };
    const complete = render({ def, state: stateFor([], { status: 'complete' }) });
    expect(complete).toContain('data-sv-state="complete"');
    expect(complete).toContain(
      '<h2 class="sv-page-heading sv-ending-title" data-sv-page-heading tabindex="-1">All done</h2>',
    );
    expect(complete).toContain('<p class="sv-ending-description">Saved.</p>');
    expect(complete).not.toContain('<form');
    const screenOut = render({ def, state: stateFor([], { status: 'screen-out' }) });
    expect(screenOut).toContain('Not eligible');
    expect(screenOut).not.toContain('All done');

    const fallbackDef = fullDef();
    delete fallbackDef.endings;
    expect(render({ def: fallbackDef, state: stateFor([], { status: 'complete' }) })).toContain('Thank you');
    expect(render({ def: fallbackDef, state: stateFor([], { status: 'screen-out' }) })).toContain('Survey ended');
  });

  test('ending handles submitting, submit errors and retry', () => {
    const submitting = render({
      state: stateFor([], { status: 'complete' }),
      submitting: true,
    });
    expect(submitting).toContain('aria-busy="true"');
    expect(submitting).toContain('<p class="sv-status" role="status">Submitting…</p>');
    const failed = render({
      state: stateFor([], { status: 'complete' }),
      submitError: 'Your answers could not be submitted. Please try again.',
    });
    expect(failed).toContain('role="alert" tabindex="-1" data-sv-error-summary');
    expect(failed).toContain(
      '<button type="button" class="sv-button sv-button-submit" data-sv-action="retry">Try again</button>',
    );
  });

  test('styles.css exposes layers, variables, responsive stacking and media preferences', () => {
    const css = readFileSync(join(import.meta.dir, '../src/styles.css'), 'utf8');
    expect(css).toContain('@layer sv.base, sv.theme;');
    expect(css).toContain('--sv-color-bg:');
    expect(css).toContain('--sv-space-4:');
    expect(css).toContain('--sv-font-family:');
    expect(css).toContain('--sv-radius:');
    expect(css).toContain('prefers-color-scheme: dark');
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('forced-colors: active');
    expect(css).toContain('@container sv (max-width: 44rem)');
    expect(css).toContain('.sv-root [hidden]');
    expect(css).toContain('box-sizing: border-box');
    expect(css).toContain('min-block-size: var(--sv-touch-target)');
    expect(css).toContain('min-inline-size: var(--sv-control-size)');
    expect(css).not.toContain('@import');
    expect((css.match(/\{/g) ?? []).length).toBe((css.match(/\}/g) ?? []).length);
  });
});

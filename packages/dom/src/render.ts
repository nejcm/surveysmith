import type {
  Answers,
  Issue,
  LocalizedText,
  Progress,
  Question,
  QuestionAgree,
  QuestionGrid,
  QuestionMulti,
  QuestionSingle,
  Section,
  State,
  SurveyDefinition,
} from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from './contract';

export type RenderInput = {
  def: SurveyDefinition;
  state: State;
  locale?: string;
  unstyled?: boolean;
  prefilled?: Answers;
  rejected?: Issue[];
  optionOrder?: (questionId: string) => string[];
  submitting?: boolean;
  submitError?: string | null;
};

const AGREE_LABELS = ['Strongly disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly agree'];
const ERROR_MESSAGES: Record<string, string> = {
  'submission/missing-required': 'Answer this question.',
  'submission/option-not-in-list': 'Choose one of the available options.',
  'submission/wrong-shape': 'Enter a valid answer.',
  'submission/too-short': 'The answer is too short.',
  'submission/too-long': 'The answer is too long.',
  'submission/invalid-format': 'Enter a valid email address.',
  'submission/exclusive-conflict': 'Choose either an exclusive option or other options, not both.',
  'submission/other-not-selected': 'Select Other before entering Other text.',
  'submission/missing-other': 'Enter text for Other.',
  'submission/out-of-range': 'Choose a value in the allowed range.',
  'submission/unknown-row-key': 'Choose an option for this row.',
  'submission/invalid-value': 'Enter a valid answer.',
};

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"'\r\n]/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      case '\r':
        return '&#13;';
      default:
        return '&#10;';
    }
  });
}

export function resolveLocalizedText(value: LocalizedText | undefined, locale?: string): string {
  if (typeof value === 'string') return value;
  if (typeof value !== 'object' || value === null) return '';
  const record = value as Record<string, unknown>;
  if (locale !== undefined && Object.hasOwn(record, locale) && typeof record[locale] === 'string') {
    return record[locale] as string;
  }
  if (Object.hasOwn(record, 'en') && typeof record.en === 'string') return record.en;
  for (const key of Object.keys(record)) {
    const candidate = record[key];
    if (typeof candidate === 'string') return candidate;
  }
  return '';
}

export function errorMessage(issue: Issue): string {
  return ERROR_MESSAGES[issue.code] ?? (issue.message !== '' ? issue.message : 'Check this answer.');
}

export function progressText(progress: Progress): string {
  return `Page ${progress.currentPage} of ${progress.totalPages} · ${progress.answered} of ${progress.total} answered`;
}

function surveyPrefix(def: SurveyDefinition): string {
  return `sv-${def.id}`;
}

function optionInputId(def: SurveyDefinition, questionId: string, optionIndex: number): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${optionIndex}`;
}

function otherOptionId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-other-option`;
}

function otherInputId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-other`;
}

function textInputId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-input`;
}

function agreeInputId(def: SurveyDefinition, questionId: string, value: number | 'na'): string {
  return `${surveyPrefix(def)}-${questionId}-${value}`;
}

function gridInputId(def: SurveyDefinition, questionId: string, rowValue: string, columnIndex: number): string {
  return `${surveyPrefix(def)}-${questionId}-${rowValue}-col-${columnIndex}`;
}

function authoredOptionIndex(question: QuestionSingle | QuestionMulti, value: string): number {
  return question.options.findIndex((option) => option.value === value);
}

function answerAt(answers: Answers, key: string): unknown {
  return Object.hasOwn(answers, key) ? answers[key] : undefined;
}

function arrayContains(value: unknown, item: string): boolean {
  if (!Array.isArray(value)) return false;
  for (let position = 0; position < value.length; position += 1) {
    if (Object.hasOwn(value, position) && value[position] === item) return true;
  }
  return false;
}

function gridRowAnswer(answers: Answers, questionId: string, rowValue: string): unknown {
  const grid = answerAt(answers, questionId);
  if (typeof grid !== 'object' || grid === null || !Object.hasOwn(grid, rowValue)) return undefined;
  return (grid as Record<string, unknown>)[rowValue];
}

function orderedOptions(
  question: QuestionSingle | QuestionMulti,
  optionOrder?: (questionId: string) => string[],
): QuestionSingle['options'] {
  const byValue = new Map(question.options.map((option) => [option.value, option]));
  const ordered: QuestionSingle['options'] = [];
  const used = new Set<string>();
  for (const value of optionOrder?.(question.id) ?? []) {
    const option = byValue.get(value);
    if (option && !used.has(value)) {
      ordered.push(option);
      used.add(value);
    }
  }
  for (const option of question.options) {
    if (!used.has(option.value)) {
      ordered.push(option);
      used.add(option.value);
    }
  }
  return ordered;
}

type QuestionChrome = {
  id: string;
  prefix: string;
  errors: Issue[];
  prefilled: boolean;
  descriptionHtml: string;
  prefilledHtml: string;
  errorHtml: string;
  titleHtml: string;
  describedBy: string;
  invalidAttr: string;
  requiredAttr: string;
  questionState: string;
  questionPrefillAttr: string;
};

function questionChrome(input: RenderInput, question: Question): QuestionChrome {
  const prefix = surveyPrefix(input.def);
  const id = question.id;
  const errors = input.state.errors[id] ?? [];
  const prefilled =
    input.prefilled !== undefined &&
    (Object.hasOwn(input.prefilled, id) || Object.hasOwn(input.prefilled, `${id}.other`));
  const descriptionText =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  const descriptionId = `${prefix}-${id}-description`;
  const prefilledId = `${prefix}-${id}-prefilled`;
  const errorId = `${prefix}-${id}-error`;
  const describedIds: string[] = [];
  if (descriptionText !== '') describedIds.push(descriptionId);
  if (prefilled) describedIds.push(prefilledId);
  if (errors.length > 0) describedIds.push(errorId);
  const messages = [...new Set(errors.map(errorMessage))];
  const required = question.required === true && question.type !== 'info';
  const requiredMarker = required
    ? `<span class="${SV_CLASS.required}" aria-hidden="true"> *</span><span class="${SV_CLASS.visuallyHidden}"> (required)</span>`
    : '';
  return {
    id,
    prefix,
    errors,
    prefilled,
    descriptionHtml:
      descriptionText === ''
        ? ''
        : `<p class="${SV_CLASS.questionDescription}" id="${descriptionId}">${escapeHtml(descriptionText)}</p>`,
    prefilledHtml: prefilled
      ? `<p class="${SV_CLASS.prefilledNote}" id="${prefilledId}">Prefilled — please review</p>`
      : '',
    errorHtml:
      messages.length === 0 ? '' : `<p class="${SV_CLASS.error}" id="${errorId}">${escapeHtml(messages.join(' '))}</p>`,
    titleHtml: `${escapeHtml(resolveLocalizedText(question.title, input.locale))}${requiredMarker}`,
    describedBy: describedIds.length > 0 ? ` aria-describedby="${describedIds.join(' ')}"` : '',
    invalidAttr: errors.length > 0 ? ' aria-invalid="true"' : '',
    requiredAttr: required ? ' aria-required="true"' : '',
    questionState: errors.length > 0 ? 'error' : 'normal',
    questionPrefillAttr: prefilled ? ` ${SV_ATTR.prefilled}="true"` : '',
  };
}

function prefilledAttr(mark: boolean): string {
  return mark ? ` ${SV_ATTR.prefilled}="true"` : '';
}

function prefilledHas(input: RenderInput, key: string): boolean {
  return input.prefilled !== undefined && Object.hasOwn(input.prefilled, key);
}

function prefilledValue(input: RenderInput, key: string): unknown {
  if (input.prefilled === undefined || !Object.hasOwn(input.prefilled, key)) return undefined;
  return input.prefilled[key];
}

function questionOpen(question: Question, chrome: QuestionChrome, extraClass = ''): string {
  const className = extraClass === '' ? SV_CLASS.question : `${SV_CLASS.question} ${extraClass}`;
  return `<div class="${className}" ${SV_ATTR.id}="${chrome.id}" ${SV_ATTR.type}="${question.type}" ${SV_ATTR.state}="${chrome.questionState}"${chrome.questionPrefillAttr}>`;
}

function renderSingle(input: RenderInput, question: QuestionSingle): string {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const selectedOther = selected === 'other';
  const prefilledBase = prefilledValue(input, question.id);
  const optionsHtml = orderedOptions(question, input.optionOrder)
    .map((option) => {
      const optionIndex = authoredOptionIndex(question, option.value);
      const inputId = optionInputId(input.def, question.id, optionIndex);
      const checked = selected === option.value;
      return `<label class="${SV_CLASS.option}" ${SV_ATTR.value}="${escapeHtml(option.value)}"><input class="${SV_CLASS.optionInput}" type="radio" id="${inputId}" name="${chrome.prefix}-${question.id}" value="${escapeHtml(option.value)}"${checked ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledBase === option.value)}${chrome.describedBy}><span class="${SV_CLASS.optionLabel}">${escapeHtml(resolveLocalizedText(option.label, input.locale))}</span></label>`;
    })
    .join('');
  const otherOption =
    question.other === true
      ? `<label class="${SV_CLASS.option}" ${SV_ATTR.value}="other"><input class="${SV_CLASS.optionInput}" type="radio" id="${otherOptionId(input.def, question.id)}" name="${chrome.prefix}-${question.id}" value="other"${selectedOther ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledBase === 'other')}${chrome.describedBy}><span class="${SV_CLASS.optionLabel}">Other</span></label>`
      : '';
  const otherField = question.other === true ? renderOtherField(input, question, chrome, selectedOther) : '';
  return `${questionOpen(question, chrome)}<fieldset class="${SV_CLASS.fieldset}"${chrome.describedBy}><legend class="${SV_CLASS.questionTitle} ${SV_CLASS.label}">${chrome.titleHtml}</legend>${chrome.descriptionHtml}${chrome.prefilledHtml}${chrome.errorHtml}<div class="${SV_CLASS.options}">${optionsHtml}${otherOption}${otherField}</div></fieldset></div>`;
}

function renderMulti(input: RenderInput, question: QuestionMulti): string {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const selectedOther = arrayContains(selected, 'other');
  const prefilledBase = prefilledValue(input, question.id);
  const optionsHtml = orderedOptions(question, input.optionOrder)
    .map((option) => {
      const optionIndex = authoredOptionIndex(question, option.value);
      const inputId = optionInputId(input.def, question.id, optionIndex);
      const checked = arrayContains(selected, option.value);
      return `<label class="${SV_CLASS.option}" ${SV_ATTR.value}="${escapeHtml(option.value)}"><input class="${SV_CLASS.optionInput}" type="checkbox" id="${inputId}" name="${chrome.prefix}-${question.id}" value="${escapeHtml(option.value)}"${checked ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(arrayContains(prefilledBase, option.value))}${chrome.describedBy}><span class="${SV_CLASS.optionLabel}">${escapeHtml(resolveLocalizedText(option.label, input.locale))}</span></label>`;
    })
    .join('');
  const otherOption =
    question.other === true
      ? `<label class="${SV_CLASS.option}" ${SV_ATTR.value}="other"><input class="${SV_CLASS.optionInput}" type="checkbox" id="${otherOptionId(input.def, question.id)}" name="${chrome.prefix}-${question.id}" value="other"${selectedOther ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(arrayContains(prefilledBase, 'other'))}${chrome.describedBy}><span class="${SV_CLASS.optionLabel}">Other</span></label>`
      : '';
  const otherField = question.other === true ? renderOtherField(input, question, chrome, selectedOther) : '';
  return `${questionOpen(question, chrome)}<fieldset class="${SV_CLASS.fieldset}"${chrome.describedBy}><legend class="${SV_CLASS.questionTitle} ${SV_CLASS.label}">${chrome.titleHtml}</legend>${chrome.descriptionHtml}${chrome.prefilledHtml}${chrome.errorHtml}<div class="${SV_CLASS.options}">${optionsHtml}${otherOption}${otherField}</div></fieldset></div>`;
}

function renderOtherField(
  input: RenderInput,
  question: QuestionSingle | QuestionMulti,
  chrome: QuestionChrome,
  selectedOther: boolean,
): string {
  const otherId = otherInputId(input.def, question.id);
  const raw = answerAt(input.state.answers, `${question.id}.other`);
  const text = typeof raw === 'string' ? raw : '';
  return `<div class="${SV_CLASS.other}" ${SV_ATTR.otherFor}="${question.id}"${selectedOther ? '' : ' hidden'}><label class="${SV_CLASS.label}" for="${otherId}">Other (please specify)</label><input class="${SV_CLASS.textInput} ${SV_CLASS.otherInput}" type="text" id="${otherId}" ${SV_ATTR.otherInput}="${question.id}" value="${escapeHtml(text)}"${selectedOther ? '' : ' disabled'}${chrome.invalidAttr}${prefilledAttr(prefilledHas(input, `${question.id}.other`))}${chrome.describedBy}></div>`;
}

function renderAgree(input: RenderInput, question: QuestionAgree): string {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledScale = prefilledValue(input, question.id);
  const scaleHtml = AGREE_LABELS.map((label, index) => {
    const value = index + 1;
    const inputId = agreeInputId(input.def, question.id, value);
    const checked = selected === value;
    return `<label class="${SV_CLASS.option}" ${SV_ATTR.value}="${value}"><input class="${SV_CLASS.optionInput}" type="radio" id="${inputId}" name="${chrome.prefix}-${question.id}" value="${value}"${checked ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledScale === value)}${chrome.describedBy}><span class="${SV_CLASS.agreeValue}" aria-hidden="true">${value}</span><span class="${SV_CLASS.optionLabel}">${label}</span></label>`;
  }).join('');
  const naHtml =
    question.naOption === undefined
      ? ''
      : `<label class="${SV_CLASS.option}" ${SV_ATTR.value}="na"><input class="${SV_CLASS.optionInput}" type="radio" id="${agreeInputId(input.def, question.id, 'na')}" name="${chrome.prefix}-${question.id}" value="na"${selected === 'na' ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledScale === 'na')}${chrome.describedBy}><span class="${SV_CLASS.optionLabel}">${escapeHtml(resolveLocalizedText(question.naOption.label, input.locale))}</span></label>`;
  return `${questionOpen(question, chrome)}<fieldset class="${SV_CLASS.fieldset}"${chrome.describedBy}><legend class="${SV_CLASS.questionTitle} ${SV_CLASS.label}">${chrome.titleHtml}</legend>${chrome.descriptionHtml}${chrome.prefilledHtml}${chrome.errorHtml}<div class="${SV_CLASS.options} ${SV_CLASS.agree}">${scaleHtml}${naHtml}</div></fieldset></div>`;
}

function renderText(input: RenderInput, question: Extract<Question, { type: 'text' }>): string {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const inputType = question.format === 'email' ? 'email' : 'text';
  const control = `<input class="${SV_CLASS.textInput}" type="${inputType}" id="${inputId}" name="${chrome.prefix}-${question.id}" value="${escapeHtml(value)}"${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledHas(input, question.id))}${chrome.describedBy}>`;
  return `${questionOpen(question, chrome)}<label class="${SV_CLASS.questionTitle} ${SV_CLASS.label}" for="${inputId}">${chrome.titleHtml}</label>${chrome.descriptionHtml}${chrome.prefilledHtml}${chrome.errorHtml}${control}</div>`;
}

function renderLongtext(input: RenderInput, question: Extract<Question, { type: 'longtext' }>): string {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const control = `<textarea class="${SV_CLASS.textarea}" id="${inputId}" name="${chrome.prefix}-${question.id}" rows="4"${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledHas(input, question.id))}${chrome.describedBy}>${escapeHtml(value)}</textarea>`;
  return `${questionOpen(question, chrome)}<label class="${SV_CLASS.questionTitle} ${SV_CLASS.label}" for="${inputId}">${chrome.titleHtml}</label>${chrome.descriptionHtml}${chrome.prefilledHtml}${chrome.errorHtml}${control}</div>`;
}

function renderInfo(input: RenderInput, question: Extract<Question, { type: 'info' }>): string {
  const title = resolveLocalizedText(question.title, input.locale);
  const description =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  return `<div class="${SV_CLASS.question} ${SV_CLASS.info}" ${SV_ATTR.id}="${question.id}" ${SV_ATTR.type}="info" ${SV_ATTR.state}="normal"><h3 class="${SV_CLASS.infoTitle} ${SV_CLASS.questionTitle}">${escapeHtml(title)}</h3>${description === '' ? '' : `<p class="${SV_CLASS.questionDescription}">${escapeHtml(description)}</p>`}</div>`;
}

function renderGrid(input: RenderInput, question: QuestionGrid): string {
  const chrome = questionChrome(input, question);
  const prefilledGrid = prefilledValue(input, question.id);
  const prefilledRows =
    typeof prefilledGrid === 'object' && prefilledGrid !== null && !Array.isArray(prefilledGrid)
      ? (prefilledGrid as Record<string, unknown>)
      : null;
  const titleId = `${chrome.prefix}-${question.id}-title`;
  const rowsHtml = question.rows
    .map((row) => {
      const rowLabel = resolveLocalizedText(row.label, input.locale);
      const rowAnswer = gridRowAnswer(input.state.answers, question.id, row.value);
      const prefilledRow =
        prefilledRows !== null && Object.hasOwn(prefilledRows, row.value) ? prefilledRows[row.value] : undefined;
      const optionsHtml = question.columns
        .map((column, columnIndex) => {
          const inputId = gridInputId(input.def, question.id, row.value, columnIndex);
          const checked =
            question.mode === 'single' ? rowAnswer === column.value : arrayContains(rowAnswer, column.value);
          const prefilledMark =
            question.mode === 'single' ? prefilledRow === column.value : arrayContains(prefilledRow, column.value);
          const inputType = question.mode === 'single' ? 'radio' : 'checkbox';
          const name = `${chrome.prefix}-${question.id}-${row.value}`;
          return `<label class="${SV_CLASS.option} ${SV_CLASS.gridOption}" ${SV_ATTR.value}="${escapeHtml(column.value)}"><input class="${SV_CLASS.optionInput}" type="${inputType}" id="${inputId}" name="${name}" value="${escapeHtml(column.value)}"${checked ? ' checked' : ''}${chrome.invalidAttr}${chrome.requiredAttr}${prefilledAttr(prefilledMark)}${chrome.describedBy}><span class="${SV_CLASS.optionLabel}">${escapeHtml(resolveLocalizedText(column.label, input.locale))}</span></label>`;
        })
        .join('');
      return `<fieldset class="${SV_CLASS.gridRow}" ${SV_ATTR.row}="${row.value}"><legend class="${SV_CLASS.gridRowLabel}">${escapeHtml(rowLabel)}</legend><div class="${SV_CLASS.gridOptions}">${optionsHtml}</div></fieldset>`;
    })
    .join('');
  return `${questionOpen(question, chrome, SV_CLASS.grid)}<h3 class="${SV_CLASS.questionTitle} ${SV_CLASS.gridTitle}" id="${titleId}">${chrome.titleHtml}</h3>${chrome.descriptionHtml}${chrome.prefilledHtml}${chrome.errorHtml}<div class="${SV_CLASS.grid}">${rowsHtml}</div></div>`;
}

function primaryControlId(
  def: SurveyDefinition,
  question: Question,
  optionOrder?: (questionId: string) => string[],
): string | null {
  switch (question.type) {
    case 'single':
    case 'multi': {
      const first = orderedOptions(question, optionOrder)[0];
      if (first) return optionInputId(def, question.id, authoredOptionIndex(question, first.value));
      return question.other === true ? otherOptionId(def, question.id) : null;
    }
    case 'agree':
      return agreeInputId(def, question.id, 1);
    case 'text':
    case 'longtext':
      return textInputId(def, question.id);
    case 'grid': {
      const row = question.rows[0];
      if (!row) return null;
      return gridInputId(def, question.id, row.value, 0);
    }
    default:
      return null;
  }
}

function errorTargetId(
  def: SurveyDefinition,
  question: Question,
  issue: Issue,
  optionOrder?: (questionId: string) => string[],
): string | null {
  if (issue.path.endsWith('.other')) return otherInputId(def, question.id);
  if (question.type === 'grid') {
    const prefix = `/answers/${question.id}/`;
    if (issue.path.startsWith(prefix)) {
      const remainder = issue.path.slice(prefix.length);
      const slash = remainder.indexOf('/');
      const rowKey = slash === -1 ? remainder : remainder.slice(0, slash);
      if (question.rows.some((row) => row.value === rowKey)) {
        return gridInputId(def, question.id, rowKey, 0);
      }
    }
  }
  return primaryControlId(def, question, optionOrder);
}

type ErrorGroup = { targetId: string; title: string; messages: string[] };

function errorGroups(input: RenderInput, questionMap: Map<string, Question>): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const questionId of input.state.page.questions) {
    const question = questionMap.get(questionId);
    const issues = input.state.errors[questionId];
    if (!question || !issues || issues.length === 0) continue;
    const title = resolveLocalizedText(question.title, input.locale);
    for (const issue of issues) {
      const targetId = errorTargetId(input.def, question, issue, input.optionOrder);
      if (targetId === null) continue;
      const message = errorMessage(issue);
      const existing = groups.get(targetId);
      if (existing) {
        if (!existing.messages.includes(message)) existing.messages.push(message);
      } else {
        groups.set(targetId, { targetId, title, messages: [message] });
      }
    }
  }
  return [...groups.values()];
}

function renderErrorSummary(input: RenderInput, questionMap: Map<string, Question>): string {
  const groups = errorGroups(input, questionMap);
  if (groups.length === 0) return '';
  const titleId = `${surveyPrefix(input.def)}-error-summary-title`;
  const items = groups
    .map(
      (group) =>
        `<li><a class="${SV_CLASS.errorSummaryLink}" href="#${group.targetId}">${escapeHtml(`${group.title}: ${group.messages.join(' ')}`)}</a></li>`,
    )
    .join('');
  return `<div class="${SV_CLASS.errorSummary}" role="alert" tabindex="-1" ${SV_ATTR.errorSummary} aria-labelledby="${titleId}"><h2 class="${SV_CLASS.errorSummaryTitle}" id="${titleId}">There is a problem</h2><ul class="${SV_CLASS.errorSummaryList}">${items}</ul></div>`;
}

function renderQuestion(input: RenderInput, question: Question): string {
  switch (question.type) {
    case 'single':
      return renderSingle(input, question);
    case 'multi':
      return renderMulti(input, question);
    case 'agree':
      return renderAgree(input, question);
    case 'text':
      return renderText(input, question);
    case 'longtext':
      return renderLongtext(input, question);
    case 'info':
      return renderInfo(input, question);
    case 'grid':
      return renderGrid(input, question);
    default:
      return renderInfo(input, question as unknown as Extract<Question, { type: 'info' }>);
  }
}

function renderPage(
  input: RenderInput,
  questionMap: Map<string, Question>,
  sectionMap: Map<string, Section>,
  sectionByQuestion: Map<string, string>,
): string {
  const state = input.state;
  const titles = state.page.sections
    .map((sectionId) => {
      const section = sectionMap.get(sectionId);
      return section?.title === undefined ? '' : resolveLocalizedText(section.title, input.locale);
    })
    .filter((title) => title !== '');
  const headingText = titles.length > 0 ? titles.join(' — ') : resolveLocalizedText(input.def.title, input.locale);
  const headingId = `${surveyPrefix(input.def)}-page-heading`;
  const heading = `<h2 class="${SV_CLASS.pageHeading}" id="${headingId}" ${SV_ATTR.pageHeading} tabindex="-1">${escapeHtml(headingText)}</h2>`;
  const summary = renderErrorSummary(input, questionMap);
  const sectionsHtml = state.page.sections
    .map((sectionId) => {
      const section = sectionMap.get(sectionId);
      const description =
        section?.description === undefined ? '' : resolveLocalizedText(section.description, input.locale);
      const questionsHtml = state.page.questions
        .filter((questionId) => sectionByQuestion.get(questionId) === sectionId)
        .map((questionId) => {
          const question = questionMap.get(questionId);
          return question ? renderQuestion(input, question) : '';
        })
        .join('');
      return `<section class="${SV_CLASS.section}" ${SV_ATTR.section}="${sectionId}">${description === '' ? '' : `<p class="${SV_CLASS.sectionDescription}">${escapeHtml(description)}</p>`}${questionsHtml}</section>`;
    })
    .join('');
  const actions = `<div class="${SV_CLASS.actions}">${state.canGoBack ? `<button type="button" class="${SV_CLASS.button} ${SV_CLASS.buttonBack}" ${SV_ATTR.action}="back">Back</button>` : ''}<button type="submit" class="${SV_CLASS.button} ${state.isLastPage ? SV_CLASS.buttonSubmit : SV_CLASS.buttonNext}" ${SV_ATTR.action}="${state.isLastPage ? 'submit' : 'next'}">${state.isLastPage ? 'Submit' : 'Next'}</button></div>`;
  return `<form class="${SV_CLASS.form}" novalidate><section class="${SV_CLASS.page}" ${SV_ATTR.page}="${state.progress.currentPage}">${summary}${heading}${sectionsHtml}${actions}</section></form>`;
}

function renderEnding(input: RenderInput): string {
  const state = input.state;
  const outcome = state.status === 'screen-out' ? 'screen-out' : 'complete';
  const screen = input.def.endings?.[outcome];
  const title =
    screen?.title === undefined
      ? outcome === 'screen-out'
        ? 'Survey ended'
        : 'Thank you'
      : resolveLocalizedText(screen.title, input.locale);
  const description = screen?.description === undefined ? '' : resolveLocalizedText(screen.description, input.locale);
  const errorHtml =
    input.submitError === undefined || input.submitError === null || input.submitError === ''
      ? ''
      : `<div class="${SV_CLASS.errorSummary} ${SV_CLASS.submitError}" role="alert" tabindex="-1" ${SV_ATTR.errorSummary}><p class="${SV_CLASS.errorMessage}">${escapeHtml(input.submitError)}</p><button type="button" class="${SV_CLASS.button} ${SV_CLASS.buttonSubmit}" ${SV_ATTR.action}="retry">Try again</button></div>`;
  const statusHtml = input.submitting === true ? `<p class="${SV_CLASS.status}" role="status">Submitting…</p>` : '';
  return `<div class="${SV_CLASS.ending}"${input.submitting === true ? ' aria-busy="true"' : ''}><h2 class="${SV_CLASS.pageHeading} ${SV_CLASS.endingTitle}" ${SV_ATTR.pageHeading} tabindex="-1">${escapeHtml(title)}</h2>${description === '' ? '' : `<p class="${SV_CLASS.endingDescription}">${escapeHtml(description)}</p>`}${statusHtml}${errorHtml}</div>`;
}

function rejectedKeyCount(rejected: Issue[] | undefined): number {
  if (!rejected || rejected.length === 0) return 0;
  const keys = new Set<string>();
  for (const issue of rejected) {
    const rest = issue.path.startsWith('/prefill/') ? issue.path.slice('/prefill/'.length) : '';
    const slash = rest.indexOf('/');
    keys.add(slash === -1 ? rest : rest.slice(0, slash));
  }
  return keys.size;
}

export function renderSurvey(input: RenderInput): string {
  const state = input.state;
  const questionMap = new Map<string, Question>();
  const sectionMap = new Map<string, Section>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of input.def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id)) questionMap.set(question.id, question);
      if (!sectionByQuestion.has(question.id)) sectionByQuestion.set(question.id, section.id);
    }
  }
  const preserved = Object.keys(input.prefilled ?? {}).length;
  const rejectedCount = rejectedKeyCount(input.rejected);
  const title = resolveLocalizedText(input.def.title, input.locale);
  const description =
    input.def.description === undefined ? '' : resolveLocalizedText(input.def.description, input.locale);
  const notices = [
    preserved > 0
      ? `<p class="${SV_CLASS.notice} ${SV_CLASS.prefillNotice}" role="status" ${SV_ATTR.notice}="prefilled">${preserved} answers were prefilled, please review</p>`
      : '',
    rejectedCount > 0
      ? `<p class="${SV_CLASS.notice} ${SV_CLASS.prefillRejected}" role="status" ${SV_ATTR.notice}="prefill-rejected">${rejectedCount} prefilled ${rejectedCount === 1 ? 'answer was' : 'answers were'} invalid and ignored.</p>`
      : '',
  ]
    .filter((notice) => notice !== '')
    .join('');
  const progress =
    state.status === 'in-progress' && state.progress.totalPages > 0
      ? `<p class="${SV_CLASS.progress}" ${SV_ATTR.progress}>${escapeHtml(progressText(state.progress))}</p>`
      : '';
  const body =
    state.status === 'in-progress'
      ? renderPage(input, questionMap, sectionMap, sectionByQuestion)
      : renderEnding(input);
  const className = input.unstyled === true ? `${SV_CLASS.root} ${SV_CLASS.unstyled}` : SV_CLASS.root;
  return `<div class="${className}" ${SV_ATTR.id}="${escapeHtml(input.def.id)}" ${SV_ATTR.state}="${state.status}"><header class="${SV_CLASS.header}"><h1 class="${SV_CLASS.title}">${escapeHtml(title)}</h1>${description === '' ? '' : `<p class="${SV_CLASS.description}">${escapeHtml(description)}</p>`}</header>${notices}${progress}${body}</div>`;
}

import type {
  Answers,
  Issue,
  LocalizedText,
  Progress,
  Question,
  QuestionAgree,
  QuestionBoolean,
  QuestionDate,
  QuestionDropdown,
  QuestionGrid,
  QuestionMulti,
  QuestionNumber,
  QuestionNps,
  QuestionRanking,
  QuestionRating,
  QuestionSingle,
  QuestionSlider,
  Section,
  State,
  SurveyDefinition,
} from '@surveysmith/core';
import { SV_ATTR, SV_CLASS } from './contract.js';
import type { VNode, VNodeChild, VNodeProps } from './vdom.js';

export type RenderInput = {
  def: SurveyDefinition;
  state: State;
  rankingStatus?: Record<string, string>;
  locale?: string;
  unstyled?: boolean;
  prefilled?: Answers;
  rejectedCount?: number;
  optionOrder?: (questionId: string) => string[];
  submitting?: boolean;
  submitError?: string | null;
  exitHook?: boolean;
  skipAnimations?: boolean;
};

type HeadingTag = 'h3' | 'h4';

const RENDERABLE_TYPE_NAMES = [
  'single',
  'multi',
  'grid',
  'agree',
  'text',
  'longtext',
  'info',
  'dropdown',
  'number',
  'boolean',
  'date',
  'slider',
  'nps',
  'rating',
  'ranking',
] as const;

type RenderableType = (typeof RENDERABLE_TYPE_NAMES)[number];

type RenderableQuestion = Extract<Question, { type: RenderableType }>;

type HOptions = {
  key?: string;
  attrs?: Record<string, string | undefined>;
  props?: VNodeProps;
  children?: VNodeChild[];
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
  'submission/step-mismatch': 'Choose a value on an allowed step.',
  'submission/invalid-date': 'Enter a real date in YYYY-MM-DD format.',
  'submission/unknown-row-key': 'Choose an option for this row.',
  'submission/invalid-ranking': 'Rank every item once in the order you prefer.',
  'submission/invalid-value': 'Enter a valid answer.',
};

export const RENDERABLE_TYPES: ReadonlySet<string> = new Set(RENDERABLE_TYPE_NAMES);

function isRenderableQuestion(question: Question): question is RenderableQuestion {
  return RENDERABLE_TYPES.has(question.type);
}

export function assertRenderable(def: SurveyDefinition): void {
  for (const section of def.sections) {
    for (const question of section.questions) {
      if (!RENDERABLE_TYPES.has(question.type)) {
        throw new Error(`surveysmith: unsupported question type "${question.type}" for question "${question.id}"`);
      }
    }
  }
}

function h(tag: string, options: HOptions = {}): VNode {
  const attrs: Record<string, string> = {};
  if (options.attrs) {
    for (const [name, value] of Object.entries(options.attrs)) {
      if (value !== undefined) attrs[name] = value;
    }
  }
  const result: VNode = { tag };
  if (options.key !== undefined) result.key = options.key;
  if (Object.keys(attrs).length > 0) result.attrs = attrs;
  if (options.props) {
    const props: VNodeProps = {};
    if (options.props.value !== undefined) props.value = options.props.value;
    if (options.props.checked !== undefined) props.checked = options.props.checked;
    if (options.props.disabled !== undefined) props.disabled = options.props.disabled;
    if (options.props.hidden !== undefined) props.hidden = options.props.hidden;
    if (Object.keys(props).length > 0) result.props = props;
  }
  if (options.children && options.children.length > 0) result.children = options.children;
  return result;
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

function sliderNoneId(def: SurveyDefinition, questionId: string): string {
  return `${surveyPrefix(def)}-${questionId}-none`;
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

function arrayValues(value: unknown): unknown[] | null {
  if (!Array.isArray(value)) return null;
  const out: unknown[] = [];
  for (let position = 0; position < value.length; position += 1) {
    out.push(Object.hasOwn(value, position) ? value[position] : undefined);
  }
  return out;
}

function sameOrderedStringArray(left: unknown, right: unknown): boolean {
  const values = arrayValues(left);
  const expected = arrayValues(right);
  if (!values || !expected || values.length !== expected.length) return false;
  return values.every((value, index) => typeof value === 'string' && value === expected[index]);
}

function sameStringArray(left: unknown, right: unknown): boolean {
  const values = arrayValues(left);
  const expected = arrayValues(right);
  if (!values || !expected || values.length !== expected.length) return false;
  if (!values.every((value): value is string => typeof value === 'string')) return false;
  if (!expected.every((value): value is string => typeof value === 'string')) return false;
  const sortedValues = values.toSorted();
  const sortedExpected = expected.toSorted();
  return sortedValues.every((value, index) => value === sortedExpected[index]);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameGridAnswer(question: QuestionGrid, current: unknown, prefilled: unknown): boolean {
  if (!isRecord(current) || !isRecord(prefilled)) return false;
  const currentKeys = Object.keys(current).toSorted();
  const prefilledKeys = Object.keys(prefilled).toSorted();
  if (currentKeys.length !== prefilledKeys.length) return false;
  if (!currentKeys.every((key, index) => key === prefilledKeys[index])) return false;
  for (const row of question.rows) {
    if (!Object.hasOwn(current, row.value)) continue;
    const left = current[row.value];
    const right = prefilled[row.value];
    if (question.mode === 'single') {
      if (left !== right) return false;
    } else if (!sameStringArray(left, right)) {
      return false;
    }
  }
  return true;
}

function selectsOther(question: Question, value: unknown): boolean {
  if (question.type === 'single') return value === 'other';
  if (question.type === 'multi') return arrayContains(value, 'other');
  return false;
}

function isOtherEnabled(question: Question): boolean {
  return (question.type === 'single' || question.type === 'multi') && question.other === true;
}

function gridRowAnswer(answers: Answers, questionId: string, rowValue: string): unknown {
  const grid = answerAt(answers, questionId);
  if (!isRecord(grid) || !Object.hasOwn(grid, rowValue)) return undefined;
  return grid[rowValue];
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

function prefilledKeyMatches(input: RenderInput, question: Question, key: string): boolean {
  if (input.prefilled === undefined || !Object.hasOwn(input.prefilled, key)) return false;
  const prefilled = input.prefilled[key];
  const current = answerAt(input.state.answers, key);
  if (key === `${question.id}.other`) {
    return typeof current === 'string' && typeof prefilled === 'string' && current === prefilled;
  }
  switch (question.type) {
    case 'single':
    case 'agree':
    case 'text':
    case 'longtext':
    case 'dropdown':
    case 'number':
    case 'nps':
    case 'rating':
    case 'boolean':
    case 'date':
    case 'slider':
      return current === prefilled;
    case 'multi':
      return sameStringArray(current, prefilled);
    case 'ranking':
      return sameOrderedStringArray(current, prefilled);
    case 'grid':
      return sameGridAnswer(question, current, prefilled);
    default:
      return false;
  }
}

function questionPrefilled(input: RenderInput, question: Question): boolean {
  if (prefilledKeyMatches(input, question, question.id)) return true;
  return isOtherEnabled(question) && prefilledKeyMatches(input, question, `${question.id}.other`);
}

function markAttr(mark: boolean): string | undefined {
  return mark ? 'true' : undefined;
}

function baseErrorKeys(questionId: string, issues: Issue[]): { base: boolean; other: boolean } {
  let base = false;
  let other = false;
  for (const issue of issues) {
    if (issue.path === `/answers/${questionId}.other`) other = true;
    else base = true;
  }
  return { base, other };
}

function gridRowInvalid(questionId: string, rowValue: string, issues: Issue[]): boolean {
  const base = `/answers/${questionId}`;
  const row = `${base}/${rowValue}`;
  return issues.some((issue) => issue.path === base || issue.path === row || issue.path.startsWith(`${row}/`));
}

function sameDescribedBy(ids: Array<string | null>): string | undefined {
  const unique: string[] = [];
  for (const id of ids) {
    if (id !== null && !unique.includes(id)) unique.push(id);
  }
  return unique.length > 0 ? unique.join(' ') : undefined;
}

type QuestionChrome = {
  id: string;
  prefix: string;
  errors: Issue[];
  prefilled: boolean;
  titleChildren: VNodeChild[];
  descriptionNode: VNode | null;
  prefilledNode: VNode | null;
  errorNode: VNode | null;
  describedBy: string | undefined;
  required: boolean;
};

function questionChrome(input: RenderInput, question: Question): QuestionChrome {
  const prefix = surveyPrefix(input.def);
  const id = question.id;
  const errors = input.state.errors[id] ?? [];
  const prefilled = questionPrefilled(input, question);
  const descriptionText =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  const descriptionId = `${prefix}-${id}-description`;
  const prefilledId = `${prefix}-${id}-prefilled`;
  const errorId = `${prefix}-${id}-error`;
  const messages = [...new Set(errors.map(errorMessage))];
  const required = question.required === true && question.type !== 'info';
  const titleText = resolveLocalizedText(question.title, input.locale);
  const titleChildren: VNodeChild[] = [titleText];
  if (required) {
    titleChildren.push(
      h('span', {
        key: 'required-mark',
        attrs: { class: SV_CLASS.required, 'aria-hidden': 'true' },
        children: [' *'],
      }),
      h('span', {
        key: 'required-sr',
        attrs: { class: SV_CLASS.visuallyHidden },
        children: [' (required)'],
      }),
    );
  }
  const descriptionNode =
    descriptionText === ''
      ? null
      : h('p', {
          key: 'description',
          attrs: { class: SV_CLASS.questionDescription, id: descriptionId },
          children: [descriptionText],
        });
  const prefilledNode = prefilled
    ? h('p', {
        key: 'prefilled-note',
        attrs: { class: SV_CLASS.prefilledNote, id: prefilledId },
        children: ['Prefilled — please review'],
      })
    : null;
  const errorNode =
    messages.length === 0
      ? null
      : h('p', {
          key: 'error',
          attrs: { class: SV_CLASS.error, id: errorId },
          children: [messages.join(' ')],
        });
  return {
    id,
    prefix,
    errors,
    prefilled,
    titleChildren,
    descriptionNode,
    prefilledNode,
    errorNode,
    describedBy: sameDescribedBy([
      descriptionText === '' ? null : descriptionId,
      prefilled ? prefilledId : null,
      errors.length === 0 ? null : errorId,
    ]),
    required,
  };
}

function questionAttrs(question: Question, chrome: QuestionChrome): Record<string, string | undefined> {
  return {
    [SV_ATTR.id]: chrome.id,
    [SV_ATTR.type]: question.type,
    [SV_ATTR.state]: chrome.errors.length > 0 ? 'error' : 'normal',
    [SV_ATTR.prefilled]: markAttr(chrome.prefilled),
  };
}

function nonNullChildren(children: Array<VNode | null>): VNode[] {
  return children.filter((child): child is VNode => child !== null);
}

function renderOtherField(
  input: RenderInput,
  question: QuestionSingle | QuestionMulti,
  chrome: QuestionChrome,
  selectedOther: boolean,
  otherInvalid: boolean,
): VNode {
  const otherId = otherInputId(input.def, question.id);
  const raw = answerAt(input.state.answers, `${question.id}.other`);
  const text = typeof raw === 'string' ? raw : '';
  const prefilledOther = prefilledKeyMatches(input, question, `${question.id}.other`);
  return h('div', {
    key: 'other-field',
    attrs: {
      class: SV_CLASS.other,
      [SV_ATTR.otherFor]: question.id,
    },
    props: { hidden: !selectedOther },
    children: [
      h('label', {
        key: 'other-label',
        attrs: { class: SV_CLASS.label, for: otherId },
        children: ['Other (please specify)'],
      }),
      h('input', {
        key: 'other-input',
        attrs: {
          class: `${SV_CLASS.textInput} ${SV_CLASS.otherInput}`,
          type: 'text',
          id: otherId,
          [SV_ATTR.otherInput]: question.id,
          value: text,
          'aria-invalid': markAttr(otherInvalid),
          [SV_ATTR.prefilled]: markAttr(prefilledOther),
          'aria-describedby': chrome.describedBy,
        },
        props: { disabled: !selectedOther },
      }),
    ],
  });
}

function optionControl(attrs: Record<string, string | undefined>, checked: boolean): VNode {
  return h('input', {
    key: 'input',
    attrs,
    props: { checked },
  });
}

function choiceQuestion(
  question: Question,
  chrome: QuestionChrome,
  optionsClass: string,
  optionsNodes: VNode[],
): VNode {
  const className = optionsClass === '' ? SV_CLASS.options : `${SV_CLASS.options} ${optionsClass}`;
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: [
      h('fieldset', {
        key: 'fieldset',
        attrs: { class: SV_CLASS.fieldset },
        children: nonNullChildren([
          h('legend', {
            key: 'legend',
            attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}` },
            children: chrome.titleChildren,
          }),
          chrome.descriptionNode,
          chrome.prefilledNode,
          chrome.errorNode,
          h('div', {
            key: 'options',
            attrs: { class: className },
            children: optionsNodes,
          }),
        ]),
      }),
    ],
  });
}

function renderSingle(input: RenderInput, question: QuestionSingle): VNode {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const selectedOther = selected === 'other';
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const errors = baseErrorKeys(question.id, chrome.errors);
  const optionsNodes: VNode[] = orderedOptions(question, input.optionOrder).map((option) => {
    const optionIndex = authoredOptionIndex(question, option.value);
    const inputId = optionInputId(input.def, question.id, optionIndex);
    return h('label', {
      key: `option-${optionIndex}`,
      attrs: { class: SV_CLASS.option, [SV_ATTR.value]: option.value },
      children: [
        optionControl(
          {
            class: SV_CLASS.optionInput,
            type: 'radio',
            id: inputId,
            name: `${chrome.prefix}-${question.id}`,
            value: option.value,
            required: chrome.required ? '' : undefined,
            'aria-invalid': markAttr(errors.base),
            [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === option.value),
            'aria-describedby': chrome.describedBy,
          },
          selected === option.value,
        ),
        h('span', {
          key: 'label',
          attrs: { class: SV_CLASS.optionLabel },
          children: [resolveLocalizedText(option.label, input.locale)],
        }),
      ],
    });
  });
  if (question.other === true) {
    const optionId = otherOptionId(input.def, question.id);
    optionsNodes.push(
      h('label', {
        key: 'option-other',
        attrs: { class: SV_CLASS.option, [SV_ATTR.value]: 'other' },
        children: [
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: 'radio',
              id: optionId,
              name: `${chrome.prefix}-${question.id}`,
              value: 'other',
              required: chrome.required ? '' : undefined,
              'aria-invalid': markAttr(errors.base),
              [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === 'other'),
              'aria-describedby': chrome.describedBy,
            },
            selectedOther,
          ),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel },
            children: ['Other'],
          }),
        ],
      }),
      renderOtherField(input, question, chrome, selectedOther, errors.other),
    );
  }
  return choiceQuestion(question, chrome, '', optionsNodes);
}

function renderMulti(input: RenderInput, question: QuestionMulti): VNode {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const selectedOther = arrayContains(selected, 'other');
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const errors = baseErrorKeys(question.id, chrome.errors);
  const optionsNodes: VNode[] = orderedOptions(question, input.optionOrder).map((option) => {
    const optionIndex = authoredOptionIndex(question, option.value);
    const inputId = optionInputId(input.def, question.id, optionIndex);
    return h('label', {
      key: `option-${optionIndex}`,
      attrs: { class: SV_CLASS.option, [SV_ATTR.value]: option.value },
      children: [
        optionControl(
          {
            class: SV_CLASS.optionInput,
            type: 'checkbox',
            id: inputId,
            name: `${chrome.prefix}-${question.id}`,
            value: option.value,
            'aria-invalid': markAttr(errors.base),
            [SV_ATTR.prefilled]: markAttr(prefilledBase && arrayContains(prefilledValue, option.value)),
            'aria-describedby': chrome.describedBy,
          },
          arrayContains(selected, option.value),
        ),
        h('span', {
          key: 'label',
          attrs: { class: SV_CLASS.optionLabel },
          children: [resolveLocalizedText(option.label, input.locale)],
        }),
      ],
    });
  });
  if (question.other === true) {
    const optionId = otherOptionId(input.def, question.id);
    optionsNodes.push(
      h('label', {
        key: 'option-other',
        attrs: { class: SV_CLASS.option, [SV_ATTR.value]: 'other' },
        children: [
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: 'checkbox',
              id: optionId,
              name: `${chrome.prefix}-${question.id}`,
              value: 'other',
              'aria-invalid': markAttr(errors.base),
              [SV_ATTR.prefilled]: markAttr(prefilledBase && arrayContains(prefilledValue, 'other')),
              'aria-describedby': chrome.describedBy,
            },
            selectedOther,
          ),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel },
            children: ['Other'],
          }),
        ],
      }),
      renderOtherField(input, question, chrome, selectedOther, errors.other),
    );
  }
  return choiceQuestion(question, chrome, '', optionsNodes);
}

function renderAgree(input: RenderInput, question: QuestionAgree): VNode {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const invalid = chrome.errors.length > 0;
  const optionNodes: VNode[] = AGREE_LABELS.map((label, index) => {
    const value = index + 1;
    const inputId = agreeInputId(input.def, question.id, value);
    return h('label', {
      key: `option-${value}`,
      attrs: { class: SV_CLASS.option, [SV_ATTR.value]: String(value) },
      children: [
        optionControl(
          {
            class: SV_CLASS.optionInput,
            type: 'radio',
            id: inputId,
            name: `${chrome.prefix}-${question.id}`,
            value: String(value),
            required: chrome.required ? '' : undefined,
            'aria-invalid': markAttr(invalid),
            [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === value),
            'aria-describedby': chrome.describedBy,
          },
          selected === value,
        ),
        h('span', {
          key: 'value',
          attrs: { class: SV_CLASS.agreeValue, 'aria-hidden': 'true' },
          children: [String(value)],
        }),
        h('span', {
          key: 'label',
          attrs: { class: SV_CLASS.optionLabel },
          children: [label],
        }),
      ],
    });
  });
  if (question.naOption !== undefined) {
    const naLabel = resolveLocalizedText(question.naOption.label, input.locale);
    optionNodes.push(
      h('label', {
        key: 'option-na',
        attrs: { class: SV_CLASS.option, [SV_ATTR.value]: 'na' },
        children: [
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: 'radio',
              id: agreeInputId(input.def, question.id, 'na'),
              name: `${chrome.prefix}-${question.id}`,
              value: 'na',
              required: chrome.required ? '' : undefined,
              'aria-invalid': markAttr(invalid),
              [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === 'na'),
              'aria-describedby': chrome.describedBy,
            },
            selected === 'na',
          ),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel },
            children: [naLabel],
          }),
        ],
      }),
    );
  }
  return choiceQuestion(question, chrome, SV_CLASS.agree, optionNodes);
}

function renderScaleChoice(input: RenderInput, question: QuestionNps | QuestionRating): VNode {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const invalid = chrome.errors.length > 0;
  const rating = question.type === 'rating';
  const min = rating ? 1 : 0;
  const max = rating ? (question.max ?? 5) : 10;
  const optionNodes: VNode[] = [];
  for (let value = min; value <= max; value += 1) {
    const inputId = optionInputId(input.def, question.id, value - min);
    optionNodes.push(
      h('label', {
        key: `option-${value}`,
        attrs: { class: SV_CLASS.option, [SV_ATTR.value]: String(value) },
        children: [
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: 'radio',
              id: inputId,
              name: `${chrome.prefix}-${question.id}`,
              value: String(value),
              required: chrome.required ? '' : undefined,
              'aria-invalid': markAttr(invalid),
              'aria-label': rating ? `${value} of ${max}` : undefined,
              [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledValue === value),
              'aria-describedby': chrome.describedBy,
            },
            selected === value,
          ),
          h('span', {
            key: 'value',
            attrs: { class: SV_CLASS.agreeValue },
            children: [String(value)],
          }),
        ],
      }),
    );
  }
  return choiceQuestion(question, chrome, SV_CLASS.scale, optionNodes);
}

function rankingOptionIndex(question: QuestionRanking, value: string): number {
  return question.options.findIndex((option) => option.value === value);
}

function rankingMoveId(def: SurveyDefinition, questionId: string, index: number, direction: 'up' | 'down'): string {
  return `${surveyPrefix(def)}-${questionId}-opt-${index}-${direction}`;
}

function rankingOrder(question: QuestionRanking, answers: Answers): QuestionRanking['options'] {
  const byValue = new Map(question.options.map((option) => [option.value, option]));
  const out: QuestionRanking['options'] = [];
  const used = new Set<string>();
  const raw = answerAt(answers, question.id);
  if (Array.isArray(raw)) {
    for (const value of raw) {
      if (typeof value !== 'string' || used.has(value)) continue;
      const option = byValue.get(value);
      if (!option) continue;
      out.push(option);
      used.add(value);
    }
  }
  for (const option of question.options) {
    if (used.has(option.value)) continue;
    out.push(option);
    used.add(option.value);
  }
  return out;
}

function renderRanking(input: RenderInput, question: QuestionRanking): VNode {
  const chrome = questionChrome(input, question);
  const prefilled = chrome.prefilled;
  const order = rankingOrder(question, input.state.answers);
  const status =
    input.rankingStatus !== undefined && Object.hasOwn(input.rankingStatus, question.id)
      ? (input.rankingStatus[question.id] ?? '')
      : '';
  const count = order.length;
  const itemNodes: VNode[] = order.map((option, position) => {
    const index = rankingOptionIndex(question, option.value);
    const label = resolveLocalizedText(option.label, input.locale);
    const directionButton = (direction: 'up' | 'down', unavailable: boolean): VNode =>
      h('button', {
        key: direction,
        attrs: {
          type: 'button',
          class: `${SV_CLASS.button} ${SV_CLASS.rankingMove}`,
          id: rankingMoveId(input.def, question.id, index, direction),
          [SV_ATTR.rankMove]: direction,
          'aria-label': direction === 'up' ? `Move up ${label}` : `Move down ${label}`,
          'aria-disabled': unavailable ? 'true' : undefined,
          'aria-describedby': chrome.describedBy,
        },
        children: [direction === 'up' ? 'Move up' : 'Move down'],
      });
    return h('li', {
      key: `item-${option.value}`,
      attrs: { class: SV_CLASS.rankingItem, [SV_ATTR.value]: option.value },
      children: [
        h('span', {
          key: 'label',
          attrs: { class: SV_CLASS.rankingLabel },
          children: [label],
        }),
        directionButton('up', position === 0),
        directionButton('down', position === count - 1),
      ],
    });
  });
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: [
      h('fieldset', {
        key: 'fieldset',
        attrs: { class: SV_CLASS.fieldset },
        children: nonNullChildren([
          h('legend', {
            key: 'legend',
            attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}` },
            children: chrome.titleChildren,
          }),
          chrome.descriptionNode,
          chrome.prefilledNode,
          chrome.errorNode,
          h('ol', {
            key: 'ranking',
            attrs: { class: SV_CLASS.ranking, [SV_ATTR.prefilled]: markAttr(prefilled) },
            children: itemNodes,
          }),
          h('p', {
            key: 'status',
            attrs: { class: `${SV_CLASS.rankingStatus} ${SV_CLASS.visuallyHidden}`, role: 'status' },
            children: [status],
          }),
        ]),
      }),
    ],
  });
}

function renderText(input: RenderInput, question: Extract<Question, { type: 'text' }>): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('input', {
        key: 'control',
        attrs: {
          class: SV_CLASS.textInput,
          type: question.format === 'email' ? 'email' : 'text',
          id: inputId,
          name: `${chrome.prefix}-${question.id}`,
          value,
          'aria-required': chrome.required ? 'true' : undefined,
          'aria-invalid': markAttr(chrome.errors.length > 0),
          [SV_ATTR.prefilled]: markAttr(prefilled),
          'aria-describedby': chrome.describedBy,
        },
      }),
    ]),
  });
}

function renderLongtext(input: RenderInput, question: Extract<Question, { type: 'longtext' }>): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('textarea', {
        key: 'control',
        attrs: {
          class: SV_CLASS.textarea,
          id: inputId,
          name: `${chrome.prefix}-${question.id}`,
          rows: '4',
          'aria-required': chrome.required ? 'true' : undefined,
          'aria-invalid': markAttr(chrome.errors.length > 0),
          [SV_ATTR.prefilled]: markAttr(prefilled),
          'aria-describedby': chrome.describedBy,
        },
        props: { value },
      }),
    ]),
  });
}

function renderDropdown(input: RenderInput, question: QuestionDropdown): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
  const options: VNode[] = [
    h('option', { key: 'placeholder', attrs: { value: '' }, children: ['Select an option'] }),
    ...question.options.map((option, index) =>
      h('option', {
        key: `option-${index}`,
        attrs: { value: option.value },
        children: [resolveLocalizedText(option.label, input.locale)],
      }),
    ),
  ];
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('select', {
        key: 'control',
        attrs: {
          class: SV_CLASS.textInput,
          id: inputId,
          name: `${chrome.prefix}-${question.id}`,
          required: chrome.required ? '' : undefined,
          'aria-invalid': markAttr(chrome.errors.length > 0),
          [SV_ATTR.prefilled]: markAttr(prefilled),
          'aria-describedby': chrome.describedBy,
        },
        props: { value },
        children: options,
      }),
    ]),
  });
}

function renderNumber(input: RenderInput, question: QuestionNumber): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('input', {
        key: 'control',
        attrs: {
          class: SV_CLASS.textInput,
          type: 'number',
          id: inputId,
          name: `${chrome.prefix}-${question.id}`,
          value,
          min: question.min === undefined ? undefined : String(question.min),
          max: question.max === undefined ? undefined : String(question.max),
          step: question.step === undefined ? 'any' : String(question.step),
          inputmode:
            question.step !== undefined &&
            Number.isInteger(question.step) &&
            question.min !== undefined &&
            question.min >= 0 &&
            Number.isInteger(question.min) &&
            (question.max === undefined || question.max >= 0)
              ? 'numeric'
              : 'decimal',
          required: chrome.required ? '' : undefined,
          'aria-invalid': markAttr(chrome.errors.length > 0),
          [SV_ATTR.prefilled]: markAttr(prefilled),
          'aria-describedby': chrome.describedBy,
        },
      }),
    ]),
  });
}

function renderBoolean(input: RenderInput, question: QuestionBoolean): VNode {
  const chrome = questionChrome(input, question);
  const selected = answerAt(input.state.answers, question.id);
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledValue = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const invalid = chrome.errors.length > 0;
  const choices: Array<{ value: boolean; label: string }> = [
    { value: true, label: 'Yes' },
    { value: false, label: 'No' },
  ];
  const optionNodes: VNode[] = choices.map((choice, index) =>
    h('label', {
      key: `option-${choice.value}`,
      attrs: { class: SV_CLASS.option, [SV_ATTR.value]: String(choice.value) },
      children: [
        optionControl(
          {
            class: SV_CLASS.optionInput,
            type: 'radio',
            id: optionInputId(input.def, question.id, index),
            name: `${chrome.prefix}-${question.id}`,
            value: String(choice.value),
            required: chrome.required ? '' : undefined,
            'aria-invalid': markAttr(invalid),
            [SV_ATTR.prefilled]: markAttr(prefilledValue === choice.value),
            'aria-describedby': chrome.describedBy,
          },
          selected === choice.value,
        ),
        h('span', {
          key: 'label',
          attrs: { class: SV_CLASS.optionLabel },
          children: [choice.label],
        }),
      ],
    }),
  );
  return choiceQuestion(question, chrome, '', optionNodes);
}

function renderDate(input: RenderInput, question: QuestionDate): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const value = typeof raw === 'string' ? raw : '';
  const inputId = textInputId(input.def, question.id);
  const prefilled = prefilledKeyMatches(input, question, question.id);
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('input', {
        key: 'control',
        attrs: {
          class: SV_CLASS.textInput,
          type: 'date',
          id: inputId,
          name: `${chrome.prefix}-${question.id}`,
          value,
          placeholder: 'YYYY-MM-DD',
          required: chrome.required ? '' : undefined,
          'aria-invalid': markAttr(chrome.errors.length > 0),
          [SV_ATTR.prefilled]: markAttr(prefilled),
          'aria-describedby': chrome.describedBy,
        },
      }),
    ]),
  });
}

function renderSlider(input: RenderInput, question: QuestionSlider): VNode {
  const chrome = questionChrome(input, question);
  const raw = answerAt(input.state.answers, question.id);
  const hasAnswer = typeof raw === 'number' && Number.isFinite(raw);
  const rangeValue = hasAnswer ? raw : question.min;
  const display = hasAnswer ? String(raw) : 'No answer';
  const inputId = textInputId(input.def, question.id);
  const outputId = `${chrome.prefix}-${question.id}-value`;
  const noneId = sliderNoneId(input.def, question.id);
  const labelId = `${chrome.prefix}-${question.id}-label`;
  const noneLabelId = `${chrome.prefix}-${question.id}-none-label`;
  const prefilled = prefilledKeyMatches(input, question, question.id);
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h('label', {
        key: 'label',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.label}`, for: inputId, id: labelId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('div', {
        key: 'slider-field',
        attrs: { class: SV_CLASS.slider },
        children: [
          h('input', {
            key: 'control',
            attrs: {
              id: inputId,
              name: `${chrome.prefix}-${question.id}`,
              type: 'range',
              min: String(question.min),
              max: String(question.max),
              step: String(question.step ?? 1),
              value: String(rangeValue),
              'aria-valuetext': display,
              'aria-invalid': markAttr(chrome.errors.length > 0),
              [SV_ATTR.prefilled]: markAttr(prefilled),
              'aria-describedby': chrome.describedBy,
            },
            props: { value: String(rangeValue) },
          }),
          h('output', {
            key: 'value',
            attrs: { class: SV_CLASS.sliderValue, id: outputId, for: inputId },
            children: [display],
          }),
        ],
      }),
      h('label', {
        key: 'none-label',
        attrs: { class: SV_CLASS.option },
        children: [
          h('input', {
            key: 'input',
            attrs: {
              class: SV_CLASS.optionInput,
              type: 'checkbox',
              id: noneId,
              [SV_ATTR.sliderNone]: question.id,
              'aria-labelledby': `${noneLabelId} ${labelId}`,
              'aria-describedby': chrome.describedBy,
            },
            props: { checked: !hasAnswer },
          }),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel, id: noneLabelId },
            children: ['No answer'],
          }),
        ],
      }),
    ]),
  });
}

function renderInfo(input: RenderInput, question: Extract<Question, { type: 'info' }>, headingTag: HeadingTag): VNode {
  const title = resolveLocalizedText(question.title, input.locale);
  const description =
    question.description === undefined ? '' : resolveLocalizedText(question.description, input.locale);
  const descriptionNode =
    description === ''
      ? null
      : h('p', {
          key: 'description',
          attrs: { class: SV_CLASS.questionDescription },
          children: [description],
        });
  return h('div', {
    key: `question-${question.id}`,
    attrs: {
      class: `${SV_CLASS.question} ${SV_CLASS.info}`,
      [SV_ATTR.id]: question.id,
      [SV_ATTR.type]: 'info',
      [SV_ATTR.state]: 'normal',
    },
    children: nonNullChildren([
      h(headingTag, {
        key: 'title',
        attrs: { class: `${SV_CLASS.infoTitle} ${SV_CLASS.questionTitle}` },
        children: [title],
      }),
      descriptionNode,
    ]),
  });
}

function renderGrid(input: RenderInput, question: QuestionGrid, headingTag: HeadingTag): VNode {
  const chrome = questionChrome(input, question);
  const titleId = `${chrome.prefix}-${question.id}-title`;
  const prefilledBase = prefilledKeyMatches(input, question, question.id);
  const prefilledGrid = prefilledBase && input.prefilled !== undefined ? input.prefilled[question.id] : undefined;
  const prefilledRows = isRecord(prefilledGrid) ? prefilledGrid : null;
  const rowNodes: VNode[] = question.rows.map((row, rowIndex) => {
    const rowLabel = resolveLocalizedText(row.label, input.locale);
    const rowAnswer = gridRowAnswer(input.state.answers, question.id, row.value);
    const prefilledRow =
      prefilledRows !== null && Object.hasOwn(prefilledRows, row.value) ? prefilledRows[row.value] : undefined;
    const rowInvalid = gridRowInvalid(question.id, row.value, chrome.errors);
    const optionNodes: VNode[] = question.columns.map((column, columnIndex) => {
      const inputId = gridInputId(input.def, question.id, row.value, columnIndex);
      const checked = question.mode === 'single' ? rowAnswer === column.value : arrayContains(rowAnswer, column.value);
      const prefilledMark =
        question.mode === 'single' ? prefilledRow === column.value : arrayContains(prefilledRow, column.value);
      const inputType = question.mode === 'single' ? 'radio' : 'checkbox';
      const name = `${chrome.prefix}-${question.id}-${row.value}`;
      return h('label', {
        key: `col-${columnIndex}`,
        attrs: { class: `${SV_CLASS.option} ${SV_CLASS.gridOption}`, [SV_ATTR.value]: column.value },
        children: [
          optionControl(
            {
              class: SV_CLASS.optionInput,
              type: inputType,
              id: inputId,
              name,
              value: column.value,
              required: question.mode === 'single' && chrome.required ? '' : undefined,
              'aria-invalid': markAttr(rowInvalid),
              [SV_ATTR.prefilled]: markAttr(prefilledBase && prefilledMark),
              'aria-describedby': chrome.describedBy,
            },
            checked,
          ),
          h('span', {
            key: 'label',
            attrs: { class: SV_CLASS.optionLabel },
            children: [resolveLocalizedText(column.label, input.locale)],
          }),
        ],
      });
    });
    return h('fieldset', {
      key: `row-${rowIndex}-${row.value}`,
      attrs: { class: SV_CLASS.gridRow, [SV_ATTR.row]: row.value },
      children: [
        h('legend', {
          key: 'legend',
          attrs: { class: SV_CLASS.gridRowLabel },
          children: [rowLabel],
        }),
        h('div', {
          key: 'row-options',
          attrs: { class: SV_CLASS.gridOptions },
          children: optionNodes,
        }),
      ],
    });
  });
  return h('div', {
    key: `question-${question.id}`,
    attrs: { class: SV_CLASS.question, ...questionAttrs(question, chrome) },
    children: nonNullChildren([
      h(headingTag, {
        key: 'title',
        attrs: { class: `${SV_CLASS.questionTitle} ${SV_CLASS.gridTitle}`, id: titleId },
        children: chrome.titleChildren,
      }),
      chrome.descriptionNode,
      chrome.prefilledNode,
      chrome.errorNode,
      h('div', {
        key: 'grid',
        attrs: {
          class: SV_CLASS.grid,
          role: 'group',
          'aria-labelledby': titleId,
        },
        children: rowNodes,
      }),
    ]),
  });
}

function primaryControlId(
  def: SurveyDefinition,
  question: Question,
  answers: Answers,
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
    case 'nps':
      return optionInputId(def, question.id, 0);
    case 'rating':
      return optionInputId(def, question.id, 0);
    case 'ranking': {
      const first = rankingOrder(question, answers)[0];
      if (!first) return null;
      const index = rankingOptionIndex(question, first.value);
      return rankingMoveId(def, question.id, index, question.options.length > 1 ? 'down' : 'up');
    }
    case 'text':
    case 'longtext':
    case 'dropdown':
    case 'number':
    case 'date':
    case 'slider':
      return textInputId(def, question.id);
    case 'boolean':
      return optionInputId(def, question.id, 0);
    case 'grid': {
      const row = question.rows[0];
      if (!row) return null;
      return gridInputId(def, question.id, row.value, 0);
    }
    default:
      return null;
  }
}

function errorTargetId(input: RenderInput, question: Question, issue: Issue): string | null {
  if (issue.path.endsWith('.other')) {
    const base = answerAt(input.state.answers, question.id);
    if (isOtherEnabled(question) && selectsOther(question, base)) {
      return otherInputId(input.def, question.id);
    }
    return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
  }
  if (question.type === 'grid') {
    const prefix = `/answers/${question.id}/`;
    if (issue.path.startsWith(prefix)) {
      const remainder = issue.path.slice(prefix.length);
      const slash = remainder.indexOf('/');
      const rowKey = slash === -1 ? remainder : remainder.slice(0, slash);
      if (question.rows.some((row) => row.value === rowKey)) {
        return gridInputId(input.def, question.id, rowKey, 0);
      }
    }
  }
  return primaryControlId(input.def, question, input.state.answers, input.optionOrder);
}

type ErrorGroup = { targetId: string; title: string; messages: string[] };

function errorGroups(input: RenderInput, questionMap: Map<string, RenderableQuestion>): ErrorGroup[] {
  const groups = new Map<string, ErrorGroup>();
  for (const questionId of input.state.page.questions) {
    const question = questionMap.get(questionId);
    const issues = input.state.errors[questionId];
    if (!question || !issues || issues.length === 0) continue;
    const title = resolveLocalizedText(question.title, input.locale);
    for (const issue of issues) {
      const targetId = errorTargetId(input, question, issue);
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

function renderErrorSummary(input: RenderInput, questionMap: Map<string, RenderableQuestion>): VNode | null {
  const groups = errorGroups(input, questionMap);
  if (groups.length === 0) return null;
  const titleId = `${surveyPrefix(input.def)}-error-summary-title`;
  const items: VNode[] = groups.map((group) =>
    h('li', {
      key: `summary-${group.targetId}`,
      children: [
        h('a', {
          key: 'link',
          attrs: {
            class: SV_CLASS.errorSummaryLink,
            href: `#${group.targetId}`,
          },
          children: [`${group.title}: ${group.messages.join(' ')}`],
        }),
      ],
    }),
  );
  return h('div', {
    key: 'error-summary',
    attrs: {
      class: SV_CLASS.errorSummary,
      role: 'alert',
      tabindex: '-1',
      [SV_ATTR.errorSummary]: '',
      'aria-labelledby': titleId,
    },
    children: [
      h('h2', {
        key: 'title',
        attrs: { class: SV_CLASS.errorSummaryTitle, id: titleId },
        children: ['There is a problem'],
      }),
      h('ul', {
        key: 'list',
        attrs: { class: SV_CLASS.errorSummaryList },
        children: items,
      }),
    ],
  });
}

function renderQuestion(input: RenderInput, question: RenderableQuestion, headingTag: HeadingTag): VNode {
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
      return renderInfo(input, question, headingTag);
    case 'grid':
      return renderGrid(input, question, headingTag);
    case 'dropdown':
      return renderDropdown(input, question);
    case 'number':
      return renderNumber(input, question);
    case 'boolean':
      return renderBoolean(input, question);
    case 'date':
      return renderDate(input, question);
    case 'slider':
      return renderSlider(input, question);
    case 'nps':
    case 'rating':
      return renderScaleChoice(input, question);
    case 'ranking':
      return renderRanking(input, question);
  }
}

function renderPage(
  input: RenderInput,
  questionMap: Map<string, RenderableQuestion>,
  sectionMap: Map<string, Section>,
  sectionByQuestion: Map<string, string>,
): VNode {
  const state = input.state;
  const multipleSections = state.page.sections.length > 1;
  const firstSection = state.page.sections[0] === undefined ? undefined : sectionMap.get(state.page.sections[0]);
  const firstTitle =
    !multipleSections && firstSection?.title !== undefined
      ? resolveLocalizedText(firstSection.title, input.locale)
      : '';
  const headingText = firstTitle !== '' ? firstTitle : resolveLocalizedText(input.def.title, input.locale);
  const headingId = `${surveyPrefix(input.def)}-page-heading`;
  const summary = renderErrorSummary(input, questionMap);
  const sectionNodes: VNode[] = state.page.sections.map((sectionId) => {
    const section = sectionMap.get(sectionId);
    const description =
      section?.description === undefined ? '' : resolveLocalizedText(section.description, input.locale);
    const sectionTitle =
      multipleSections && section?.title !== undefined ? resolveLocalizedText(section.title, input.locale) : '';
    const headingTag: HeadingTag = multipleSections && sectionTitle !== '' ? 'h4' : 'h3';
    const questionNodes = state.page.questions
      .filter((questionId) => sectionByQuestion.get(questionId) === sectionId)
      .map((questionId) => {
        const question = questionMap.get(questionId);
        return question ? renderQuestion(input, question, headingTag) : null;
      })
      .filter((node): node is VNode => node !== null);
    return h('section', {
      key: `section-${sectionId}`,
      attrs: { class: SV_CLASS.section, [SV_ATTR.section]: sectionId },
      children: nonNullChildren([
        sectionTitle === ''
          ? null
          : h('h3', {
              key: 'section-heading',
              attrs: { class: SV_CLASS.sectionTitle },
              children: [sectionTitle],
            }),
        description === ''
          ? null
          : h('p', {
              key: 'description',
              attrs: { class: SV_CLASS.sectionDescription },
              children: [description],
            }),
        ...questionNodes,
      ]),
    });
  });
  const actionChildren: VNode[] = [];
  if (state.canGoBack) {
    actionChildren.push(
      h('button', {
        key: 'back',
        attrs: {
          type: 'button',
          class: `${SV_CLASS.button} ${SV_CLASS.buttonBack}`,
          [SV_ATTR.action]: 'back',
        },
        children: ['Back'],
      }),
    );
  }
  actionChildren.push(
    h('button', {
      key: 'primary',
      attrs: {
        type: 'submit',
        class: `${SV_CLASS.button} ${state.isLastPage ? SV_CLASS.buttonSubmit : SV_CLASS.buttonNext}`,
        [SV_ATTR.action]: state.isLastPage ? 'submit' : 'next',
      },
      children: [state.isLastPage ? 'Submit' : 'Next'],
    }),
  );
  const actions = h('div', {
    key: 'actions',
    attrs: { class: SV_CLASS.actions },
    children: actionChildren,
  });
  const pageChildren = nonNullChildren([
    summary,
    h('h2', {
      key: 'page-heading',
      attrs: {
        class: SV_CLASS.pageHeading,
        id: headingId,
        [SV_ATTR.pageHeading]: '',
        tabindex: '-1',
      },
      children: [headingText],
    }),
    ...sectionNodes,
  ]);
  const splitActions = input.exitHook === true;
  const page = h('section', {
    key: 'page',
    attrs: { class: SV_CLASS.page, [SV_ATTR.page]: String(state.progress.currentPage) },
    children: splitActions ? pageChildren : [...pageChildren, actions],
  });
  return h('form', {
    key: 'form',
    attrs: { class: SV_CLASS.form, novalidate: '' },
    children: splitActions ? [page, actions] : [page],
  });
}

function renderEnding(input: RenderInput): VNode {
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
  const children: VNode[] = [
    h('h2', {
      key: 'ending-heading',
      attrs: {
        class: `${SV_CLASS.pageHeading} ${SV_CLASS.endingTitle}`,
        [SV_ATTR.pageHeading]: '',
        tabindex: '-1',
      },
      children: [title],
    }),
  ];
  if (description !== '') {
    children.push(
      h('p', {
        key: 'ending-description',
        attrs: { class: SV_CLASS.endingDescription },
        children: [description],
      }),
    );
  }
  if (input.submitting === true) {
    children.push(
      h('p', {
        key: 'status',
        attrs: { class: SV_CLASS.status, role: 'status' },
        children: ['Submitting…'],
      }),
    );
  }
  if (input.submitError !== undefined && input.submitError !== null && input.submitError !== '') {
    children.push(
      h('div', {
        key: 'submit-error',
        attrs: {
          class: `${SV_CLASS.errorSummary} ${SV_CLASS.submitError}`,
          role: 'alert',
          tabindex: '-1',
          [SV_ATTR.errorSummary]: '',
        },
        children: [
          h('p', {
            key: 'message',
            attrs: { class: SV_CLASS.errorMessage },
            children: [input.submitError],
          }),
          h('button', {
            key: 'retry',
            attrs: {
              type: 'button',
              class: `${SV_CLASS.button} ${SV_CLASS.buttonSubmit}`,
              [SV_ATTR.action]: 'retry',
            },
            children: ['Try again'],
          }),
        ],
      }),
    );
  }
  return h('div', {
    key: 'ending',
    attrs: {
      class: SV_CLASS.ending,
      'aria-busy': input.submitting === true ? 'true' : undefined,
    },
    children,
  });
}

export function renderSurvey(input: RenderInput): VNode {
  assertRenderable(input.def);
  const state = input.state;
  const questionMap = new Map<string, RenderableQuestion>();
  const sectionMap = new Map<string, Section>();
  const sectionByQuestion = new Map<string, string>();
  for (const section of input.def.sections) {
    if (!sectionMap.has(section.id)) sectionMap.set(section.id, section);
    for (const question of section.questions) {
      if (!questionMap.has(question.id) && isRenderableQuestion(question)) {
        questionMap.set(question.id, question);
      }
      if (!sectionByQuestion.has(question.id)) sectionByQuestion.set(question.id, section.id);
    }
  }
  const prefilledCount = Object.keys(input.prefilled ?? {}).length;
  const rejectedCount = input.rejectedCount ?? 0;
  const title = resolveLocalizedText(input.def.title, input.locale);
  const description =
    input.def.description === undefined ? '' : resolveLocalizedText(input.def.description, input.locale);
  const headerChildren: VNode[] = [h('h1', { key: 'title', attrs: { class: SV_CLASS.title }, children: [title] })];
  if (description !== '') {
    headerChildren.push(
      h('p', {
        key: 'description',
        attrs: { class: SV_CLASS.description },
        children: [description],
      }),
    );
  }
  if (input.exitHook === true) {
    headerChildren.push(
      h('label', {
        key: 'motion-toggle',
        attrs: { class: SV_CLASS.motionToggle },
        children: [
          h('input', {
            key: 'input',
            attrs: { type: 'checkbox', [SV_ATTR.motionToggle]: '' },
            props: { checked: input.skipAnimations === true },
          }),
          h('span', { key: 'label', children: ['Skip animations'] }),
        ],
      }),
    );
  }
  const header = h('header', {
    key: 'header',
    attrs: { class: SV_CLASS.header },
    children: headerChildren,
  });
  const notices: VNode[] = [];
  if (prefilledCount > 0) {
    notices.push(
      h('p', {
        key: 'prefill-notice',
        attrs: {
          class: `${SV_CLASS.notice} ${SV_CLASS.prefillNotice}`,
          role: 'status',
          [SV_ATTR.notice]: 'prefilled',
        },
        children: [`${prefilledCount} answers were prefilled, please review`],
      }),
    );
  }
  if (rejectedCount > 0) {
    notices.push(
      h('p', {
        key: 'prefill-rejected',
        attrs: {
          class: `${SV_CLASS.notice} ${SV_CLASS.prefillRejected}`,
          role: 'status',
          [SV_ATTR.notice]: 'prefill-rejected',
        },
        children: [
          `${rejectedCount} prefilled ${rejectedCount === 1 ? 'answer was' : 'answers were'} invalid and ignored.`,
        ],
      }),
    );
  }
  const progress =
    state.status === 'in-progress' && state.progress.totalPages > 0
      ? h('p', {
          key: 'progress',
          attrs: {
            class: SV_CLASS.progress,
            role: 'status',
            [SV_ATTR.progress]: '',
          },
          children: [progressText(state.progress)],
        })
      : null;
  const body =
    state.status === 'in-progress'
      ? renderPage(input, questionMap, sectionMap, sectionByQuestion)
      : renderEnding(input);
  const className = input.unstyled === true ? `${SV_CLASS.root} ${SV_CLASS.unstyled}` : SV_CLASS.root;
  return h('div', {
    key: 'root',
    attrs: {
      class: className,
      [SV_ATTR.id]: input.def.id,
      [SV_ATTR.state]: state.status,
    },
    children: nonNullChildren([header, ...notices, progress, body]),
  });
}

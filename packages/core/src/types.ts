import type { Question, SurveyDefinition } from './types.generated.js';

export type Answers = Record<string, unknown>;
export type HiddenValues = Record<string, string>;

export type Page = {
  sections: string[];
  questions: string[];
};

export type ResolvedPath = {
  sections: string[];
  visible: Set<string>;
  end: 'complete' | 'screen-out';
};

export type IssueSeverity = 'error' | 'warning';

export type Issue = {
  code: string;
  severity: IssueSeverity;
  path: string;
  message: string;
  hint?: string;
};

export type SubmissionMeta = {
  outcome: 'complete' | 'screen-out';
  prefilled: Record<string, unknown>;
  startToken?: string;
  client?: Record<string, unknown>;
};

export type Submission = {
  schemaVersion: 1;
  surveyId: string;
  definitionHash: string;
  answers: Answers;
  hidden: HiddenValues;
  meta: SubmissionMeta;
};

export type CsvColumn = {
  header: string;
  value(answer: unknown, submission: Submission): string | number | boolean | null | undefined;
};

export type SurveyStatus = 'in-progress' | 'complete' | 'screen-out';

export type Progress = {
  currentPage: number;
  totalPages: number;
  answered: number;
  total: number;
};

export type State = {
  status: SurveyStatus;
  page: Page;
  answers: Answers;
  hidden: HiddenValues;
  errors: Record<string, Issue[]>;
  progress: Progress;
  canGoBack: boolean;
  isLastPage: boolean;
};

export type StepChangedEvent = {
  from: number;
  to: number;
  direction: 'next' | 'back';
};

export type AnswerCommittedEvent = {
  id: string;
  value: unknown;
};

export type SurveyEventMap = {
  'step-changed': StepChangedEvent;
  'answer-committed': AnswerCommittedEvent;
};

export type SurveyOptions = {
  answers?: Answers;
  hidden?: HiddenValues;
  locale?: string;
  types?: readonly QuestionType[];
  seed?: string | number;
  prefilled?: Answers;
  prefill?: Answers;
  startToken?: string;
};

export type ToSubmissionOptions = {
  client?: Record<string, unknown>;
  startToken?: string;
};

export type NextOptions = {
  blocked?: Record<string, Issue[]>;
};

export type Survey = {
  getState(): State;
  subscribe(listener: (state: State) => void): () => void;
  on<E extends keyof SurveyEventMap>(event: E, listener: (payload: SurveyEventMap[E]) => void): () => void;
  setAnswer(id: string, value: unknown): void;
  next(options?: NextOptions): void;
  back(): void;
  toSubmission(hash: string, options?: ToSubmissionOptions): Submission;
  getOptionOrder(questionId: string): string[];
};

export type QuestionType = {
  type: string;
  validate(
    value: unknown,
    question: Question,
    context: { def: SurveyDefinition; answers: Answers; hidden: HiddenValues },
  ): string[] | null;
  isEmpty?(value: unknown): boolean;
  csvColumns?(question: Question, def: SurveyDefinition): CsvColumn[];
};

const builtinTypeNames = [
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
] as const satisfies readonly Question['type'][];

type MissingBuiltinTypeName = Exclude<Question['type'], (typeof builtinTypeNames)[number]>;

export const BUILTIN_TYPE_NAMES: MissingBuiltinTypeName extends never ? typeof builtinTypeNames : never =
  Object.freeze(builtinTypeNames);

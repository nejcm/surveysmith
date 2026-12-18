import type { Question, SurveyDefinition } from './types.generated';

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

export const BUILTIN_TYPE_NAMES: ReadonlySet<string> = new Set([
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
  'nps',
  'rating',
  'date',
  'slider',
  'ranking',
]);

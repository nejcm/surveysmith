export type SurveyId = string;
export type LocalizedText =
  | string
  | {
      [k: string]: string;
    };
export type Id = string;
export type Condition = ConditionAll | ConditionAny | ConditionNot | ConditionLeaf;
export type ConditionQuestion = string;
export type Scalar = string | number | boolean;
export type ScalarList = Scalar[];
export type Comparable = string | number;
export type Question =
  | QuestionSingle
  | QuestionMulti
  | QuestionGrid
  | QuestionAgree
  | QuestionText
  | QuestionLongtext
  | QuestionInfo
  | QuestionDropdown
  | QuestionNumber
  | QuestionBoolean
  | QuestionNps
  | QuestionRating
  | QuestionDate
  | QuestionSlider
  | QuestionRanking;
export type Options = Option[];

export interface SurveyDefinition {
  schemaVersion: 1;
  id: SurveyId;
  title: LocalizedText;
  description?: LocalizedText;
  pagination?: 'single-page' | 'section' | 'question';
  hidden?: HiddenField[];
  sections: Section[];
  endings?: Endings;
}
export interface HiddenField {
  id: Id;
  values?: string[];
}
export interface Section {
  id: Id;
  title?: LocalizedText;
  description?: LocalizedText;
  pagination?: 'section' | 'question';
  visibleIf?: Condition;
  questions: Question[];
  next?: NextRule[];
}
export interface ConditionAll {
  all: Condition[];
}
export interface ConditionAny {
  any: Condition[];
}
export interface ConditionNot {
  not: Condition;
}
export interface ConditionLeaf {
  q: ConditionQuestion;
  eq?: Scalar;
  ne?: Scalar;
  in?: ScalarList;
  notIn?: ScalarList;
  gt?: Comparable;
  gte?: Comparable;
  lt?: Comparable;
  lte?: Comparable;
  contains?: Scalar;
  answered?: boolean;
}
export interface QuestionSingle {
  id: Id;
  type: 'single';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  options: Options;
  other?: boolean;
}
export interface Option {
  value: string;
  label: LocalizedText;
  exclusive?: boolean;
}
export interface QuestionMulti {
  id: Id;
  type: 'multi';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  options: Options;
  other?: boolean;
  shuffle?: boolean;
}
export interface QuestionGrid {
  id: Id;
  type: 'grid';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  mode: 'single' | 'multi';
  rows: GridItem[];
  columns: GridItem[];
}
export interface GridItem {
  value: string;
  label: LocalizedText;
}
export interface QuestionAgree {
  id: Id;
  type: 'agree';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  naOption?: NaOption;
}
export interface NaOption {
  label: LocalizedText;
}
export interface QuestionText {
  id: Id;
  type: 'text';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  format?: 'email' | 'url' | 'tel';
  minLength?: number;
  maxLength?: number;
}
export interface QuestionLongtext {
  id: Id;
  type: 'longtext';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  minLength?: number;
  maxLength?: number;
}
export interface QuestionInfo {
  id: Id;
  type: 'info';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
}
export interface QuestionDropdown {
  id: Id;
  type: 'dropdown';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  options: Options;
  other?: boolean;
}
export interface QuestionNumber {
  id: Id;
  type: 'number';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  min?: number;
  max?: number;
  step?: number;
}
export interface QuestionBoolean {
  id: Id;
  type: 'boolean';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
}
export interface QuestionNps {
  id: Id;
  type: 'nps';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
}
export interface QuestionRating {
  id: Id;
  type: 'rating';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  /**
   * Number of rating levels; defaults to 5.
   */
  max?: number;
}
export interface QuestionDate {
  id: Id;
  type: 'date';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
}
export interface QuestionSlider {
  id: Id;
  type: 'slider';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  min: number;
  max: number;
  step?: number;
}
export interface QuestionRanking {
  id: Id;
  type: 'ranking';
  title: LocalizedText;
  description?: LocalizedText;
  required?: boolean;
  visibleIf?: Condition;
  agent?: 'ask' | 'infer';
  options: Options;
}
export interface NextRule {
  if?: Condition;
  goto?: Id;
  end?: 'complete' | 'screen-out';
}
export interface Endings {
  complete?: EndingScreen;
  'screen-out'?: EndingScreen;
}
export interface EndingScreen {
  title: LocalizedText;
  description?: LocalizedText;
}

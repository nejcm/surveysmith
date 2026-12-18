export const SCHEMA_KEYWORD_CODES = {
  type: 'schema/type',
  required: 'schema/required',
  enum: 'schema/enum',
  const: 'schema/const',
  pattern: 'schema/pattern',
  additionalProperties: 'schema/additional-properties',
  minItems: 'schema/min-items',
  minProperties: 'schema/min-properties',
  maxProperties: 'schema/max-properties',
  minLength: 'schema/min-length',
  minimum: 'schema/minimum',
  exclusiveMinimum: 'schema/exclusive-minimum',
  propertyNames: 'schema/property-names',
  uniqueItems: 'schema/unique-items',
  anyOf: 'schema/any-of',
  oneOf: 'schema/one-of',
  if: 'schema/if',
  'false schema': 'schema/false-schema',
} as const;

export const SCHEMA_LOADER_CODES = ['schema/parse-error', 'schema/duplicate-key'] as const;

export const SCHEMA_CODES: readonly string[] = [...SCHEMA_LOADER_CODES, ...Object.values(SCHEMA_KEYWORD_CODES)];

export const LINT_CODE = {
  yamlBooleanLike: 'lint/yaml-boolean-like',
  gridTooWide: 'lint/grid-too-wide',
  localeMissingEn: 'lint/locale-missing-en',
  longChoiceNotDropdown: 'lint/long-choice-not-dropdown',
  estimatedCompletionTime: 'lint/estimated-completion-time',
} as const;

export const LINT_CODES: readonly string[] = Object.values(LINT_CODE);

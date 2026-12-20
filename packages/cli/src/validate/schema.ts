import { Ajv, type ValidateFunction } from 'ajv';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

type SchemaObject = Record<string, unknown>;
type SchemaDefinitions = Record<string, unknown>;

type RootSchema = {
  $schema?: string;
  definitions: SchemaDefinitions;
};

type BranchMap = Map<string, string>;

export type LocalizedFieldLayout =
  | { kind: 'localized' }
  | { kind: 'array'; item: LocalizedFieldLayout }
  | { kind: 'object'; properties: readonly (readonly [string, LocalizedFieldLayout])[] };

const LOCALIZED_REF = '#/definitions/localizedText';
const SKIP_LOCALIZED_REFS: ReadonlySet<string> = new Set(['#/definitions/question', '#/definitions/section']);

type ValidatorSet = {
  ajv: Ajv;
  baseSchema: RootSchema;
  root: ValidateFunction;
  questionTypeEnum: unknown[];
  questionBranches: BranchMap;
  rootLocalized: LocalizedFieldLayout | null;
  sectionLocalized: LocalizedFieldLayout | null;
  questionLocalized: Map<string, LocalizedFieldLayout | null>;
  questionValidators: Map<string, ValidateFunction>;
  conditionValidators: Map<string, ValidateFunction>;
  nextValidators: Map<string, ValidateFunction>;
  localizedString: ValidateFunction;
  localizedObject: ValidateFunction;
};

let cachedValidators: ValidatorSet | null = null;

function schemaPathCandidates(): URL[] {
  return [new URL('./schema/v1.json', import.meta.url), new URL('../../../../schema/v1.json', import.meta.url)];
}

function loadSchemaJson(): RootSchema {
  for (const candidate of schemaPathCandidates()) {
    const path = fileURLToPath(candidate);
    if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')) as RootSchema;
  }
  throw new Error('Could not locate schema/v1.json');
}

function cloneSchema<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function deriveQuestionLayout(questionDefinition: SchemaObject): {
  questionTypeEnum: unknown[];
  questionBranches: BranchMap;
} {
  const properties = questionDefinition.properties as SchemaObject | undefined;
  const typeProperty = properties?.type as SchemaObject | undefined;
  const questionTypeEnum = Array.isArray(typeProperty?.enum) ? (typeProperty.enum as unknown[]) : [];
  const questionBranches: BranchMap = new Map();
  const allOf = questionDefinition.allOf;
  if (Array.isArray(allOf)) {
    for (const branch of allOf) {
      if (!branch || typeof branch !== 'object') continue;
      const entry = branch as SchemaObject;
      const ifSchema = entry.if as SchemaObject | undefined;
      const ifProperties = ifSchema?.properties as SchemaObject | undefined;
      const typeSchema = ifProperties?.type as SchemaObject | undefined;
      const typeName = typeSchema?.const;
      const thenSchema = entry.then as SchemaObject | undefined;
      const ref = thenSchema?.$ref;
      if (typeof typeName !== 'string' || typeof ref !== 'string') continue;
      const refName = ref.slice(ref.lastIndexOf('/') + 1);
      questionBranches.set(typeName, refName);
    }
  }
  return { questionTypeEnum, questionBranches };
}

function deriveLocalizedLayout(
  node: unknown,
  definitions: SchemaDefinitions,
  visiting = new Set<string>(),
): LocalizedFieldLayout | null {
  if (!node || typeof node !== 'object') return null;
  const schema = node as SchemaObject;
  const ref = schema.$ref;
  if (typeof ref === 'string') {
    if (ref === LOCALIZED_REF) return { kind: 'localized' };
    if (SKIP_LOCALIZED_REFS.has(ref) || !ref.startsWith('#/definitions/')) return null;
    const refName = ref.slice('#/definitions/'.length);
    if (visiting.has(refName)) return null;
    visiting.add(refName);
    const resolved = deriveLocalizedLayout(definitions[refName], definitions, visiting);
    visiting.delete(refName);
    return resolved;
  }
  if (schema.type === 'array' && schema.items !== undefined) {
    const item = deriveLocalizedLayout(schema.items, definitions, visiting);
    return item ? { kind: 'array', item } : null;
  }
  const properties = schema.properties;
  if (properties && typeof properties === 'object') {
    const entries: [string, LocalizedFieldLayout][] = [];
    for (const [key, value] of Object.entries(properties as SchemaObject)) {
      const child = deriveLocalizedLayout(value, definitions, visiting);
      if (child) entries.push([key, child]);
    }
    return entries.length > 0 ? { kind: 'object', properties: entries } : null;
  }
  return null;
}

function compileBranch(
  ajv: Ajv,
  baseSchema: RootSchema,
  refName: string,
  patch: (definitions: SchemaDefinitions) => void,
): ValidateFunction {
  const definitions = cloneSchema(baseSchema.definitions);
  patch(definitions);
  const schema = {
    $schema: baseSchema.$schema,
    definitions,
    $ref: `#/definitions/${refName}`,
  };
  return ajv.compile(schema);
}

function compileRoot(
  ajv: Ajv,
  baseSchema: RootSchema,
  patch: (definitions: SchemaDefinitions) => void,
): ValidateFunction {
  const schema = cloneSchema(baseSchema as unknown as SchemaObject);
  delete schema.$id;
  const definitions = schema.definitions as SchemaDefinitions;
  patch(definitions);
  return ajv.compile(schema);
}

function createValidators(): ValidatorSet {
  const baseSchema = loadSchemaJson();
  const ajv = new Ajv({ allErrors: true, strict: false, logger: false });
  const originalQuestion = baseSchema.definitions.question as SchemaObject;
  const { questionTypeEnum, questionBranches } = deriveQuestionLayout(originalQuestion);

  const questionStub: SchemaObject = {
    type: 'object',
    required: ['type'],
    properties: {
      type: { enum: questionTypeEnum },
    },
  };

  const compiledRoot = compileRoot(ajv, baseSchema, (definitions) => {
    definitions.question = questionStub;
    definitions.condition = true;
    definitions.localizedText = true;
    definitions.nextRule = true;
  });

  const localizedOriginal = baseSchema.definitions.localizedText as { oneOf?: SchemaObject[] } | undefined;
  const localizedBranches = localizedOriginal?.oneOf ?? [];
  const localizedStringSchema = localizedBranches[0] ?? { type: 'string', minLength: 1 };
  const localizedObjectSchema = localizedBranches[1] ?? {
    type: 'object',
    minProperties: 1,
  };
  const localizedString = ajv.compile(cloneSchema(localizedStringSchema));
  const localizedObject = ajv.compile(cloneSchema(localizedObjectSchema));

  const rootLocalized = deriveLocalizedLayout(baseSchema, baseSchema.definitions);
  const sectionLocalized = deriveLocalizedLayout(baseSchema.definitions.section, baseSchema.definitions);
  const questionLocalized = new Map<string, LocalizedFieldLayout | null>();
  for (const [typeName, refName] of questionBranches) {
    questionLocalized.set(typeName, deriveLocalizedLayout(baseSchema.definitions[refName], baseSchema.definitions));
  }

  return {
    ajv,
    baseSchema,
    root: compiledRoot,
    questionTypeEnum,
    questionBranches,
    rootLocalized,
    sectionLocalized,
    questionLocalized,
    questionValidators: new Map(),
    conditionValidators: new Map(),
    nextValidators: new Map(),
    localizedString,
    localizedObject,
  };
}

export function validators(): ValidatorSet {
  if (!cachedValidators) cachedValidators = createValidators();
  return cachedValidators;
}

export function questionLocalizedLayout(typeName: string): LocalizedFieldLayout | null {
  return validators().questionLocalized.get(typeName) ?? null;
}

export function questionValidator(typeName: string): ValidateFunction | null {
  const set = validators();
  const refName = set.questionBranches.get(typeName);
  if (!refName) return null;
  let validate = set.questionValidators.get(typeName);
  if (!validate) {
    validate = compileBranch(set.ajv, set.baseSchema, refName, (definitions) => {
      definitions.condition = true;
      definitions.localizedText = true;
      definitions.nextRule = true;
    });
    set.questionValidators.set(typeName, validate);
  }
  return validate;
}

export function conditionValidator(branchRef: string): ValidateFunction {
  const set = validators();
  let validate = set.conditionValidators.get(branchRef);
  if (!validate) {
    validate = compileBranch(set.ajv, set.baseSchema, branchRef, (definitions) => {
      definitions.condition = true;
      definitions.localizedText = true;
    });
    set.conditionValidators.set(branchRef, validate);
  }
  return validate;
}

export function nextValidator(branchRef: string): ValidateFunction {
  const set = validators();
  let validate = set.nextValidators.get(branchRef);
  if (!validate) {
    validate = compileBranch(set.ajv, set.baseSchema, branchRef, (definitions) => {
      definitions.condition = true;
      definitions.localizedText = true;
    });
    set.nextValidators.set(branchRef, validate);
  }
  return validate;
}

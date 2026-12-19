import { Ajv, type ErrorObject, type ValidateFunction } from 'ajv';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SCHEMA_KEYWORD_CODES } from '../codes.js';
import { MAX_CONDITION_DEPTH, type Issue } from '../types.js';

type SchemaObject = Record<string, unknown>;
type SchemaDefinitions = Record<string, unknown>;

type RootSchema = {
  $schema?: string;
  definitions: SchemaDefinitions;
};

type BranchMap = Map<string, string>;

type ValidatorSet = {
  ajv: Ajv;
  baseSchema: RootSchema;
  root: ValidateFunction;
  questionTypeEnum: unknown[];
  questionBranches: BranchMap;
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

  return {
    ajv,
    baseSchema,
    root: compiledRoot,
    questionTypeEnum,
    questionBranches,
    questionValidators: new Map(),
    conditionValidators: new Map(),
    nextValidators: new Map(),
    localizedString,
    localizedObject,
  };
}

function validators(): ValidatorSet {
  if (!cachedValidators) cachedValidators = createValidators();
  return cachedValidators;
}

function questionValidator(typeName: string): ValidateFunction | null {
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

function conditionValidator(branchRef: string): ValidateFunction {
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

function nextValidator(branchRef: string): ValidateFunction {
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

function unescapePointerSegment(segment: string): string {
  return segment.replaceAll('~1', '/').replaceAll('~0', '~');
}

function lastPointerSegment(path: string): string {
  if (!path) return '';
  const slash = path.lastIndexOf('/');
  return unescapePointerSegment(path.slice(slash + 1));
}

function keywordToCode(keyword: string): string {
  const mapped = Object.hasOwn(SCHEMA_KEYWORD_CODES, keyword)
    ? (SCHEMA_KEYWORD_CODES as Record<string, string>)[keyword]
    : undefined;
  if (mapped !== undefined) return mapped;
  const name = keyword
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replaceAll(' ', '-')
    .toLowerCase();
  return `schema/${name}`;
}

const VALID_OPERATORS_HINT = 'eq, ne, in, notIn, gt, gte, lt, lte, contains, answered';

type ErrorContext = {
  conditionLeaf?: boolean;
  nextRule?: boolean;
};

function formatList(values: unknown[]): string {
  return values.map((value) => String(value)).join(', ');
}

function mapAjvError(error: ErrorObject, fullPath: string, context: ErrorContext): Issue {
  const params = error.params as Record<string, unknown>;
  const keyword = error.keyword;
  const code = keywordToCode(keyword);
  const property = lastPointerSegment(fullPath);
  const missingProperty = typeof params.missingProperty === 'string' ? params.missingProperty : '';
  const additionalProperty = typeof params.additionalProperty === 'string' ? params.additionalProperty : '';
  const allowedValues = Array.isArray(params.allowedValues) ? params.allowedValues : [];
  const limit = typeof params.limit === 'number' ? params.limit : undefined;

  let message = error.message ?? 'Invalid value.';
  let hint: string | undefined;

  switch (keyword) {
    case 'type': {
      const expected = typeof params.type === 'string' ? params.type : 'valid';
      message = `Value must be of type ${expected}.`;
      hint =
        expected === 'string'
          ? 'Use a string; quote YAML strings'
          : expected === 'object'
            ? 'Use a mapping/object.'
            : expected === 'array'
              ? 'Use a list/array.'
              : expected === 'boolean'
                ? 'Use true or false; YAML 1.2 reads yes, no, on and off as strings.'
                : `Use a ${expected} value.`;
      break;
    }
    case 'required': {
      message = `Missing required property "${missingProperty}".`;
      hint = context.nextRule
        ? `Add "${missingProperty}" (or "${missingProperty === 'goto' ? 'end' : 'goto'}")`
        : `Add "${missingProperty}"`;
      break;
    }
    case 'enum': {
      message = `Value must be one of: ${formatList(allowedValues)}.`;
      hint = `Use one of: ${formatList(allowedValues)}`;
      break;
    }
    case 'const': {
      const expected = Object.hasOwn(params, 'allowedValue')
        ? JSON.stringify(params.allowedValue)
        : 'the required value';
      const rendered = expected ?? 'the required value';
      message = `Value must be ${rendered}.`;
      hint = property ? `Set "${property}" to ${rendered}` : `Use ${rendered}`;
      break;
    }
    case 'pattern': {
      const pattern = typeof params.pattern === 'string' ? params.pattern : '';
      message = `Value does not match pattern ${pattern}.`;
      hint = `Match pattern ${pattern}; ids are lowercase (for example "team_size")`;
      break;
    }
    case 'additionalProperties': {
      message = `Unknown property "${additionalProperty}".`;
      if (context.conditionLeaf) {
        hint = `Remove "${additionalProperty}" or use a valid operator: ${VALID_OPERATORS_HINT}`;
      } else {
        hint = `Remove or rename "${additionalProperty}"`;
      }
      break;
    }
    case 'minItems': {
      message = `Array must contain at least ${limit ?? 1} item(s).`;
      hint = `Add at least ${limit ?? 1} item(s).`;
      break;
    }
    case 'minProperties': {
      message = `Object must have at least ${limit ?? 1} property/properties.`;
      hint = context.conditionLeaf
        ? `Add an operator: ${VALID_OPERATORS_HINT}`
        : `Add at least ${limit ?? 1} property.`;
      break;
    }
    case 'maxProperties': {
      message = `Object must have at most ${limit ?? 1} properties.`;
      hint = context.conditionLeaf
        ? `Keep exactly one operator: ${VALID_OPERATORS_HINT}`
        : `Remove extra properties; the maximum is ${limit ?? 1}.`;
      break;
    }
    case 'minLength': {
      message = `String must be at least ${limit ?? 1} character(s) long.`;
      hint = `Use at least ${limit ?? 1} character(s).`;
      break;
    }
    case 'minimum': {
      message = `Number must be >= ${String(params.limit)}.`;
      hint = `Use a value >= ${String(params.limit)}.`;
      break;
    }
    case 'exclusiveMinimum': {
      message = `Number must be > ${String(params.limit)}.`;
      hint = `Use a value greater than ${String(params.limit)}.`;
      break;
    }
    case 'propertyNames': {
      const propertyName = typeof params.propertyName === 'string' ? params.propertyName : '';
      message = `Property name "${propertyName}" is not valid.`;
      hint = 'Use a locale key such as "en" or "de".';
      break;
    }
    case 'uniqueItems': {
      message = 'Array items must be unique.';
      hint = 'Remove the duplicate value.';
      break;
    }
    case 'false schema': {
      message = `Property "${property}" is not allowed here.`;
      hint = `Remove "${property}"`;
      break;
    }
    case 'anyOf': {
      message = 'Value must match one of the allowed types.';
      hint = 'Use a string, number or boolean as appropriate.';
      break;
    }
    case 'oneOf': {
      message = 'Value must match exactly one allowed shape.';
      hint = 'Match one allowed shape';
      break;
    }
    case 'if': {
      message = 'Conditional schema failed.';
      hint = 'Fix the field reported by the selected sub-schema';
      break;
    }
    default:
      break;
  }

  const issue: Issue = {
    code,
    severity: 'error',
    path: fullPath,
    message,
  };
  if (hint !== undefined) issue.hint = hint;
  return issue;
}

function narrowErrors(errors: ErrorObject[]): ErrorObject[] {
  const anyOfPaths = new Set(errors.filter((error) => error.keyword === 'anyOf').map((error) => error.instancePath));
  const propertyNamesPaths = new Set(
    errors.filter((error) => error.keyword === 'propertyNames').map((error) => error.instancePath),
  );
  return errors.filter((error) => {
    if (
      anyOfPaths.has(error.instancePath) &&
      error.keyword !== 'anyOf' &&
      ['type', 'enum', 'const'].includes(error.keyword)
    ) {
      return false;
    }
    if (propertyNamesPaths.has(error.instancePath) && error.keyword !== 'propertyNames') return false;
    return true;
  });
}

function addAjvIssues(
  validate: ValidateFunction,
  value: unknown,
  basePath: string,
  issues: Issue[],
  context: ErrorContext = {},
): void {
  if (validate(value)) return;
  for (const error of narrowErrors(validate.errors ?? [])) {
    const fullPath = `${basePath}${error.instancePath}`;
    issues.push(mapAjvError(error, fullPath, context));
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function validateLocalized(value: unknown, path: string, issues: Issue[]): void {
  const set = validators();
  if (isPlainObject(value)) {
    if (!set.localizedObject(value)) {
      for (const error of narrowErrors(set.localizedObject.errors ?? [])) {
        issues.push(mapAjvError(error, `${path}${error.instancePath}`, {}));
      }
    }
    return;
  }
  if (!set.localizedString(value)) {
    for (const error of narrowErrors(set.localizedString.errors ?? [])) {
      issues.push(mapAjvError(error, `${path}${error.instancePath}`, {}));
    }
  }
}

function validateCondition(value: unknown, path: string, depth: number, issues: Issue[]): void {
  if (depth > MAX_CONDITION_DEPTH) return;
  let branchRef = 'conditionLeaf';
  if (isPlainObject(value)) {
    if (Object.hasOwn(value, 'all')) branchRef = 'conditionAll';
    else if (Object.hasOwn(value, 'any')) branchRef = 'conditionAny';
    else if (Object.hasOwn(value, 'not')) branchRef = 'conditionNot';
  }
  const validate = conditionValidator(branchRef);
  addAjvIssues(validate, value, path, issues, { conditionLeaf: branchRef === 'conditionLeaf' });

  if (!isPlainObject(value)) return;
  if (branchRef === 'conditionAll' && Array.isArray(value.all)) {
    value.all.forEach((child, index) => validateCondition(child, `${path}/all/${index}`, depth + 1, issues));
  } else if (branchRef === 'conditionAny' && Array.isArray(value.any)) {
    value.any.forEach((child, index) => validateCondition(child, `${path}/any/${index}`, depth + 1, issues));
  } else if (branchRef === 'conditionNot' && Object.hasOwn(value, 'not')) {
    validateCondition(value.not, `${path}/not`, depth + 1, issues);
  }
}

function validateNextRule(value: unknown, path: string, issues: Issue[]): void {
  let branchRef = 'nextGoto';
  if (isPlainObject(value)) {
    if (Object.hasOwn(value, 'goto')) branchRef = 'nextGoto';
    else if (Object.hasOwn(value, 'end')) branchRef = 'nextEnd';
  }
  const validate = nextValidator(branchRef);
  addAjvIssues(validate, value, path, issues, { nextRule: true });
  if (isPlainObject(value) && Object.hasOwn(value, 'if')) {
    validateCondition(value.if, `${path}/if`, 1, issues);
  }
}

function validateQuestion(value: unknown, path: string, issues: Issue[]): void {
  if (!isPlainObject(value)) return;
  if (typeof value.type !== 'string') return;
  const validate = questionValidator(value.type);
  if (!validate) return;
  addAjvIssues(validate, value, path, issues);

  if (Object.hasOwn(value, 'title')) validateLocalized(value.title, `${path}/title`, issues);
  if (Object.hasOwn(value, 'description')) validateLocalized(value.description, `${path}/description`, issues);
  if (['single', 'multi', 'dropdown', 'ranking'].includes(value.type) && Array.isArray(value.options)) {
    value.options.forEach((option, index) => {
      if (isPlainObject(option) && Object.hasOwn(option, 'label')) {
        validateLocalized(option.label, `${path}/options/${index}/label`, issues);
      }
    });
  }
  if (value.type === 'grid' && Array.isArray(value.rows)) {
    value.rows.forEach((row, index) => {
      if (isPlainObject(row) && Object.hasOwn(row, 'label')) {
        validateLocalized(row.label, `${path}/rows/${index}/label`, issues);
      }
    });
  }
  if (value.type === 'grid' && Array.isArray(value.columns)) {
    value.columns.forEach((column, index) => {
      if (isPlainObject(column) && Object.hasOwn(column, 'label')) {
        validateLocalized(column.label, `${path}/columns/${index}/label`, issues);
      }
    });
  }
  if (value.type === 'agree' && isPlainObject(value.naOption) && Object.hasOwn(value.naOption, 'label')) {
    validateLocalized(value.naOption.label, `${path}/naOption/label`, issues);
  }
  if (Object.hasOwn(value, 'visibleIf')) {
    validateCondition(value.visibleIf, `${path}/visibleIf`, 1, issues);
  }
}

export function validateStructure(value: unknown): Issue[] {
  const issues: Issue[] = [];
  const set = validators();
  addAjvIssues(set.root, value, '', issues);
  if (!isPlainObject(value)) return issues;

  if (Object.hasOwn(value, 'title')) validateLocalized(value.title, '/title', issues);
  if (Object.hasOwn(value, 'description')) validateLocalized(value.description, '/description', issues);

  if (isPlainObject(value.endings)) {
    for (const key of ['complete', 'screen-out']) {
      const screen = value.endings[key];
      if (!isPlainObject(screen)) continue;
      if (Object.hasOwn(screen, 'title')) validateLocalized(screen.title, `/endings/${key}/title`, issues);
      if (Object.hasOwn(screen, 'description')) {
        validateLocalized(screen.description, `/endings/${key}/description`, issues);
      }
    }
  }

  if (Array.isArray(value.sections)) {
    value.sections.forEach((section, sectionIndex) => {
      const sectionPath = `/sections/${sectionIndex}`;
      if (!isPlainObject(section)) return;
      if (Object.hasOwn(section, 'title')) validateLocalized(section.title, `${sectionPath}/title`, issues);
      if (Object.hasOwn(section, 'description')) {
        validateLocalized(section.description, `${sectionPath}/description`, issues);
      }
      if (Object.hasOwn(section, 'visibleIf')) {
        validateCondition(section.visibleIf, `${sectionPath}/visibleIf`, 1, issues);
      }
      if (Array.isArray(section.questions)) {
        section.questions.forEach((question, questionIndex) => {
          validateQuestion(question, `${sectionPath}/questions/${questionIndex}`, issues);
        });
      }
      if (Array.isArray(section.next)) {
        section.next.forEach((rule, ruleIndex) => {
          validateNextRule(rule, `${sectionPath}/next/${ruleIndex}`, issues);
        });
      }
    });
  }

  return issues;
}

import type { ErrorObject, ValidateFunction } from 'ajv';
import { SCHEMA_KEYWORD_CODES } from '../codes.js';
import type { Issue } from '../types.js';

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

export function addAjvIssues(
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

import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { questionLocalizedLayout, validators, type LocalizedFieldLayout } from '../src/validate/schema';
import { validateStructure } from '../src/validate/structure';

const rootDir = join(import.meta.dir, '../../..');

function collectLayoutPaths(layout: LocalizedFieldLayout | null, prefix: string, out: Set<string>): void {
  if (!layout) return;
  if (layout.kind === 'localized') {
    out.add(prefix);
    return;
  }
  if (layout.kind === 'array') {
    collectLayoutPaths(layout.item, `${prefix}[]`, out);
    return;
  }
  for (const [key, child] of layout.properties) {
    collectLayoutPaths(child, prefix ? `${prefix}.${key}` : key, out);
  }
}

function collectRawLocalizedRefPointers(node: unknown, pointer: string, out: Set<string>): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => collectRawLocalizedRefPointers(item, `${pointer}/${index}`, out));
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  if (record.$ref === '#/definitions/localizedText') out.add(pointer);
  for (const [key, value] of Object.entries(record)) {
    collectRawLocalizedRefPointers(value, `${pointer}/${key}`, out);
  }
}

function collectSchemaLocalizedPaths(
  node: unknown,
  definitions: Record<string, unknown>,
  prefix: string,
  schemaPointer: string,
  out: Set<string>,
  visitedRefs: Set<string>,
  visiting = new Set<string>(),
): void {
  if (!node || typeof node !== 'object') return;
  const schema = node as Record<string, unknown>;
  if (typeof schema.$ref === 'string') {
    if (schema.$ref === '#/definitions/localizedText') {
      out.add(prefix);
      visitedRefs.add(schemaPointer);
      return;
    }
    if (
      schema.$ref === '#/definitions/question' ||
      schema.$ref === '#/definitions/section' ||
      !schema.$ref.startsWith('#/definitions/')
    ) {
      return;
    }
    const name = schema.$ref.slice('#/definitions/'.length);
    if (visiting.has(name)) return;
    visiting.add(name);
    collectSchemaLocalizedPaths(
      definitions[name],
      definitions,
      prefix,
      `/definitions/${name}`,
      out,
      visitedRefs,
      visiting,
    );
    visiting.delete(name);
    return;
  }
  if (schema.items !== undefined) {
    collectSchemaLocalizedPaths(
      schema.items,
      definitions,
      `${prefix}[]`,
      `${schemaPointer}/items`,
      out,
      visitedRefs,
      visiting,
    );
  }
  if (schema.properties && typeof schema.properties === 'object') {
    for (const [key, value] of Object.entries(schema.properties as Record<string, unknown>)) {
      collectSchemaLocalizedPaths(
        value,
        definitions,
        prefix ? `${prefix}.${key}` : key,
        `${schemaPointer}/properties/${key}`,
        out,
        visitedRefs,
        visiting,
      );
    }
  }
  if (schema.patternProperties && typeof schema.patternProperties === 'object') {
    for (const [pattern, value] of Object.entries(schema.patternProperties as Record<string, unknown>)) {
      collectSchemaLocalizedPaths(
        value,
        definitions,
        prefix ? `${prefix}[${pattern}]` : `[${pattern}]`,
        `${schemaPointer}/patternProperties/${pattern}`,
        out,
        visitedRefs,
        visiting,
      );
    }
  }
  if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
    collectSchemaLocalizedPaths(
      schema.additionalProperties,
      definitions,
      prefix ? `${prefix}.*` : '*',
      `${schemaPointer}/additionalProperties`,
      out,
      visitedRefs,
      visiting,
    );
  }
  for (const key of ['allOf', 'anyOf', 'oneOf'] as const) {
    if (Array.isArray(schema[key])) {
      (schema[key] as unknown[]).forEach((branch, index) => {
        collectSchemaLocalizedPaths(
          branch,
          definitions,
          prefix,
          `${schemaPointer}/${key}/${index}`,
          out,
          visitedRefs,
          visiting,
        );
      });
    }
  }
  for (const key of ['if', 'then', 'else'] as const) {
    if (schema[key] && typeof schema[key] === 'object') {
      collectSchemaLocalizedPaths(
        schema[key],
        definitions,
        prefix,
        `${schemaPointer}/${key}`,
        out,
        visitedRefs,
        visiting,
      );
    }
  }
}

function rawQuestionBranches(schema: { definitions: Record<string, unknown> }): Map<string, string> {
  const question = schema.definitions.question as Record<string, unknown>;
  const branches = new Map<string, string>();
  const allOf = Array.isArray(question.allOf) ? (question.allOf as Record<string, unknown>[]) : [];
  for (const entry of allOf) {
    const typeName = (
      (entry.if as Record<string, unknown> | undefined)?.properties as Record<string, unknown> | undefined
    )?.type as Record<string, unknown> | undefined;
    const ref = (entry.then as Record<string, unknown> | undefined)?.$ref;
    if (typeof typeName?.const === 'string' && typeof ref === 'string' && ref.startsWith('#/definitions/')) {
      branches.set(typeName.const, ref.slice('#/definitions/'.length));
    }
  }
  return branches;
}

describe('validateStructure localized field derivation', () => {
  test('reports one issue per malformed locale map across every localized field kind', () => {
    const badLocale = { EN: 'Bad locale key' };
    const definition = {
      schemaVersion: 1,
      id: 'locale_fields',
      title: badLocale,
      description: badLocale,
      endings: {
        complete: { title: badLocale, description: badLocale },
        'screen-out': { title: badLocale, description: badLocale },
      },
      sections: [
        {
          id: 's1',
          title: badLocale,
          description: badLocale,
          questions: [
            {
              id: 'q_single',
              type: 'single',
              title: badLocale,
              description: badLocale,
              options: [{ value: 'a', label: badLocale }],
            },
            {
              id: 'q_grid',
              type: 'grid',
              title: 'Grid',
              mode: 'single',
              rows: [{ value: 'r1', label: badLocale }],
              columns: [{ value: 'c1', label: badLocale }],
            },
            {
              id: 'q_agree',
              type: 'agree',
              title: 'Agree',
              naOption: { label: badLocale },
            },
          ],
        },
      ],
    };

    const issues = validateStructure(definition);
    const paths = issues.map((issue) => issue.path).toSorted();
    expect(paths).toEqual([
      '/description',
      '/endings/complete/description',
      '/endings/complete/title',
      '/endings/screen-out/description',
      '/endings/screen-out/title',
      '/sections/0/description',
      '/sections/0/questions/0/description',
      '/sections/0/questions/0/options/0/label',
      '/sections/0/questions/0/title',
      '/sections/0/questions/1/columns/0/label',
      '/sections/0/questions/1/rows/0/label',
      '/sections/0/questions/2/naOption/label',
      '/sections/0/title',
      '/title',
    ]);
  });

  test('returns structural issues without throwing on malformed non-array and non-object containers', () => {
    const cases: { name: string; definition: unknown; expectedPath: string }[] = [
      {
        name: 'non-array options',
        expectedPath: '/sections/0/questions/0/options',
        definition: {
          schemaVersion: 1,
          id: 'bad_options',
          title: 'Bad options',
          sections: [{ id: 's1', questions: [{ id: 'q1', type: 'single', title: 'Q1', options: 'bad' }] }],
        },
      },
      {
        name: 'null endings',
        expectedPath: '/endings',
        definition: {
          schemaVersion: 1,
          id: 'null_endings',
          title: 'Null endings',
          endings: null,
          sections: [{ id: 's1', questions: [{ id: 'q1', type: 'text', title: 'Q1' }] }],
        },
      },
      {
        name: 'null option item',
        expectedPath: '/sections/0/questions/0/options/0',
        definition: {
          schemaVersion: 1,
          id: 'null_option',
          title: 'Null option',
          sections: [{ id: 's1', questions: [{ id: 'q1', type: 'single', title: 'Q1', options: [null] }] }],
        },
      },
      {
        name: 'null naOption',
        expectedPath: '/sections/0/questions/0/naOption',
        definition: {
          schemaVersion: 1,
          id: 'null_na',
          title: 'Null naOption',
          sections: [{ id: 's1', questions: [{ id: 'q1', type: 'agree', title: 'Q1', naOption: null }] }],
        },
      },
    ];

    for (const testCase of cases) {
      const issues = validateStructure(testCase.definition);
      expect(issues.length, testCase.name).toBeGreaterThan(0);
      expect(
        issues.some((issue) => issue.path === testCase.expectedPath),
        testCase.name,
      ).toBe(true);
    }
  });

  test('covers every localizedText reference in schema/v1.json', () => {
    const schema = JSON.parse(readFileSync(join(rootDir, 'schema/v1.json'), 'utf8')) as {
      definitions: Record<string, unknown>;
    };
    const set = validators();
    const visitedRefs = new Set<string>();

    const expectedRoot = new Set<string>();
    collectSchemaLocalizedPaths(schema, schema.definitions, '', '', expectedRoot, visitedRefs);
    const derivedRoot = new Set<string>();
    collectLayoutPaths(set.rootLocalized, '', derivedRoot);
    expect([...derivedRoot].toSorted()).toEqual([...expectedRoot].toSorted());

    const expectedSection = new Set<string>();
    collectSchemaLocalizedPaths(
      schema.definitions.section,
      schema.definitions,
      '',
      '/definitions/section',
      expectedSection,
      visitedRefs,
    );
    const derivedSection = new Set<string>();
    collectLayoutPaths(set.sectionLocalized, '', derivedSection);
    expect([...derivedSection].toSorted()).toEqual([...expectedSection].toSorted());

    const branches = rawQuestionBranches(schema);
    const questionTypeEnum = (
      (schema.definitions.question as Record<string, unknown>).properties as Record<string, Record<string, unknown>>
    ).type?.enum as string[];
    expect([...branches.keys()].toSorted()).toEqual([...questionTypeEnum].toSorted());

    for (const [typeName, refName] of branches) {
      const expectedQuestion = new Set<string>();
      collectSchemaLocalizedPaths(
        schema.definitions[refName],
        schema.definitions,
        '',
        `/definitions/${refName}`,
        expectedQuestion,
        visitedRefs,
      );
      const derivedQuestion = new Set<string>();
      collectLayoutPaths(questionLocalizedLayout(typeName), '', derivedQuestion);
      expect([...derivedQuestion].toSorted()).toEqual([...expectedQuestion].toSorted());
    }

    const allRawRefs = new Set<string>();
    collectRawLocalizedRefPointers(schema, '', allRawRefs);
    expect([...visitedRefs].toSorted()).toEqual([...allRawRefs].toSorted());
  });
});

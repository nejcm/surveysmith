import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compile } from 'json-schema-to-typescript';

const root = join(import.meta.dir, '..');
const schemaPath = join(root, 'schema/v1.json');
const outputPath = join(root, 'packages/core/src/types.generated.ts');
const check = process.argv.includes('--check');

type GenericSchema = Record<string, unknown>;

// json-schema-to-typescript ignores if/then and renders constraint-only oneOf branches as intersections.
function forTypeGeneration(schema: GenericSchema & { definitions: Record<string, any> }): GenericSchema {
  const copy = structuredClone(schema);
  const question = copy.definitions.question;
  copy.definitions.question = {
    oneOf: question.allOf.map((branch: { then: unknown }) => branch.then),
  };
  stripTypeOnlyConstraints(copy);
  return copy;
}

function stripTypeOnlyConstraints(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) stripTypeOnlyConstraints(item);
    return;
  }
  if (!node || typeof node !== 'object') return;
  const record = node as Record<string, unknown>;
  delete record.minItems;
  delete record.maxItems;
  for (const keyword of ['oneOf', 'anyOf']) {
    const branches = record[keyword];
    if (
      Array.isArray(branches) &&
      branches.length > 0 &&
      branches.every(
        (branch) => branch && typeof branch === 'object' && Object.keys(branch).length === 1 && 'required' in branch,
      )
    ) {
      delete record[keyword];
    }
  }
  for (const value of Object.values(record)) stripTypeOnlyConstraints(value);
}

async function formatWithOxfmt(code: string): Promise<string> {
  const result = Bun.spawnSync({
    cmd: ['bunx', 'oxfmt', '--stdin-filepath=packages/core/src/types.generated.ts'],
    cwd: root,
    stdin: Buffer.from(code),
  });
  if (result.exitCode !== 0) {
    throw new Error(`oxfmt failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString();
}

const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as GenericSchema & {
  definitions: Record<string, any>;
};
const raw = await compile(forTypeGeneration(schema), 'SurveyDefinition', {
  bannerComment: '',
  additionalProperties: false,
  unreachableDefinitions: false,
  ignoreMinAndMaxItems: true,
  style: {
    semi: true,
    singleQuote: true,
    tabWidth: 2,
    printWidth: 120,
    trailingComma: 'all',
    arrowParens: 'always',
    bracketSpacing: true,
    useTabs: false,
  },
});
const generated = await formatWithOxfmt(raw);

if (check) {
  const tempDir = await mkdtemp(join(tmpdir(), 'surveysmith-types-'));
  const tempPath = join(tempDir, 'types.generated.ts');
  try {
    await writeFile(tempPath, generated);
    const current = await readFile(outputPath, 'utf8').catch(() => '');
    if (current !== generated) {
      console.error('packages/core/src/types.generated.ts is out of date; run `bun run gen:types`.');
      process.exitCode = 1;
    } else {
      console.log('ok: packages/core/src/types.generated.ts is up to date');
    }
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
} else {
  await writeFile(outputPath, generated);
  console.log('generated packages/core/src/types.generated.ts');
}

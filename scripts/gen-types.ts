import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { compile } from 'json-schema-to-typescript';

const root = join(import.meta.dir, '..');
const schemaPath = join(root, 'schema/v1.json');
const outputPath = join(root, 'packages/core/src/types.generated.ts');
const check = process.argv.includes('--check');

type JsonObject = Record<string, unknown>;
type Schema = Parameters<typeof compile>[0];

// json-schema-to-typescript ignores if/then, so rebuild the question union from the schema's own discriminator branches.
function forTypeGeneration(schema: Schema): Schema {
  const copy: JsonObject = structuredClone(schema);
  if (!isJsonObject(copy.definitions)) {
    throw new Error('schema/v1.json: definitions must be an object');
  }
  const definitions = copy.definitions;
  const question = definitions.question;
  if (!isJsonObject(question)) {
    throw new Error('schema/v1.json: definitions.question must be an object');
  }
  definitions.question = questionUnion(question);
  stripArrayBounds(copy);
  return copy as unknown as Schema;
}

function questionUnion(question: JsonObject): { oneOf: { $ref: string }[] } {
  if (!Array.isArray(question.allOf)) {
    throw new Error('schema/v1.json: definitions.question.allOf must be an array');
  }
  return {
    oneOf: question.allOf.map((branch) => {
      if (
        !isJsonObject(branch) ||
        !isJsonObject(branch.if) ||
        !isJsonObject(branch.if.properties) ||
        !isJsonObject(branch.if.properties.type) ||
        typeof branch.if.properties.type.const !== 'string' ||
        !isJsonObject(branch.then) ||
        typeof branch.then.$ref !== 'string'
      ) {
        throw new Error('schema/v1.json: question.allOf entries must be if/then discriminator branches with a $ref');
      }
      return { $ref: branch.then.$ref };
    }),
  };
}

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripArrayBounds(node: unknown): void {
  if (Array.isArray(node)) {
    for (const item of node) stripArrayBounds(item);
    return;
  }
  if (!isJsonObject(node)) return;
  delete node.minItems;
  delete node.maxItems;
  for (const value of Object.values(node)) stripArrayBounds(value);
}

async function formatWithOxfmt(code: string): Promise<string> {
  const result = Bun.spawnSync({
    cmd: [join(root, 'node_modules/.bin/oxfmt'), '--stdin-filepath=packages/core/src/types.generated.ts'],
    cwd: root,
    stdin: Buffer.from(code),
  });
  if (result.exitCode !== 0) {
    throw new Error(`oxfmt failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString();
}

const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as Schema;
const raw = await compile(forTypeGeneration(schema), 'SurveyDefinition', {
  bannerComment: '',
  additionalProperties: false,
  unreachableDefinitions: false,
  ignoreMinAndMaxItems: true,
});
const generated = await formatWithOxfmt(raw);

if (check) {
  const current = await readFile(outputPath, 'utf8').catch(() => '');
  if (current !== generated) {
    console.error('packages/core/src/types.generated.ts is out of date; run `bun run gen:types`.');
    process.exitCode = 1;
  } else {
    console.log('ok: packages/core/src/types.generated.ts is up to date');
  }
} else {
  await writeFile(outputPath, generated);
  console.log('generated packages/core/src/types.generated.ts');
}

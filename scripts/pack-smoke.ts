import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packAll, runCommand, type PackedTarball } from './pack';
import { lockstepVersion } from './release-check';

const root = join(import.meta.dir, '..');
const surveyPath = join(root, 'examples', 'sample-survey', 'survey.yaml');

function smokeSource(runtime: 'bun' | 'node', version: string): string {
  return `import * as core from '@nejcm/surveysmith-core';
import * as validate from '@nejcm/surveysmith-core/validate';
import * as agent from '@nejcm/surveysmith-core/agent';
import {
  SV_ATTR,
  SV_CLASS,
  beginTransition,
  errorGroups,
  focusIntent,
  mergeGridRowAnswer,
  moveRankingItem,
  openDraft,
  orderedOptions,
  rankingOrder,
  readHiddenFields,
  resolveLocalizedText,
  sanitizeHidden,
  surveyPrefix,
} from '@nejcm/surveysmith-core/adapter';
import * as dom from '@nejcm/surveysmith-dom';
import * as server from '@nejcm/surveysmith-server';
import * as react from '@nejcm/surveysmith-react';

const exportsToCheck = [
  ['core.createSurvey', core.createSurvey],
  ['core.validateSubmission', core.validateSubmission],
  ['core.hashDefinition', core.hashDefinition],
  ['core/validate.validateDefinition', validate.validateDefinition],
  ['core/agent.buildPrefillUrl', agent.buildPrefillUrl],
  ['core/agent.parsePrefill', agent.parsePrefill],
  ['core/adapter.surveyPrefix', surveyPrefix],
  ['core/adapter.beginTransition', beginTransition],
  ['core/adapter.moveRankingItem', moveRankingItem],
  ['core/adapter.mergeGridRowAnswer', mergeGridRowAnswer],
  ['core/adapter.errorGroups', errorGroups],
  ['core/adapter.resolveLocalizedText', resolveLocalizedText],
  ['core/adapter.orderedOptions', orderedOptions],
  ['core/adapter.rankingOrder', rankingOrder],
  ['core/adapter.focusIntent', focusIntent],
  ['core/adapter.readHiddenFields', readHiddenFields],
  ['core/adapter.sanitizeHidden', sanitizeHidden],
  ['core/adapter.openDraft', openDraft],
  ['dom.mount', dom.mount],
  ['dom.sanitizeHidden', dom.sanitizeHidden],
  ['server.createSubmitHandler', server.createSubmitHandler],
  ['react.useSurvey', react.useSurvey],
  ['react.sanitizeHidden', react.sanitizeHidden],
];

for (const [name, value] of exportsToCheck) {
  if (typeof value !== 'function') throw new Error(\`\${name} is not a function\`);
}
if (SV_ATTR.id !== 'data-sv-id' || SV_CLASS.root !== 'sv-root') {
  throw new Error('core/adapter contract constants mismatch');
}
if (dom.SV_ATTR !== SV_ATTR || react.SV_ATTR !== SV_ATTR || dom.SV_CLASS !== SV_CLASS || react.SV_CLASS !== SV_CLASS) {
  throw new Error('adapter contract re-exports do not match core/adapter');
}
if (dom.focusIntent !== focusIntent || react.focusIntent !== focusIntent) {
  throw new Error('adapter focusIntent re-exports do not match core/adapter');
}
if (dom.readHiddenFields !== readHiddenFields || react.readHiddenFields !== readHiddenFields) {
  throw new Error('adapter readHiddenFields re-exports do not match core/adapter');
}
if (dom.sanitizeHidden !== sanitizeHidden || react.sanitizeHidden !== sanitizeHidden) {
  throw new Error('adapter sanitizeHidden re-exports do not match core/adapter');
}

const largeRanking = {
  id: 'big_rank',
  type: 'ranking',
  title: 'Big Rank',
  options: Array.from({ length: 150000 }, (_, index) => ({ value: \`v\${index}\`, label: \`Option \${index}\` })),
};
const partialOrder = orderedOptions(largeRanking, ['v149999', 'v0']);
if (partialOrder.length !== 150000 || partialOrder[0]?.value !== 'v149999' || partialOrder[149999]?.value !== 'v149998') {
  throw new Error('orderedOptions failed large-list ordering');
}
const defaultOrder = rankingOrder(largeRanking, {});
if (defaultOrder.length !== 150000 || defaultOrder[0]?.value !== 'v0' || defaultOrder[149999]?.value !== 'v149999') {
  throw new Error('rankingOrder failed large-list ordering');
}

console.log(
  JSON.stringify({
    runtime: '${runtime}',
    expectedVersion: '${version}',
    entries: exportsToCheck.length,
    checked: exportsToCheck.map(([name]) => name),
  }),
);
`;
}

function scratchManifest(name: string, tarballs: PackedTarball[]): string {
  const dependencies: Record<string, string> = {
    react: '^19.0.0',
  };
  for (const tarball of tarballs) {
    dependencies[tarball.name] = `file:${tarball.tarballPath}`;
  }
  const core = tarballs.find((tarball) => tarball.package === 'core');
  return `${JSON.stringify(
    {
      name,
      private: true,
      type: 'module',
      dependencies,
      // Bun resolves cli's @nejcm/surveysmith-core range from the registry without this local override.
      overrides: core ? { '@nejcm/surveysmith-core': `file:${core.tarballPath}` } : {},
    },
    null,
    2,
  )}\n`;
}

async function checkInstalledCli(
  runtime: 'bun' | 'node',
  projectDir: string,
  binPath: string,
  version: string,
): Promise<void> {
  const versionCommand = runtime === 'bun' ? ['bun', binPath, '--version'] : [binPath, '--version'];
  const versionResult = await runCommand(versionCommand, { cwd: projectDir });
  if (versionResult.stdout.trim() !== `surveysmith ${version}`) {
    throw new Error(`${runtime} cli --version returned ${JSON.stringify(versionResult.stdout)}`);
  }
  const validateCommand =
    runtime === 'bun'
      ? ['bun', binPath, 'validate', surveyPath, '--json']
      : [binPath, 'validate', surveyPath, '--json'];
  const validateResult = await runCommand(validateCommand, { cwd: projectDir });
  const payload = JSON.parse(validateResult.stdout) as { ok?: boolean; issues?: unknown[] };
  if (payload.ok !== true || !Array.isArray(payload.issues) || payload.issues.length !== 0) {
    throw new Error(`${runtime} surveysmith validate failed: ${validateResult.stdout}`);
  }
}

async function smokeBun(temp: string, tarballs: PackedTarball[], version: string, offline: boolean): Promise<void> {
  const projectDir = join(temp, 'bun');
  await mkdir(projectDir, { recursive: true });
  await writeFile(join(projectDir, 'package.json'), scratchManifest('surveysmith-pack-smoke-bun', tarballs));
  const installArgs = ['bun', 'install', offline ? '--offline' : '--prefer-offline'];
  await runCommand(installArgs, { cwd: projectDir });

  await writeFile(join(projectDir, 'smoke.ts'), smokeSource('bun', version));
  const smokeResult = await runCommand(['bun', 'smoke.ts'], { cwd: projectDir });
  const smokeData = JSON.parse(smokeResult.stdout.trim()) as { entries: number; checked: string[] };
  console.log(`ok: bun imports ${smokeData.entries} entries (${smokeData.checked.join(', ')})`);

  const binPath = join(projectDir, 'node_modules', '.bin', 'surveysmith');
  await checkInstalledCli('bun', projectDir, binPath, version);
  console.log('ok: bun installed surveysmith bin validated examples/sample-survey/survey.yaml');
}

async function smokeNode(temp: string, tarballs: PackedTarball[], version: string, offline: boolean): Promise<void> {
  const projectDir = join(temp, 'node');
  await mkdir(projectDir, { recursive: true });
  await writeFile(join(projectDir, 'package.json'), scratchManifest('surveysmith-pack-smoke-node', tarballs));
  const installArgs = [
    'npm',
    'install',
    '--no-audit',
    '--no-fund',
    '--loglevel=error',
    offline ? '--offline' : '--prefer-offline',
  ];
  await runCommand(installArgs, { cwd: projectDir });

  await writeFile(join(projectDir, 'smoke.mjs'), smokeSource('node', version));
  const smokeResult = await runCommand(['node', 'smoke.mjs'], { cwd: projectDir });
  const smokeData = JSON.parse(smokeResult.stdout.trim()) as { entries: number; checked: string[] };
  console.log(`ok: node imports ${smokeData.entries} entries (${smokeData.checked.join(', ')})`);

  const binPath = join(projectDir, 'node_modules', '.bin', 'surveysmith');
  await checkInstalledCli('node', projectDir, binPath, version);
  console.log('ok: node installed surveysmith bin validated examples/sample-survey/survey.yaml');
}

async function main(): Promise<void> {
  const offline = process.argv.includes('--offline');
  const temp = await mkdtemp(join(tmpdir(), 'surveysmith-pack-smoke-'));
  try {
    const version = await lockstepVersion(root);
    const tarballs = await packAll(root, join(temp, 'tarballs'));
    console.log(`ok: packed ${tarballs.length} tarballs at ${version}`);
    await smokeBun(temp, tarballs, version, offline);
    await smokeNode(temp, tarballs, version, offline);
    console.log(`ok: packed tarballs install and import under Bun and Node${offline ? ' (offline)' : ''}`);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

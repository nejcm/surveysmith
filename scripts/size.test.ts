import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSize, consumerBundleEntries, defaultEntries, measureConsumerBundles } from './size';

async function writeEntry(root: string, pkg: string, source: string): Promise<void> {
  const dir = join(root, 'packages', pkg, 'src');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, pkg === 'cli' ? 'cli.ts' : 'index.ts'), source);
}

test('fails above budget and passes after oversized fixture is removed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-size-'));
  try {
    await writeEntry(root, 'core', 'export {};\n');
    await writeFile(join(root, 'packages/core/src/agent.ts'), 'export {};\n');
    await writeFile(join(root, 'packages/core/src/adapter.ts'), 'export {};\n');
    await writeEntry(root, 'dom', 'export {};\n');
    await writeEntry(root, 'react', 'export {};\n');
    await writeEntry(root, 'server', 'export {};\n');
    await writeEntry(root, 'cli', 'export {};\n');
    expect((await checkSize(defaultEntries(root))).ok).toBe(true);

    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(30_000))).toString('base64');
    await writeEntry(root, 'core', `export const noise = ${JSON.stringify(noise)};\n`);
    expect((await checkSize(defaultEntries(root))).ok).toBe(false);

    await writeEntry(root, 'core', 'export {};\n');
    expect((await checkSize(defaultEntries(root))).ok).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('dom budget excludes core', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-size-'));
  try {
    await writeEntry(root, 'core', 'export const noise = 1;\n');
    await writeEntry(
      root,
      'dom',
      "import { noise } from '@surveysmith/core';\nimport { other } from '@surveysmith/core/validate';\nexport { noise, other };\n",
    );
    const dom = defaultEntries(root).find((entry) => entry.name === 'dom');
    expect(dom).toBeDefined();
    expect((await checkSize(dom ? [dom] : [])).ok).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('react budget excludes core and react and fails above its 20 KB budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-size-'));
  try {
    await writeEntry(root, 'core', 'export const noise = 1;\n');
    await writeEntry(
      root,
      'react',
      "import { noise } from '@surveysmith/core';\nimport { createElement } from 'react';\nexport { noise, createElement };\n",
    );
    const react = defaultEntries(root).find((entry) => entry.name === 'react');
    expect(react).toBeDefined();
    expect((await checkSize(react ? [react] : [])).ok).toBe(true);

    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(40_000))).toString('base64');
    await writeEntry(root, 'react', `export const noise = ${JSON.stringify(noise)};\n`);
    expect((await checkSize(react ? [react] : [])).ok).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('server budget excludes core and fails above its 6 KB budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-size-'));
  try {
    await writeEntry(root, 'core', 'export const noise = 1;\n');
    await writeEntry(root, 'server', "import { noise } from '@surveysmith/core';\nexport { noise };\n");
    const server = defaultEntries(root).find((entry) => entry.name === 'server');
    expect(server).toBeDefined();
    expect((await checkSize(server ? [server] : [])).ok).toBe(true);

    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(30_000))).toString('base64');
    await writeEntry(root, 'server', `export const noise = ${JSON.stringify(noise)};\n`);
    expect((await checkSize(server ? [server] : [])).ok).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('cli budget excludes runtime dependencies and fails above its 32 KB budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-size-'));
  try {
    await writeEntry(root, 'core', 'export const noise = 1;\n');
    await writeEntry(
      root,
      'cli',
      "import { noise } from '@surveysmith/core';\nimport Ajv from 'ajv';\nimport { parseDocument } from 'yaml';\nexport { noise, Ajv, parseDocument };\n",
    );
    const cli = defaultEntries(root).find((entry) => entry.name === 'cli');
    expect(cli).toBeDefined();
    expect((await checkSize(cli ? [cli] : [])).ok).toBe(true);

    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(40_000))).toString('base64');
    await writeEntry(root, 'cli', `export const noise = ${JSON.stringify(noise)};\n`);
    expect((await checkSize(cli ? [cli] : [])).ok).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('core/adapter has a separate non-vacuous size budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-adapter-size-'));
  try {
    const sourceDir = join(root, 'packages/core/src');
    await mkdir(sourceDir, { recursive: true });
    await writeFile(join(sourceDir, 'adapter.ts'), 'export const ok = 1;\n');
    const entries = defaultEntries(root).filter((entry) => entry.name === 'core/adapter');
    expect(entries).toHaveLength(1);
    expect((await checkSize(entries)).ok).toBe(true);

    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(20_000))).toString('base64');
    await writeFile(join(sourceDir, 'adapter.ts'), `export const noise = ${JSON.stringify(noise)};\n`);
    const result = await checkSize(entries);
    expect(result.ok).toBe(false);
    expect(result.results[0]?.name).toBe('core/adapter');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('consumer bundles include core and core/adapter while keeping react external', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-consumer-size-'));
  try {
    const coreDir = join(root, 'packages/core/src');
    await mkdir(coreDir, { recursive: true });
    await writeFile(join(coreDir, 'index.ts'), 'export const coreVal = "core";\n');
    await writeFile(join(coreDir, 'adapter.ts'), 'export const idVal = "id";\n');
    await writeEntry(
      root,
      'dom',
      "import { coreVal } from '@surveysmith/core';\nimport { idVal } from '@surveysmith/core/adapter';\nexport const out = coreVal + idVal;\n",
    );
    await writeEntry(
      root,
      'react',
      "import { createElement } from 'react';\nimport { coreVal } from '@surveysmith/core';\nimport { idVal } from '@surveysmith/core/adapter';\nexport const out = () => createElement('div', null, coreVal + idVal);\n",
    );

    const small = await measureConsumerBundles(consumerBundleEntries(root));
    expect(small.map((item) => item.name)).toEqual(['dom+core', 'react+core']);

    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(10_000))).toString('base64');
    await writeFile(join(coreDir, 'index.ts'), `export const coreVal = ${JSON.stringify(noise)};\n`);
    const largerCore = await measureConsumerBundles(consumerBundleEntries(root));
    expect(largerCore[0]!.bytes).toBeGreaterThan(small[0]!.bytes + 5_000);
    expect(largerCore[1]!.bytes).toBeGreaterThan(small[1]!.bytes + 5_000);

    await writeFile(join(coreDir, 'index.ts'), 'export const coreVal = "core";\n');
    await writeFile(join(coreDir, 'adapter.ts'), `export const idVal = ${JSON.stringify(noise)};\n`);
    const larger = await measureConsumerBundles(consumerBundleEntries(root));
    expect(larger[0]!.bytes).toBeGreaterThan(small[0]!.bytes + 5_000);
    expect(larger[1]!.bytes).toBeGreaterThan(small[1]!.bytes + 5_000);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

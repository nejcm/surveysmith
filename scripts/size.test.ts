import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSize, defaultEntries } from './size';

async function writeEntry(root: string, pkg: string, source: string): Promise<void> {
  const dir = join(root, 'packages', pkg, 'src');
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'index.ts'), source);
}

test('fails above budget and passes after oversized fixture is removed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-size-'));
  try {
    await writeEntry(root, 'core', 'export {};\n');
    await writeEntry(root, 'dom', 'export {};\n');
    await writeEntry(root, 'server', 'export {};\n');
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

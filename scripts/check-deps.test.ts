import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findDependencyViolations } from './check-deps';

async function writeManifest(root: string, pkg: string, manifest: object): Promise<void> {
  const dir = join(root, 'packages', pkg);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, 'package.json'), JSON.stringify(manifest));
}

test('passes when dependencies are absent or empty', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-deps-'));
  try {
    await writeManifest(root, 'core', { name: '@nejcm/surveysmith-core' });
    await writeManifest(root, 'dom', { name: '@nejcm/surveysmith-dom', dependencies: {} });
    await writeManifest(root, 'react', { name: '@nejcm/surveysmith-react', dependencies: {} });
    await writeManifest(root, 'server', { name: '@nejcm/surveysmith-server', dependencies: {} });
    expect(await findDependencyViolations(root)).toEqual([]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('fails on non-empty dependencies in core, dom, react or server', async () => {
  for (const pkg of ['core', 'dom', 'react', 'server']) {
    const root = await mkdtemp(join(tmpdir(), 'surveysmith-deps-'));
    try {
      for (const other of ['core', 'dom', 'react', 'server']) {
        const manifest = other === pkg ? { dependencies: { 'left-pad': '1.3.0' } } : {};
        await writeManifest(root, other, manifest);
      }
      const violations = await findDependencyViolations(root);
      expect(violations).toHaveLength(1);
      expect(violations[0]).toContain(`${pkg}: left-pad`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test('allows only the approved cli runtime dependencies', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-deps-'));
  try {
    for (const pkg of ['core', 'dom', 'react', 'server']) await writeManifest(root, pkg, {});
    await writeManifest(root, 'cli', {
      dependencies: { '@nejcm/surveysmith-core': 'workspace:*', ajv: '^8.20.0', yaml: '^2.9.1' },
    });
    expect(await findDependencyViolations(root)).toEqual([]);

    await writeManifest(root, 'cli', {
      dependencies: { '@nejcm/surveysmith-core': 'workspace:*', 'left-pad': '1.3.0' },
    });
    const violations = await findDependencyViolations(root);
    expect(violations).toHaveLength(1);
    expect(violations[0]).toContain('cli: disallowed runtime dependencies left-pad');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

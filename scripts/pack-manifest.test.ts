import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePackageManifest, type PackageManifest } from './pack-manifest';
import { findReleaseViolations, lockstepVersion, publishablePackages, type PublishablePackage } from './release-check';

const root = join(import.meta.dir, '..');

async function readManifest(pkg: PublishablePackage): Promise<PackageManifest> {
  const path = join(root, 'packages', pkg, 'package.json');
  return JSON.parse(await readFile(path, 'utf8')) as PackageManifest;
}

async function writeReleaseFixture(
  rootDir: string,
  versions: Partial<Record<PublishablePackage, string>>,
): Promise<void> {
  for (const pkg of publishablePackages) {
    const dir = join(rootDir, 'packages', pkg);
    await mkdir(dir, { recursive: true });
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify({ name: `@nejcm/surveysmith-${pkg}`, version: versions[pkg] ?? '0.1.0' }),
    );
  }
}

test('every source package manifest passes publish policy and shares one lockstep version', async () => {
  const version = await lockstepVersion(root);
  expect(version).not.toBe('0.0.0');
  for (const pkg of publishablePackages) {
    expect(validatePackageManifest(pkg, await readManifest(pkg), { version })).toEqual([]);
  }
});

test('pack policy catches workspace protocol, exact peer pins, wrong fields and junk files', async () => {
  const version = await lockstepVersion(root);
  const core = await readManifest('core');
  const dom = await readManifest('dom');
  const cli = await readManifest('cli');

  expect(
    validatePackageManifest('dom', {
      ...dom,
      peerDependencies: { '@nejcm/surveysmith-core': '0.0.0' },
    }),
  ).toContain('dom: peerDependencies[@nejcm/surveysmith-core] must be a range, not exact 0.0.0');

  expect(
    validatePackageManifest('dom', {
      ...dom,
      devDependencies: { '@nejcm/surveysmith-core': 'workspace:*' },
      peerDependencies: { '@nejcm/surveysmith-core': 'workspace:^' },
    }).some((violation) => violation.includes('workspace')),
  ).toBe(true);

  expect(validatePackageManifest('core', { ...core, license: 'Apache-2.0', types: './dist/index.js' })).toEqual(
    expect.arrayContaining([
      'core: license must be LicenseRef-MITNC-1.0',
      'core: top-level types must be ./dist/index.d.ts',
    ]),
  );

  expect(
    validatePackageManifest('cli', {
      ...cli,
      dependencies: { ...(cli.dependencies as Record<string, string>), 'left-pad': '1.0.0' },
    }),
  ).toContain('cli: dependencies must be exactly @nejcm/surveysmith-core, ajv and yaml');

  expect(
    validatePackageManifest('cli', {
      ...cli,
      dependencies: { '@nejcm/surveysmith-core': 'file:../core', ajv: '^8.20.0', yaml: '^2.9.1' },
    }).some((violation) => violation.includes('unsupported protocol value file:../core')),
  ).toBe(true);

  expect(validatePackageManifest('core', { ...core, dependencies: 'none' })).toContain(
    'core: dependencies must be an object',
  );

  const violations = validatePackageManifest('core', core, {
    version,
    files: [
      { path: 'package/package.json' },
      { path: 'package/dist/index.js' },
      { path: 'package/src/index.ts' },
      { path: 'package/dist/index.d.ts.map' },
      { path: 'package/dist/tsconfig.tsbuildinfo' },
    ],
  });
  expect(violations).toEqual(
    expect.arrayContaining([
      'core: tarball contains non-dist file package/src/index.ts',
      'core: tarball contains forbidden file package/dist/index.d.ts.map',
      'core: tarball contains forbidden file package/dist/tsconfig.tsbuildinfo',
      'core: tarball is missing exported target package/dist/index.d.ts',
    ]),
  );

  expect(
    validatePackageManifest('cli', cli, {
      version,
      files: [
        { path: 'package/package.json' },
        { path: 'package/LICENSE' },
        { path: 'package/dist/index.d.ts' },
        { path: 'package/dist/index.js' },
        { path: 'package/dist/cli.js', mode: 0o644 },
      ],
    }),
  ).toContain('cli: packaged bin is not executable');
});

test('release check fails on mismatched versions, 0.0.0 and missing manifests', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'surveysmith-release-check-'));
  try {
    await writeReleaseFixture(temp, {});
    expect(await findReleaseViolations(temp)).toEqual([]);

    await writeReleaseFixture(temp, { dom: '0.2.0' });
    const mismatch = await findReleaseViolations(temp);
    expect(mismatch.some((violation) => violation.includes('lockstep version'))).toBe(true);

    await writeReleaseFixture(temp, { core: '0.0.0', dom: '0.0.0', react: '0.0.0', server: '0.0.0', cli: '0.0.0' });
    const placeholder = await findReleaseViolations(temp);
    expect(placeholder.filter((violation) => violation.includes('must not be 0.0.0'))).toHaveLength(5);

    await writeReleaseFixture(temp, { core: 'next' });
    const invalid = await findReleaseViolations(temp);
    expect(invalid).toContain('core: version must be valid semver');
    expect(invalid.some((violation) => violation.includes('lockstep version'))).toBe(true);

    await writeReleaseFixture(temp, {});
    await rm(join(temp, 'packages', 'cli', 'package.json'));
    const missing = await findReleaseViolations(temp);
    expect(missing.some((violation) => violation.startsWith('cli: cannot read package.json'))).toBe(true);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

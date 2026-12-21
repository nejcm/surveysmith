import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export const publishablePackages = ['core', 'dom', 'react', 'server', 'cli'] as const;

export type PublishablePackage = (typeof publishablePackages)[number];

const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

function rootDirDefault(): string {
  return join(import.meta.dir, '..');
}

export async function readPackageManifest(
  pkg: PublishablePackage,
  rootDir = rootDirDefault(),
): Promise<Record<string, unknown>> {
  const path = join(rootDir, 'packages', pkg, 'package.json');
  return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>;
}

export async function findReleaseViolations(rootDir = rootDirDefault()): Promise<string[]> {
  const violations: string[] = [];
  const versions = new Map<PublishablePackage, string>();
  for (const pkg of publishablePackages) {
    let manifest: Record<string, unknown>;
    try {
      manifest = await readPackageManifest(pkg, rootDir);
    } catch (error) {
      violations.push(`${pkg}: cannot read package.json: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    if (manifest.name !== `@nejcm/surveysmith-${pkg}`) {
      violations.push(`${pkg}: name must be @nejcm/surveysmith-${pkg}`);
    }
    const version = manifest.version;
    if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
      violations.push(`${pkg}: version must be valid semver`);
      continue;
    }
    if (version === '0.0.0') violations.push(`${pkg}: version must not be 0.0.0`);
    versions.set(pkg, version);
  }
  const distinctVersions = new Set(versions.values());
  if (versions.size !== publishablePackages.length || distinctVersions.size > 1) {
    const details = publishablePackages.map((pkg) => `${pkg}=${versions.get(pkg) ?? 'missing'}`).join(', ');
    violations.push(`publishable packages must share one lockstep version (${details})`);
  }
  return violations;
}

export async function lockstepVersion(rootDir = rootDirDefault()): Promise<string> {
  const violations = await findReleaseViolations(rootDir);
  if (violations.length > 0) {
    throw new Error(`release check failed:\n${violations.map((violation) => `  ${violation}`).join('\n')}`);
  }
  const versions = new Set<string>();
  for (const pkg of publishablePackages) {
    versions.add((await readPackageManifest(pkg, rootDir)).version as string);
  }
  return [...versions][0] as string;
}

if (import.meta.main) {
  const violations = await findReleaseViolations();
  if (violations.length > 0) {
    console.error(`Release check failed:\n${violations.map((violation) => `  ${violation}`).join('\n')}`);
    process.exit(1);
  }
  const version = await lockstepVersion();
  console.log(
    `ok: lockstep version ${version} for ${publishablePackages.map((pkg) => `@nejcm/surveysmith-${pkg}`).join(', ')}`,
  );
}

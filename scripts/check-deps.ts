import { existsSync } from 'node:fs';
import { join } from 'node:path';

const zeroDependencyPackages = ['core', 'dom', 'react', 'server'];
const allowedCliDependencies = new Set(['@nejcm/surveysmith-core', 'ajv', 'yaml']);

type PackageManifest = {
  dependencies?: Record<string, string>;
};

export async function findDependencyViolations(rootDir = join(import.meta.dir, '..')): Promise<string[]> {
  const violations: string[] = [];
  for (const pkg of zeroDependencyPackages) {
    const manifestPath = join(rootDir, 'packages', pkg, 'package.json');
    const manifest = (await Bun.file(manifestPath).json()) as PackageManifest;
    const dependencies = Object.keys(manifest.dependencies ?? {});
    if (dependencies.length > 0) {
      violations.push(`${pkg}: ${dependencies.join(', ')}`);
    }
  }
  const cliManifestPath = join(rootDir, 'packages', 'cli', 'package.json');
  if (existsSync(cliManifestPath)) {
    const manifest = (await Bun.file(cliManifestPath).json()) as PackageManifest;
    const disallowed = Object.keys(manifest.dependencies ?? {}).filter(
      (dependency) => !allowedCliDependencies.has(dependency),
    );
    if (disallowed.length > 0) {
      violations.push(`cli: disallowed runtime dependencies ${disallowed.join(', ')}`);
    }
  }
  return violations;
}

if (import.meta.main) {
  const violations = await findDependencyViolations();
  if (violations.length > 0) {
    console.error(`Dependency policy violations:\n${violations.map((violation) => `  ${violation}`).join('\n')}`);
    process.exit(1);
  }
  console.log('ok: core, dom, react, server have no runtime dependencies; cli runtime dependencies are allowlisted');
}

import { join } from 'node:path';

const zeroDependencyPackages = ['core', 'dom', 'server'];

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
  return violations;
}

if (import.meta.main) {
  const violations = await findDependencyViolations();
  if (violations.length > 0) {
    console.error(
      `Zero-dependency packages must not declare runtime dependencies:\n${violations.map((violation) => `  ${violation}`).join('\n')}`,
    );
    process.exit(1);
  }
  console.log('ok: core, dom, server have no runtime dependencies');
}

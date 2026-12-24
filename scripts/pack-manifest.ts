import type { PublishablePackage } from './release-check';

export type PackageManifest = Record<string, unknown>;

export type PackedFileLike = {
  path: string;
  mode?: number;
};

const REPOSITORY_URL = 'git+https://github.com/nejcm/surveysmith.git';
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const EXACT_VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const expectedExports: Record<PublishablePackage, Record<string, unknown>> = {
  core: {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
      default: './dist/index.js',
    },
    './validate': {
      types: './dist/validate.d.ts',
      import: './dist/validate.js',
      default: './dist/validate.js',
    },
    './agent': {
      types: './dist/agent.d.ts',
      import: './dist/agent.js',
      default: './dist/agent.js',
    },
    './adapter': {
      types: './dist/adapter.d.ts',
      import: './dist/adapter.js',
      default: './dist/adapter.js',
    },
  },
  dom: {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
      default: './dist/index.js',
    },
    './styles.css': './dist/styles.css',
    './themes/aurora.css': './dist/themes/aurora.css',
  },
  react: {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
      default: './dist/index.js',
    },
    './styles.css': './dist/styles.css',
    './themes/aurora.css': './dist/themes/aurora.css',
  },
  server: {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
      default: './dist/index.js',
    },
  },
  cli: {
    '.': {
      types: './dist/index.d.ts',
      import: './dist/index.js',
      default: './dist/index.js',
    },
  },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sameValue(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((item, index) => sameValue(item, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const leftKeys = Object.keys(left).toSorted();
    const rightKeys = Object.keys(right).toSorted();
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key, index) => key === rightKeys[index] && sameValue(left[key], right[key]))
    );
  }
  return false;
}

function stringsIn(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') {
    found.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) stringsIn(item, found);
  } else if (isRecord(value)) {
    for (const item of Object.values(value)) stringsIn(item, found);
  }
  return found;
}

function dependencySection(manifest: PackageManifest, key: string): Record<string, unknown> | undefined {
  const value = manifest[key];
  return isRecord(value) ? value : undefined;
}

function exportTargets(exportsValue: unknown): string[] {
  if (typeof exportsValue === 'string') return [exportsValue];
  if (!isRecord(exportsValue)) return [];
  const targets: string[] = [];
  for (const value of Object.values(exportsValue)) {
    if (typeof value === 'string') {
      targets.push(value);
    } else if (isRecord(value)) {
      for (const target of Object.values(value)) {
        if (typeof target === 'string') targets.push(target);
      }
    }
  }
  return targets;
}

function checkRange(violations: string[], label: string, range: unknown, version: string): void {
  if (typeof range !== 'string' || range.length === 0) {
    violations.push(`${label} must be a non-empty semver range`);
    return;
  }
  if (range.startsWith('workspace:')) {
    violations.push(`${label} must not use the workspace protocol`);
    return;
  }
  if (EXACT_VERSION_PATTERN.test(range)) {
    violations.push(`${label} must be a range, not exact ${range}`);
    return;
  }
  if (!Bun.semver.satisfies(version, range)) {
    violations.push(`${label} range ${range} does not accept ${version}`);
  }
}

export function validatePackageManifest(
  pkg: PublishablePackage,
  manifest: PackageManifest,
  options: { version?: string; files?: PackedFileLike[] } = {},
): string[] {
  const violations: string[] = [];
  const prefix = `${pkg}:`;

  if (manifest.name !== `@nejcm/surveysmith-${pkg}`) {
    violations.push(`${prefix} name must be @nejcm/surveysmith-${pkg}`);
  }
  if (typeof manifest.version !== 'string' || !VERSION_PATTERN.test(manifest.version)) {
    violations.push(`${prefix} version must be valid semver`);
  } else if (options.version !== undefined && manifest.version !== options.version) {
    violations.push(`${prefix} version ${manifest.version} is not lockstep ${options.version}`);
  }
  if (manifest.license !== 'LicenseRef-MITNC-1.0') violations.push(`${prefix} license must be LicenseRef-MITNC-1.0`);
  if (manifest.type !== 'module') violations.push(`${prefix} type must be module`);
  if (!sameValue(manifest.files, ['dist', 'LICENSE'])) violations.push(`${prefix} files must be ["dist", "LICENSE"]`);
  if (manifest.types !== './dist/index.d.ts') violations.push(`${prefix} top-level types must be ./dist/index.d.ts`);
  if (!sameValue(manifest.exports, expectedExports[pkg])) {
    violations.push(`${prefix} exports must match the expected map`);
  }
  const publishConfig = dependencySection(manifest, 'publishConfig');
  if (publishConfig?.access !== 'public') violations.push(`${prefix} publishConfig.access must be public`);

  const repository = manifest.repository;
  if (
    !isRecord(repository) ||
    repository.type !== 'git' ||
    repository.url !== REPOSITORY_URL ||
    repository.directory !== `packages/${pkg}`
  ) {
    violations.push(`${prefix} repository must point at packages/${pkg}`);
  }

  for (const value of stringsIn(manifest)) {
    if (value.includes('workspace:') || value.startsWith('file:') || value.startsWith('link:')) {
      violations.push(`${prefix} manifest contains unsupported protocol value ${value}`);
    }
  }

  for (const key of ['dependencies', 'peerDependencies', 'devDependencies', 'publishConfig', 'engines']) {
    if (manifest[key] !== undefined && !isRecord(manifest[key])) {
      violations.push(`${prefix} ${key} must be an object`);
    }
  }

  const dependencies = dependencySection(manifest, 'dependencies') ?? {};
  const peerDependencies = dependencySection(manifest, 'peerDependencies') ?? {};
  const devDependencies = dependencySection(manifest, 'devDependencies') ?? {};
  const version = typeof manifest.version === 'string' ? manifest.version : '0.0.0';

  if (pkg === 'core' || pkg === 'dom' || pkg === 'server' || pkg === 'react') {
    if (Object.keys(dependencies).length > 0) {
      violations.push(`${prefix} dependencies must be empty`);
    }
  } else {
    const expectedDependencies = ['@nejcm/surveysmith-core', 'ajv', 'yaml'].toSorted();
    const actualDependencies = Object.keys(dependencies).toSorted();
    if (!sameValue(actualDependencies, expectedDependencies)) {
      violations.push(`${prefix} dependencies must be exactly @nejcm/surveysmith-core, ajv and yaml`);
    }
    checkRange(
      violations,
      `${prefix} dependencies[@nejcm/surveysmith-core]`,
      dependencies['@nejcm/surveysmith-core'],
      version,
    );
    for (const name of ['ajv', 'yaml']) {
      const range = dependencies[name];
      if (typeof range !== 'string' || range.length === 0 || range.startsWith('workspace:')) {
        violations.push(`${prefix} dependencies[${name}] must be a non-workspace range`);
      }
    }
  }

  if (pkg === 'dom' || pkg === 'server' || pkg === 'react') {
    checkRange(
      violations,
      `${prefix} peerDependencies[@nejcm/surveysmith-core]`,
      peerDependencies['@nejcm/surveysmith-core'],
      version,
    );
    checkRange(
      violations,
      `${prefix} devDependencies[@nejcm/surveysmith-core]`,
      devDependencies['@nejcm/surveysmith-core'],
      version,
    );
  }
  if (pkg === 'react') {
    const reactRange = peerDependencies.react;
    if (typeof reactRange !== 'string' || reactRange.length === 0 || reactRange.startsWith('workspace:')) {
      violations.push(`${prefix} peerDependencies[react] must be a non-workspace range`);
    } else if (!Bun.semver.satisfies('19.0.0', reactRange)) {
      violations.push(`${prefix} peerDependencies[react] must accept React 19`);
    }
  }
  if (pkg === 'cli') {
    const bin = manifest.bin;
    if (!sameValue(bin, { surveysmith: './dist/cli.js' })) {
      violations.push(`${prefix} bin must map surveysmith to ./dist/cli.js`);
    }
  }
  if (pkg === 'cli' || pkg === 'server') {
    const engines = dependencySection(manifest, 'engines');
    if (engines?.node !== '>=22') violations.push(`${prefix} engines.node must be >=22`);
  }

  if (options.files) {
    const paths = new Set(options.files.map((file) => file.path));
    for (const file of options.files) {
      if (!file.path.startsWith('package/')) {
        violations.push(`${prefix} tarball entry ${file.path} is outside package/`);
        continue;
      }
      if (
        file.path === 'package/package.json' ||
        file.path === 'package/README.md' ||
        file.path === 'package/LICENSE'
      ) {
        continue;
      }
      if (!file.path.startsWith('package/dist/')) {
        violations.push(`${prefix} tarball contains non-dist file ${file.path}`);
        continue;
      }
      if (
        file.path.includes('/src/') ||
        file.path.includes('/test/') ||
        file.path.endsWith('.tsbuildinfo') ||
        file.path.endsWith('.d.ts.map') ||
        file.path.endsWith('.js.map') ||
        file.path.includes('/.env') ||
        file.path.includes('/.dev.vars')
      ) {
        violations.push(`${prefix} tarball contains forbidden file ${file.path}`);
      }
    }
    if (!paths.has('package/package.json')) violations.push(`${prefix} tarball is missing package.json`);
    if (!paths.has('package/LICENSE')) violations.push(`${prefix} tarball is missing LICENSE`);
    const targets = new Set<string>();
    for (const target of exportTargets(manifest.exports)) {
      targets.add(`package/${target.replace(/^\.\//, '')}`);
    }
    if (pkg === 'cli' && isRecord(manifest.bin)) {
      for (const target of Object.values(manifest.bin)) {
        if (typeof target === 'string') targets.add(`package/${target.replace(/^\.\//, '')}`);
      }
    }
    for (const target of targets) {
      if (!paths.has(target)) violations.push(`${prefix} tarball is missing exported target ${target}`);
    }
    if (pkg === 'cli') {
      const binFile = options.files.find((file) => file.path === 'package/dist/cli.js');
      if (!binFile) {
        violations.push(`${prefix} tarball is missing package/dist/cli.js`);
      } else if (typeof binFile.mode !== 'number' || (binFile.mode & 0o111) === 0) {
        violations.push(`${prefix} packaged bin is not executable`);
      }
    }
  }

  return violations;
}

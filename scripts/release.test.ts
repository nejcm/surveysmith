import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validatePackageManifest } from './pack-manifest';
import {
  bumpFor,
  cutChangelog,
  lockfileDiffViolations,
  nextVersion,
  parseCommit,
  setLockstepVersion,
  validateReleaseAs,
  type ParsedCommit,
} from './release';
import { publishablePackages, readPackageManifest } from './release-check';

const hash = 'abcdef1234567890';

function parsed(type: string, breaking = false): ParsedCommit {
  return { hash, type, description: 'change', breaking };
}

test('parseCommit parses headers, scopes, bang breaks and BREAKING CHANGE footers', () => {
  expect(parseCommit({ hash, subject: 'feat(dom)!: support drafts', body: '' })).toEqual({
    hash,
    type: 'feat',
    scope: 'dom',
    description: 'support drafts',
    breaking: true,
  });
  expect(
    parseCommit({
      hash,
      subject: 'fix(cli): handle empty input',
      body: 'Details.\n\nBREAKING CHANGE: drop the old flag',
    }),
  ).toEqual({
    hash,
    type: 'fix',
    scope: 'cli',
    description: 'handle empty input',
    breaking: true,
  });
  expect(
    parseCommit({
      hash,
      subject: 'docs: explain releases',
      body: 'BREAKING-CHANGE: rewrite the guide',
    })?.breaking,
  ).toBe(true);
  expect(parseCommit({ hash, subject: 'chore: update tooling', body: 'No footer.' })).toEqual({
    hash,
    type: 'chore',
    description: 'update tooling',
    breaking: false,
  });
  expect(parseCommit({ hash, subject: 'not a conventional commit', body: '' })).toBeUndefined();
  expect(parseCommit({ hash, subject: 'Feat(core): uppercase type', body: '' })?.type).toBe('feat');
});

test('bumpFor maps 0.x commits without cutting 1.0', () => {
  expect(bumpFor([parsed('chore', true)], '0.1.0')).toBe('minor');
  expect(bumpFor([parsed('fix', true)], '0.1.0')).toBe('minor');
  expect(bumpFor([parsed('feat')], '0.1.0')).toBe('minor');
  expect(bumpFor([parsed('fix')], '0.1.0')).toBe('patch');
  expect(bumpFor([parsed('perf')], '0.1.0')).toBe('patch');
  expect(bumpFor([parsed('revert')], '0.1.0')).toBe('patch');
  for (const type of ['docs', 'chore', 'ci', 'test', 'style', 'build', 'refactor']) {
    expect(bumpFor([parsed(type)], '0.1.0')).toBeUndefined();
  }
});

test('bumpFor maps >=1.0 breaking, feature and patch commits', () => {
  expect(bumpFor([parsed('fix', true)], '1.2.3')).toBe('major');
  expect(bumpFor([parsed('feat', true)], '1.2.3')).toBe('major');
  expect(bumpFor([parsed('feat')], '1.2.3')).toBe('minor');
  expect(bumpFor([parsed('fix')], '1.2.3')).toBe('patch');
  expect(bumpFor([parsed('perf')], '1.2.3')).toBe('patch');
  expect(bumpFor([parsed('revert')], '1.2.3')).toBe('patch');
  for (const type of ['docs', 'chore', 'ci', 'test', 'style', 'build', 'refactor']) {
    expect(bumpFor([parsed(type)], '1.2.3')).toBeUndefined();
  }
});

test('nextVersion increments the requested semver component', () => {
  expect(nextVersion('0.1.0', 'minor')).toBe('0.2.0');
  expect(nextVersion('0.1.0', 'patch')).toBe('0.1.1');
  expect(nextVersion('1.4.2', 'major')).toBe('2.0.0');
  expect(nextVersion('1.4.2', 'minor')).toBe('1.5.0');
  expect(nextVersion('1.4.2', 'patch')).toBe('1.4.3');
});

test('validateReleaseAs accepts greater stable semver and rejects invalid or older versions', () => {
  expect(validateReleaseAs('0.1.0', '1.0.0')).toBe('1.0.0');
  expect(validateReleaseAs('0.1.0', ' 0.2.0 ')).toBe('0.2.0');
  expect(() => validateReleaseAs('0.1.0', '1.0.0-rc.1')).toThrow(/stable semver/);
  for (const invalid of ['1.2', 'v1.0.0', 'latest', '01.0.0', '1.0.0-', '1.0.0-.1', '1.0.0-01', '1.0.0-rc..1']) {
    expect(() => validateReleaseAs('0.1.0', invalid)).toThrow(/stable semver/);
  }
  expect(() => validateReleaseAs('0.1.0', '0.1.0')).toThrow(/greater/);
  expect(() => validateReleaseAs('0.1.0', '0.0.9')).toThrow(/greater/);
});

test('cutChangelog renames a curated Unreleased body and inserts a fresh Unreleased heading', () => {
  const changelog = `# Changelog

## Unreleased

### Features

- Hand written entry.

## [0.1.0](https://github.com/nejcm/surveysmith/compare/v0.0.0...v0.1.0) - 2025-01-01

### Bug Fixes

- Older note.
`;
  const result = cutChangelog({
    changelog,
    version: '0.2.0',
    previousTag: 'v0.1.0',
    date: '2026-12-21',
    commits: [parsed('feat')],
  });
  expect(result.section).toBe(
    '## [0.2.0](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.2.0) - 2026-12-21\n\n### Features\n\n- Hand written entry.',
  );
  expect(result.changelog).toBe(`# Changelog

## Unreleased

## [0.2.0](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.2.0) - 2026-12-21

### Features

- Hand written entry.

## [0.1.0](https://github.com/nejcm/surveysmith/compare/v0.0.0...v0.1.0) - 2025-01-01

### Bug Fixes

- Older note.
`);
});

test('cutChangelog generates groups from releasable commits when Unreleased is empty', () => {
  const changelog = `# Changelog

## Unreleased

## [0.1.0](https://github.com/nejcm/surveysmith/compare/v0.0.0...v0.1.0) - 2025-01-01

- Older note.
`;
  const commits: ParsedCommit[] = [
    { hash: '1111111aaaa', type: 'feat', scope: 'core', description: 'add feature', breaking: false },
    { hash: '2222222bbbb', type: 'fix', description: 'fix bug', breaking: false },
    { hash: '3333333cccc', type: 'perf', description: 'speed up', breaking: false },
    { hash: '4444444dddd', type: 'feat', scope: 'api', description: 'replace api', breaking: true },
    { hash: '5555555eeee', type: 'revert', description: 'revert change', breaking: false },
    { hash: '6666666ffff', type: 'docs', description: 'update docs', breaking: false },
  ];
  const result = cutChangelog({
    changelog,
    version: '0.3.0',
    previousTag: 'v0.1.0',
    date: '2026-12-21',
    commits,
  });
  expect(result.section).toBe(`## [0.3.0](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.3.0) - 2026-12-21

### Breaking Changes

- **api:** replace api ([4444444](https://github.com/nejcm/surveysmith/commit/4444444dddd))

### Features

- **core:** add feature ([1111111](https://github.com/nejcm/surveysmith/commit/1111111aaaa))

### Bug Fixes

- fix bug ([2222222](https://github.com/nejcm/surveysmith/commit/2222222bbbb))
- revert change ([5555555](https://github.com/nejcm/surveysmith/commit/5555555eeee))

### Performance

- speed up ([3333333](https://github.com/nejcm/surveysmith/commit/3333333cccc))`);
  expect(result.changelog).toContain(`# Changelog

## Unreleased

## [0.3.0](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.3.0) - 2026-12-21

### Breaking Changes`);
  expect(result.changelog)
    .toContain(`## [0.1.0](https://github.com/nejcm/surveysmith/compare/v0.0.0...v0.1.0) - 2025-01-01

- Older note.
`);
  expect(result.changelog).not.toContain('update docs');
});

test('cutChangelog inserts the release and Unreleased headings when Unreleased is absent', () => {
  const changelog = `# Changelog

## [0.1.0](https://github.com/nejcm/surveysmith/compare/v0.0.0...v0.1.0) - 2025-01-01

- Older note.
`;
  const result = cutChangelog({
    changelog,
    version: '0.2.0',
    previousTag: 'v0.1.0',
    date: '2026-12-21',
    commits: [parsed('feat')],
  });
  expect(result.changelog).toStartWith(`# Changelog

## Unreleased

## [0.2.0](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.2.0) - 2026-12-21

### Features

- change ([abcdef1](https://github.com/nejcm/surveysmith/commit/abcdef1234567890))

## [0.1.0](https://github.com/nejcm/surveysmith/compare/v0.0.0...v0.1.0) - 2025-01-01

- Older note.
`);
});

test('setLockstepVersion updates versions and internal ranges without mutating inputs', async () => {
  const version = '1.2.3';
  for (const pkg of publishablePackages) {
    const original = await readPackageManifest(pkg);
    const snapshot = structuredClone(original);
    const rewritten = setLockstepVersion(original, version);
    expect(original).toEqual(snapshot);
    expect(rewritten.version).toBe(version);
    expect(validatePackageManifest(pkg, rewritten, { version })).toEqual([]);
    expect(`${JSON.stringify(rewritten, null, 2)}\n`).toContain(`\n  "version": "${version}",\n`);
    for (const section of ['dependencies', 'peerDependencies', 'devDependencies']) {
      const before = original[section];
      const after = rewritten[section];
      if (typeof before !== 'object' || before === null || Array.isArray(before)) continue;
      expect(typeof after).toBe('object');
      const beforeRecord = before as Record<string, unknown>;
      const afterRecord = after as Record<string, unknown>;
      for (const [name, value] of Object.entries(beforeRecord)) {
        expect(afterRecord[name]).toBe(name.startsWith('@nejcm/surveysmith-') ? `^${version}` : value);
      }
    }
  }
  const cli = setLockstepVersion(await readPackageManifest('cli'), version);
  expect((cli.dependencies as Record<string, unknown>)['@nejcm/surveysmith-core']).toBe(`^${version}`);
  for (const pkg of ['dom', 'server', 'react'] as const) {
    const manifest = setLockstepVersion(await readPackageManifest(pkg), version);
    expect((manifest.devDependencies as Record<string, unknown>)['@nejcm/surveysmith-core']).toBe(`^${version}`);
    expect((manifest.peerDependencies as Record<string, unknown>)['@nejcm/surveysmith-core']).toBe(`^${version}`);
  }
  const react = setLockstepVersion(await readPackageManifest('react'), version);
  expect((react.peerDependencies as Record<string, unknown>).react).toBe('^19.0.0');
  const core = setLockstepVersion(await readPackageManifest('core'), version);
  expect(core.dependencies).toBeUndefined();
});

test('lockfileDiffViolations accepts only expected version and internal range changes', () => {
  const allowed = `diff --git a/bun.lock b/bun.lock
index 1111111..2222222 100644
--- a/bun.lock
+++ b/bun.lock
@@ -36,7 +36,7 @@
       "version": "0.1.0",
-      "version": "0.1.0",
+      "version": "0.2.0",
       "dependencies": {
-        "@nejcm/surveysmith-core": "^0.1.0",
+        "@nejcm/surveysmith-core": "^0.2.0",
-        "@nejcm/surveysmith-dom": "^0.1.0",
+        "@nejcm/surveysmith-dom": "^0.2.0",
`;
  expect(lockfileDiffViolations(allowed, '0.1.0', '0.2.0')).toEqual([]);
  const drift = `${allowed}-        "yaml": "^2.9.1",
+        "yaml": "^2.9.2",
`;
  expect(lockfileDiffViolations(drift, '0.1.0', '0.2.0')).toEqual([
    '-        "yaml": "^2.9.1",',
    '+        "yaml": "^2.9.2",',
  ]);
  expect(lockfileDiffViolations('', '0.1.0', '0.2.0')).toEqual(['bun.lock did not change']);
});

test('CLI dry-run reads commits since the baseline tag and writes nothing', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'surveysmith-release-'));
  try {
    const root = join(import.meta.dir, '..');
    for (const pkg of publishablePackages) {
      const packageDir = join(dir, 'packages', pkg);
      await mkdir(packageDir, { recursive: true });
      const manifest = JSON.parse(await Bun.file(join(root, 'packages', pkg, 'package.json')).text());
      await writeFile(
        join(packageDir, 'package.json'),
        `${JSON.stringify({ ...manifest, version: '0.1.0' }, null, 2)}\n`,
      );
    }
    await writeFile(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n');
    const git = (args: string[]) => {
      const result = Bun.spawnSync(['git', ...args], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
      if (result.exitCode !== 0) {
        throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
      }
      return result.stdout.toString().trim();
    };
    git(['init', '-q']);
    git(['config', 'user.name', 'Release Test']);
    git(['config', 'user.email', 'release@example.com']);
    git(['config', 'commit.gpgsign', 'false']);
    git(['config', 'tag.gpgsign', 'false']);
    await mkdir(join(dir, 'docs'), { recursive: true });
    await writeFile(join(dir, 'docs', 'note.md'), 'baseline\n');
    git(['add', '.']);
    git(['commit', '-qm', 'chore: baseline']);
    git(['tag', '-a', 'v0.1.0', '-m', 'v0.1.0']);

    const run = (args: string[]) =>
      Bun.spawnSync([process.execPath, join(root, 'scripts', 'release.ts'), ...args], {
        cwd: dir,
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...process.env, RELEASE_AS: '', GITHUB_OUTPUT: join(dir, 'github-output') },
      });

    await writeFile(join(dir, 'docs', 'note.md'), 'docs only\n');
    git(['add', '.']);
    git(['commit', '-qm', 'docs: update note']);
    let result = run(['--dry-run']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain('No releasable commits since v0.1.0.');

    result = run(['--dry-run', '--release-as', '1.0.0']);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain('v0.1.0 -> v1.0.0 (release-as)');

    result = run(['--dry-run', '--release-as', '0.1.0']);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain('must be greater than current version 0.1.0');

    await mkdir(join(dir, 'packages', 'core', 'src'), { recursive: true });
    await writeFile(join(dir, 'packages', 'core', 'src', 'change.ts'), 'export const changed = true;\n');
    git(['add', '.']);
    git(['commit', '-qm', 'feat(core): add change']);
    result = run(['--dry-run']);
    expect(result.exitCode).toBe(0);
    const output = result.stdout.toString();
    expect(output).toContain('v0.1.0 -> v0.2.0 (minor)');
    expect(output).toContain('### Features');
    expect(output).toContain('**core:** add change');
    expect(git(['status', '--porcelain'])).toBe('');
    expect(git(['tag', '--points-at', 'HEAD'])).toBe('');
    expect(git(['tag', '--list'])).toBe('v0.1.0');
    expect(await Bun.file(join(dir, 'github-output')).exists()).toBe(false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('real release commits manifests, lockfile and changelog, tags, and writes GITHUB_OUTPUT', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'surveysmith-release-real-'));
  const outDir = await mkdtemp(join(tmpdir(), 'surveysmith-release-out-'));
  try {
    const root = join(import.meta.dir, '..');
    await mkdir(join(dir, 'node_modules', '.bin'), { recursive: true });
    await symlink(join(root, 'node_modules', '.bin', 'oxfmt'), join(dir, 'node_modules', '.bin', 'oxfmt'));
    await writeFile(join(dir, '.gitignore'), 'node_modules\n');
    await writeFile(
      join(dir, 'package.json'),
      `${JSON.stringify({ name: 'release-test', private: true, type: 'module', workspaces: ['packages/*'] }, null, 2)}\n`,
    );
    const internal = { '@nejcm/surveysmith-core': '^0.1.0' };
    const manifests: Record<string, Record<string, unknown>> = {
      core: { name: '@nejcm/surveysmith-core', version: '0.1.0', license: 'LicenseRef-MITNC-1.0' },
      dom: {
        name: '@nejcm/surveysmith-dom',
        version: '0.1.0',
        license: 'LicenseRef-MITNC-1.0',
        peerDependencies: internal,
        devDependencies: internal,
      },
      react: {
        name: '@nejcm/surveysmith-react',
        version: '0.1.0',
        license: 'LicenseRef-MITNC-1.0',
        peerDependencies: internal,
        devDependencies: internal,
      },
      server: {
        name: '@nejcm/surveysmith-server',
        version: '0.1.0',
        license: 'LicenseRef-MITNC-1.0',
        peerDependencies: internal,
        devDependencies: internal,
      },
      cli: {
        name: '@nejcm/surveysmith-cli',
        version: '0.1.0',
        license: 'LicenseRef-MITNC-1.0',
        dependencies: internal,
      },
    };
    for (const [pkg, manifest] of Object.entries(manifests)) {
      const packageDir = join(dir, 'packages', pkg);
      await mkdir(packageDir, { recursive: true });
      await writeFile(join(packageDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    }
    await writeFile(join(dir, 'CHANGELOG.md'), '# Changelog\n\n## Unreleased\n\n### Features\n\n- Curated entry.\n');
    const git = (args: string[]) => {
      const result = Bun.spawnSync(['git', ...args], { cwd: dir, stdout: 'pipe', stderr: 'pipe' });
      if (result.exitCode !== 0) {
        throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
      }
      return result.stdout.toString().trim();
    };
    const bunInstall = () => {
      const result = Bun.spawnSync(['bun', 'install', '--lockfile-only'], {
        cwd: dir,
        stdout: 'pipe',
        stderr: 'pipe',
      });
      if (result.exitCode !== 0) {
        throw new Error(`bun install --lockfile-only failed: ${result.stderr.toString()}`);
      }
    };
    git(['init', '-q']);
    git(['config', 'user.name', 'Release Test']);
    git(['config', 'user.email', 'release@example.com']);
    git(['config', 'commit.gpgsign', 'false']);
    git(['config', 'tag.gpgsign', 'false']);
    bunInstall();
    git(['add', '-A']);
    git(['commit', '-qm', 'chore: baseline']);
    git(['tag', '-a', 'v0.1.0', '-m', 'v0.1.0']);

    await mkdir(join(dir, 'packages', 'core', 'src'), { recursive: true });
    await writeFile(join(dir, 'packages', 'core', 'src', 'index.ts'), 'export const changed = true;\n');
    git(['add', '-A']);
    git(['commit', '-qm', 'feat(core): add feature']);
    const outputPath = join(outDir, 'github-output');
    const run = () =>
      Bun.spawnSync([process.execPath, join(root, 'scripts', 'release.ts')], {
        cwd: dir,
        stdout: 'pipe',
        stderr: 'pipe',
        env: { ...process.env, RELEASE_AS: '', GITHUB_OUTPUT: outputPath },
      });

    let result = run();
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain('v0.1.0 -> v0.2.0 (minor)');
    expect(await Bun.file(outputPath).text()).toBe('tag=v0.2.0\n');
    expect(git(['log', '-1', '--format=%s'])).toBe('chore(release): v0.2.0');
    expect(git(['tag', '--list']).split('\n').toSorted()).toEqual(['v0.1.0', 'v0.2.0']);
    expect(git(['cat-file', '-t', 'v0.2.0'])).toBe('tag');
    expect(git(['status', '--porcelain'])).toBe('');
    for (const pkg of publishablePackages) {
      const manifest = JSON.parse(await Bun.file(join(dir, 'packages', pkg, 'package.json')).text()) as Record<
        string,
        unknown
      >;
      expect(manifest.version).toBe('0.2.0');
      for (const section of ['dependencies', 'peerDependencies', 'devDependencies']) {
        const deps = manifest[section] as Record<string, string> | undefined;
        if (deps?.['@nejcm/surveysmith-core'] !== undefined) {
          expect(deps['@nejcm/surveysmith-core']).toBe('^0.2.0');
        }
      }
    }
    const lock = await Bun.file(join(dir, 'bun.lock')).text();
    expect(lock).toContain('"version": "0.2.0"');
    expect(lock).toContain('"@nejcm/surveysmith-core": "^0.2.0"');
    const changelog = await Bun.file(join(dir, 'CHANGELOG.md')).text();
    expect(changelog).toContain('## Unreleased');
    expect(changelog).toContain('## [0.2.0](https://github.com/nejcm/surveysmith/compare/v0.1.0...v0.2.0)');
    expect(changelog).toContain('- Curated entry.');

    await rm(outputPath);
    result = run();
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain('No releasable commits since v0.2.0.');
    expect(await Bun.file(outputPath).exists()).toBe(false);
    expect(git(['tag', '--list']).split('\n').toSorted()).toEqual(['v0.1.0', 'v0.2.0']);

    await writeFile(join(dir, 'packages', 'core', 'src', 'index.ts'), 'export const changed = 2;\n');
    git(['add', '-A']);
    git(['commit', '-qm', 'fix(core): fix feature']);
    await writeFile(join(dir, 'dirty.txt'), 'uncommitted\n');
    result = run();
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain('Working tree must be clean before releasing');
    expect(git(['tag', '--list']).split('\n').toSorted()).toEqual(['v0.1.0', 'v0.2.0']);
    expect(git(['log', '-1', '--format=%s'])).toBe('fix(core): fix feature');
  } finally {
    await rm(dir, { recursive: true, force: true });
    await rm(outDir, { recursive: true, force: true });
  }
});

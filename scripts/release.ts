import { readFile, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PackageManifest } from './pack-manifest';
import { lockstepVersion, publishablePackages, readPackageManifest } from './release-check';

export type Bump = 'major' | 'minor' | 'patch';

export interface ReleaseCommit {
  readonly hash: string;
  readonly subject: string;
  readonly body: string;
}

export interface ParsedCommit {
  readonly hash: string;
  readonly type: string;
  readonly scope?: string;
  readonly description: string;
  readonly breaking: boolean;
}

const REPOSITORY_URL = 'https://github.com/nejcm/surveysmith';
const HEADER = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/u;
const BREAKING_FOOTER = /^BREAKING[ -]CHANGE:/mu;
const STABLE_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u;
const TAG_PATTERN = 'v[0-9]*.[0-9]*.[0-9]*';
const DEPENDENCY_SECTIONS = ['dependencies', 'peerDependencies', 'devDependencies'] as const;
const CHANGELOG_GROUPS: readonly (readonly [string, (commit: ParsedCommit) => boolean])[] = [
  ['Breaking Changes', (commit) => commit.breaking],
  ['Features', (commit) => !commit.breaking && commit.type === 'feat'],
  ['Bug Fixes', (commit) => !commit.breaking && (commit.type === 'fix' || commit.type === 'revert')],
  ['Performance', (commit) => !commit.breaking && commit.type === 'perf'],
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseVersion(version: string): { major: number; minor: number; patch: number } {
  const match = STABLE_SEMVER.exec(version);
  if (match === null) {
    throw new Error(
      `Invalid version ${JSON.stringify(version)}: expected stable semver major.minor.patch (no prerelease)`,
    );
  }
  const [, major = '0', minor = '0', patch = '0'] = match;
  return { major: Number(major), minor: Number(minor), patch: Number(patch) };
}

export function parseCommit(commit: ReleaseCommit): ParsedCommit | undefined {
  const match = HEADER.exec(commit.subject);
  if (match === null) return undefined;
  const [, type = '', scope, bang, description = ''] = match;
  return {
    hash: commit.hash,
    type: type.toLowerCase(),
    ...(scope === undefined ? {} : { scope }),
    description,
    breaking: bang === '!' || BREAKING_FOOTER.test(commit.body),
  };
}

export function bumpFor(commits: readonly ParsedCommit[], currentVersion: string): Bump | undefined {
  const { major } = parseVersion(currentVersion);
  const breaking = commits.some((commit) => commit.breaking);
  const feature = commits.some((commit) => commit.type === 'feat');
  const patch = commits.some((commit) => commit.type === 'fix' || commit.type === 'perf' || commit.type === 'revert');
  if (major === 0) {
    if (breaking || feature) return 'minor';
    return patch ? 'patch' : undefined;
  }
  if (breaking) return 'major';
  if (feature) return 'minor';
  return patch ? 'patch' : undefined;
}

export function nextVersion(version: string, bump: Bump): string {
  const { major, minor, patch } = parseVersion(version);
  if (bump === 'major') return `${major + 1}.0.0`;
  return bump === 'minor' ? `${major}.${minor + 1}.0` : `${major}.${minor}.${patch + 1}`;
}

export function validateReleaseAs(currentVersion: string, releaseAs: string): string {
  const value = releaseAs.trim();
  if (!STABLE_SEMVER.test(value)) {
    throw new Error(
      `Invalid release-as ${JSON.stringify(releaseAs)}: expected a stable semver version (no prerelease)`,
    );
  }
  if (Bun.semver.order(value, currentVersion) <= 0) {
    throw new Error(`Invalid release-as ${value}: must be greater than current version ${currentVersion}`);
  }
  return value;
}

function renderChangelogBody(commits: readonly ParsedCommit[]): string {
  return CHANGELOG_GROUPS.flatMap(([title, matches]) => {
    const entries = commits.filter(matches);
    if (entries.length === 0) return [];
    const lines = entries.map((commit) => {
      const scope = commit.scope === undefined ? '' : `**${commit.scope}:** `;
      const short = commit.hash.slice(0, 7);
      return `- ${scope}${commit.description} ([${short}](${REPOSITORY_URL}/commit/${commit.hash}))`;
    });
    return [`### ${title}\n\n${lines.join('\n')}`];
  }).join('\n\n');
}

export function cutChangelog(input: {
  readonly changelog: string;
  readonly version: string;
  readonly previousTag: string;
  readonly date: string;
  readonly commits: readonly ParsedCommit[];
}): { readonly changelog: string; readonly section: string } {
  const compareUrl = `${REPOSITORY_URL}/compare/${input.previousTag}...v${input.version}`;
  const heading = `## [${input.version}](${compareUrl}) - ${input.date}`;
  const unreleased = /^## Unreleased[ \t]*$/mu.exec(input.changelog);

  let before: string;
  let after: string;
  let curatedBody = '';

  if (unreleased !== null) {
    before = input.changelog.slice(0, unreleased.index).trimEnd();
    const headingEnd = input.changelog.indexOf('\n', unreleased.index);
    const bodyStart = headingEnd === -1 ? input.changelog.length : headingEnd + 1;
    const remaining = input.changelog.slice(bodyStart);
    const nextHeading = /^## /mu.exec(remaining);
    const bodyEnd = nextHeading === null ? remaining.length : nextHeading.index;
    curatedBody = remaining.slice(0, bodyEnd).trim();
    after = remaining.slice(bodyEnd).trim();
  } else {
    const title = /^# Changelog[ \t]*$/mu.exec(input.changelog);
    if (title === null) {
      before = '# Changelog';
      after = input.changelog.trim();
    } else {
      const titleEnd = input.changelog.indexOf('\n', title.index);
      before = (titleEnd === -1 ? input.changelog : input.changelog.slice(0, titleEnd)).trimEnd();
      after = (titleEnd === -1 ? '' : input.changelog.slice(titleEnd + 1)).trim();
    }
  }

  const body = curatedBody === '' ? renderChangelogBody(input.commits) : curatedBody;
  const section = body === '' ? heading : `${heading}\n\n${body}`;
  const changelog = [before, '## Unreleased', section, after].filter((part) => part !== '').join('\n\n');
  return { changelog: `${changelog}\n`, section };
}

export function setLockstepVersion(manifest: PackageManifest, version: string): PackageManifest {
  const updated: PackageManifest = { ...manifest, version };
  for (const section of DEPENDENCY_SECTIONS) {
    const value = manifest[section];
    if (!isRecord(value)) continue;
    const dependencies: Record<string, unknown> = { ...value };
    let changed = false;
    for (const name of Object.keys(dependencies)) {
      if (name.startsWith('@nejcm/surveysmith-')) {
        dependencies[name] = `^${version}`;
        changed = true;
      }
    }
    if (changed) updated[section] = dependencies;
  }
  return updated;
}

export function lockfileDiffViolations(diff: string, fromVersion: string, toVersion: string): string[] {
  const violations: string[] = [];
  let changedLines = 0;
  for (const line of diff.split('\n')) {
    if (
      line === '' ||
      line.startsWith('diff --git ') ||
      line.startsWith('index ') ||
      line.startsWith('--- ') ||
      line.startsWith('+++ ') ||
      line.startsWith('@@ ')
    ) {
      continue;
    }
    if (!line.startsWith('+') && !line.startsWith('-')) continue;
    changedLines += 1;
    const expected = line.startsWith('-') ? fromVersion : toVersion;
    const content = line.slice(1).trim();
    const versionMatch = /^"version": "([^"]+)",?$/u.exec(content);
    const rangeMatch = /^"@nejcm\/surveysmith-[a-z0-9-]+": "\^([^"]+)",?$/u.exec(content);
    if (versionMatch?.[1] === expected || rangeMatch?.[1] === expected) continue;
    violations.push(line);
  }
  if (changedLines === 0) violations.push('bun.lock did not change');
  return violations;
}

function git(args: readonly string[], rootDir: string): string {
  const result = Bun.spawnSync(['git', ...args], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    const stderr = result.stderr.toString().trim();
    const stdout = result.stdout.toString().trim();
    throw new Error(`git ${args.join(' ')} failed: ${stderr || stdout}`);
  }
  return result.stdout.toString().trim();
}

function latestTag(rootDir: string): string {
  const inside = Bun.spawnSync(['git', 'rev-parse', '--is-inside-work-tree'], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (inside.exitCode !== 0) {
    throw new Error(`git rev-parse failed: ${inside.stderr.toString().trim()}`);
  }
  const result = Bun.spawnSync(['git', 'describe', '--tags', '--abbrev=0', '--match', TAG_PATTERN], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    const stderr = result.stderr.toString().trim();
    if (stderr.includes('No names found') || stderr.includes('cannot describe')) {
      throw new Error(
        `No baseline v* tag found. Create the baseline tag first, for example: git tag -a v0.1.0 -m v0.1.0`,
      );
    }
    throw new Error(`git describe failed: ${stderr}`);
  }
  const tag = result.stdout.toString().trim();
  if (tag === '') {
    throw new Error(
      `No baseline v* tag found. Create the baseline tag first, for example: git tag -a v0.1.0 -m v0.1.0`,
    );
  }
  return tag;
}

function readCommitsSince(rootDir: string, tag: string): ParsedCommit[] {
  const log = git(
    ['log', '--no-merges', `${tag}..HEAD`, '--format=%H%x1f%s%x1f%b%x1e', '--', 'packages', 'schema'],
    rootDir,
  );
  return log
    .split('\x1e')
    .map((record) => record.trim())
    .filter((record) => record !== '')
    .flatMap((record) => {
      const [hash = '', subject = '', ...body] = record.split('\x1f');
      const parsed = parseCommit({ hash, subject, body: body.join('\x1f') });
      return parsed === undefined ? [] : [parsed];
    });
}

function tagExists(rootDir: string, tag: string): boolean {
  const result = Bun.spawnSync(['git', 'rev-parse', '--verify', '--quiet', `refs/tags/${tag}`], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return result.exitCode === 0;
}

function parseArgs(argv: readonly string[]): { dryRun: boolean; releaseAs: string | undefined } {
  let dryRun = false;
  let releaseAs: string | undefined;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? '';
    if (arg === '--') continue;
    if (arg === '--dry-run') {
      dryRun = true;
      continue;
    }
    if (arg === '--release-as') {
      const value = argv[index + 1];
      if (value === undefined || value.trim() === '') {
        throw new Error('--release-as requires a version');
      }
      releaseAs = value;
      index += 1;
      continue;
    }
    if (arg.startsWith('--release-as=')) {
      const value = arg.slice('--release-as='.length);
      if (value.trim() === '') throw new Error('--release-as requires a version');
      releaseAs = value;
      continue;
    }
    throw new Error(`Unknown argument: ${arg}`);
  }
  if (releaseAs === undefined) {
    const envValue = process.env.RELEASE_AS?.trim() ?? '';
    if (envValue !== '') releaseAs = envValue;
  }
  return { dryRun, releaseAs };
}

async function formatChangelog(rootDir: string): Promise<void> {
  const result = Bun.spawnSync(['bunx', 'oxfmt', 'CHANGELOG.md'], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    const output = `${result.stderr.toString()}${result.stdout.toString()}`.trim();
    throw new Error(`bunx oxfmt CHANGELOG.md failed${output === '' ? '' : `: ${output}`}`);
  }
}

function updateLockfile(rootDir: string): void {
  const result = Bun.spawnSync(['bun', 'install', '--lockfile-only'], {
    cwd: rootDir,
    stdout: 'pipe',
    stderr: 'pipe',
  });
  if (result.exitCode !== 0) {
    const output = `${result.stderr.toString()}${result.stdout.toString()}`.trim();
    throw new Error(`bun install --lockfile-only failed${output === '' ? '' : `: ${output}`}`);
  }
}

function lockfileDiff(rootDir: string): string {
  return git(['diff', '--no-ext-diff', '--no-color', '--unified=0', '--', 'bun.lock'], rootDir);
}

function ensureCleanWorktree(rootDir: string): void {
  const status = git(['status', '--porcelain', '--untracked-files=all'], rootDir);
  if (status !== '') {
    throw new Error(`Working tree must be clean before releasing:\n${status}`);
  }
}

async function writeManifests(rootDir: string, version: string): Promise<string[]> {
  const entries: { path: string; content: string }[] = [];
  for (const pkg of publishablePackages) {
    const manifest = await readPackageManifest(pkg, rootDir);
    const updated = setLockstepVersion(manifest, version);
    entries.push({
      path: join(rootDir, 'packages', pkg, 'package.json'),
      content: `${JSON.stringify(updated, null, 2)}\n`,
    });
  }
  for (const entry of entries) await writeFile(entry.path, entry.content);
  return publishablePackages.map((pkg) => `packages/${pkg}/package.json`);
}

async function readChangelogFile(rootDir: string): Promise<string> {
  try {
    return await readFile(join(rootDir, 'CHANGELOG.md'), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw error;
  }
}

async function appendGithubOutput(tag: string): Promise<void> {
  const file = process.env.GITHUB_OUTPUT;
  if (file === undefined || file === '') return;
  await appendFile(file, `tag=${tag}\n`);
}

async function release(rootDir: string): Promise<void> {
  const { dryRun, releaseAs: rawReleaseAs } = parseArgs(process.argv.slice(2));
  const tag = latestTag(rootDir);
  const currentVersion = await lockstepVersion(rootDir);
  if (tag !== `v${currentVersion}`) {
    throw new Error(
      `Latest tag ${tag} does not match lockstep version ${currentVersion} (expected v${currentVersion}); tag or bump all packages before releasing`,
    );
  }
  const commits = readCommitsSince(rootDir, tag);
  const releaseAs = rawReleaseAs === undefined ? undefined : validateReleaseAs(currentVersion, rawReleaseAs);

  let bump: Bump | undefined;
  let version: string;
  let label: string;
  if (releaseAs !== undefined) {
    version = releaseAs;
    label = 'release-as';
  } else {
    bump = bumpFor(commits, currentVersion);
    if (bump === undefined) {
      process.stdout.write(`No releasable commits since ${tag}.\n`);
      return;
    }
    version = nextVersion(currentVersion, bump);
    label = bump;
  }

  const nextTag = `v${version}`;
  if (tagExists(rootDir, nextTag)) {
    throw new Error(`Tag ${nextTag} already exists`);
  }

  const changelog = await readChangelogFile(rootDir);
  const cut = cutChangelog({
    changelog,
    version,
    previousTag: tag,
    date: new Date().toISOString().slice(0, 10),
    commits,
  });
  process.stdout.write(`${tag} -> ${nextTag} (${label})\n\n${cut.section}\n`);
  if (dryRun) return;
  ensureCleanWorktree(rootDir);

  const manifestPaths = await writeManifests(rootDir, version);
  await writeFile(join(rootDir, 'CHANGELOG.md'), cut.changelog);
  await formatChangelog(rootDir);
  updateLockfile(rootDir);
  const violations = lockfileDiffViolations(lockfileDiff(rootDir), currentVersion, version);
  if (violations.length > 0) {
    throw new Error(
      `bun.lock contains unexpected changes:\n${violations.map((violation) => `  ${violation}`).join('\n')}`,
    );
  }

  git(['add', '--', ...manifestPaths, 'bun.lock', 'CHANGELOG.md'], rootDir);
  git(['commit', '-m', `chore(release): ${nextTag}`], rootDir);
  git(['tag', '-a', nextTag, '-m', nextTag], rootDir);
  await appendGithubOutput(nextTag);
  process.stdout.write(`Released ${nextTag}\n`);
}

if (import.meta.main) {
  try {
    await release(process.cwd());
  } catch (error) {
    console.error(`release failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}

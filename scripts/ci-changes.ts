export type CiSelection = { e2e: boolean; example: boolean };

export const ciBrowsers = ['chromium', 'webkit'] as const;

// Per browser. Two browsers of 8 plus check and e2e-example stay under GitHub Free's 20 concurrent jobs.
const shardTotal = 8;

const runEverything: CiSelection = { e2e: true, example: true };

const neverE2e = [
  /^docs\//,
  /^\.claude\//,
  /^\.vscode\//,
  /^packages\/[^/]+\/test\//,
  /^scripts\/[^/]+\.test\.ts$/,
  /^(LICENSE|\.editorconfig|\.gitignore|\.gitmessage|\.oxfmtrc\.json|oxlint\.json|oxlint\.react\.json)$/,
];

const browserSuiteSkips = [
  ...neverE2e,
  /^packages\/(cli|server)\//,
  /^(?!site\/).*\.md$/,
  /^examples\/(?!sample-survey\/survey\.yaml$)/,
  /^e2e\/(example\.e2e\.ts|playwright\.example\.config\.ts)$/,
];

const exampleSkips = [
  ...neverE2e,
  /\.md$/,
  /^site\//,
  /^assets\//,
  /^fixtures\//,
  /^packages\/react\//,
  /^(llms\.txt|playwright\.config\.ts)$/,
  /^e2e\/(?!example\.e2e\.ts$|playwright\.example\.config\.ts$)/,
];

function needs(files: readonly string[], skips: readonly RegExp[]): boolean {
  return files.some((file) => !skips.some((skip) => skip.test(file)));
}

export function selectJobs(files: readonly string[]): CiSelection {
  if (files.length === 0) return runEverything;
  return { e2e: needs(files, browserSuiteSkips), example: needs(files, exampleSkips) };
}

export function playwrightFromLock(lock: string): string {
  const version = /"@playwright\/test": \["@playwright\/test@([^"]+)"/.exec(lock)?.[1];
  if (!version) throw new Error('bun.lock has no "@playwright/test" entry');
  return version;
}

function changedFiles(base: string, head: string): string[] | null {
  if (!base || /^0+$/.test(base)) return null;
  const diff = Bun.spawnSync(['git', 'diff', '--no-renames', '--name-only', '-z', base, head], { stderr: 'pipe' });
  if (diff.exitCode !== 0) {
    console.error(`git diff ${base} ${head} failed: ${diff.stderr.toString().trim()}`);
    return null;
  }
  return diff.stdout.toString().split('\0').filter(Boolean);
}

if (import.meta.main) {
  const [base = '', head = 'HEAD'] = process.argv.slice(2);
  const files = changedFiles(base, head);
  const selection = files === null ? runEverything : selectJobs(files);
  console.error(files === null ? 'no usable base: running everything' : `changed files:\n${files.join('\n')}`);
  console.log(`e2e=${selection.e2e}`);
  console.log(`example=${selection.example}`);
  console.log(`browsers=${JSON.stringify(ciBrowsers)}`);
  console.log(`shards=${JSON.stringify(Array.from({ length: shardTotal }, (_, index) => index + 1))}`);
  console.log(`shard_total=${shardTotal}`);
  console.log(`playwright=${playwrightFromLock(await Bun.file(new URL('../bun.lock', import.meta.url)).text())}`);
}

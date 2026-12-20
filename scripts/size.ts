import { join } from 'node:path';

export type SizeEntry = {
  name: string;
  entry: string;
  budgetBytes: number;
  external?: string[];
  target?: 'browser' | 'node';
  coreSourceRoot?: string;
};

type ConsumerBundleEntry = Omit<SizeEntry, 'budgetBytes'>;

export type SizeResult = {
  name: string;
  bytes: number;
  budgetBytes: number;
  ok: boolean;
};

type ConsumerBundleResult = {
  name: string;
  bytes: number;
};

const coreBudget = 10 * 1024;
// LP §4 excludes the agent subpath from the 10 KB browser budget; 14 KB leaves room for phase 8 types.
const coreAgentBudget = 14 * 1024;
// Adapter subpath is excluded from the 10 KB main-entry browser budget; 8 KB leaves room for shared adapter helpers.
const coreAdapterBudget = 8 * 1024;
const domBudget = 20 * 1024;
const reactBudget = 20 * 1024;
const serverBudget = 6 * 1024;
const cliBudget = 32 * 1024;

export function defaultEntries(rootDir = join(import.meta.dir, '..')): SizeEntry[] {
  return [
    {
      name: 'core',
      entry: join(rootDir, 'packages/core/src/index.ts'),
      budgetBytes: coreBudget,
    },
    {
      name: 'dom',
      entry: join(rootDir, 'packages/dom/src/index.ts'),
      budgetBytes: domBudget,
      external: ['@surveysmith/core', '@surveysmith/core/*'],
    },
    {
      name: 'react',
      entry: join(rootDir, 'packages/react/src/index.ts'),
      budgetBytes: reactBudget,
      external: ['@surveysmith/core', '@surveysmith/core/*', 'react', 'react/*'],
    },
    {
      name: 'server',
      entry: join(rootDir, 'packages/server/src/index.ts'),
      budgetBytes: serverBudget,
      external: ['@surveysmith/core', '@surveysmith/core/*'],
    },
    {
      name: 'cli',
      entry: join(rootDir, 'packages/cli/src/cli.ts'),
      budgetBytes: cliBudget,
      target: 'node',
      external: ['@surveysmith/core', '@surveysmith/core/*', 'ajv', 'yaml'],
    },
    coreAgentEntry(rootDir),
    {
      name: 'core/adapter',
      entry: join(rootDir, 'packages/core/src/adapter.ts'),
      budgetBytes: coreAdapterBudget,
    },
  ];
}

export function coreAgentEntry(rootDir = join(import.meta.dir, '..')): SizeEntry {
  return {
    name: 'core/agent',
    entry: join(rootDir, 'packages/core/src/agent.ts'),
    budgetBytes: coreAgentBudget,
  };
}

export function consumerBundleEntries(rootDir = join(import.meta.dir, '..')): ConsumerBundleEntry[] {
  return [
    {
      name: 'dom+core',
      entry: join(rootDir, 'packages/dom/src/index.ts'),
      coreSourceRoot: rootDir,
    },
    {
      name: 'react+core',
      entry: join(rootDir, 'packages/react/src/index.ts'),
      external: ['react', 'react/*'],
      coreSourceRoot: rootDir,
    },
  ];
}

export function coreSourceAliasPlugin(rootDir: string): Bun.BunPlugin {
  const subpaths: Record<string, string> = {
    '@surveysmith/core': join(rootDir, 'packages/core/src/index.ts'),
    '@surveysmith/core/validate': join(rootDir, 'packages/core/src/validate.ts'),
    '@surveysmith/core/agent': join(rootDir, 'packages/core/src/agent.ts'),
    '@surveysmith/core/adapter': join(rootDir, 'packages/core/src/adapter.ts'),
  };
  return {
    name: 'core-source-alias',
    setup(build) {
      build.onResolve({ filter: /^@surveysmith\/core(\/.*)?$/ }, (args) => {
        const resolved = subpaths[args.path];
        return resolved ? { path: resolved } : undefined;
      });
    },
  };
}

async function measureBytes(entry: ConsumerBundleEntry): Promise<number> {
  // write is supported at runtime but missing from the Bun 1.4.5 types.
  const options = {
    entrypoints: [entry.entry],
    format: 'esm' as const,
    target: entry.target ?? ('browser' as const),
    minify: true,
    write: false,
    external: entry.external ?? [],
    plugins: entry.coreSourceRoot ? [coreSourceAliasPlugin(entry.coreSourceRoot)] : [],
  };
  const build = await Bun.build(options);
  if (!build.success) {
    const details = build.logs.map((log) => log.message).join('\n');
    throw new Error(`size build failed for ${entry.name}: ${details}`);
  }
  const output = build.outputs[0];
  if (!output) throw new Error(`size build produced no output for ${entry.name}`);
  const code = new Uint8Array(await output.arrayBuffer());
  return Bun.gzipSync(code).byteLength;
}

export async function measure(entry: SizeEntry): Promise<SizeResult> {
  const bytes = await measureBytes(entry);
  return {
    name: entry.name,
    bytes,
    budgetBytes: entry.budgetBytes,
    ok: bytes <= entry.budgetBytes,
  };
}

export async function checkSize(entries: SizeEntry[]): Promise<{ ok: boolean; results: SizeResult[] }> {
  const results: SizeResult[] = [];
  for (const entry of entries) {
    results.push(await measure(entry));
  }
  return { ok: results.every((result) => result.ok), results };
}

export async function measureConsumerBundles(entries: ConsumerBundleEntry[]): Promise<ConsumerBundleResult[]> {
  const results: ConsumerBundleResult[] = [];
  for (const entry of entries) {
    results.push({ name: entry.name, bytes: await measureBytes(entry) });
  }
  return results;
}

if (import.meta.main) {
  const { ok, results } = await checkSize(defaultEntries());
  for (const result of results) {
    const size = (result.bytes / 1024).toFixed(2);
    const budget = (result.budgetBytes / 1024).toFixed(0);
    const headroom = ((result.budgetBytes - result.bytes) / 1024).toFixed(2);
    console.log(
      `${result.ok ? 'ok' : 'over'}: ${result.name} ${size} KB gzipped (budget ${budget} KB, headroom ${headroom} KB)`,
    );
  }
  for (const bundle of await measureConsumerBundles(consumerBundleEntries())) {
    const size = (bundle.bytes / 1024).toFixed(2);
    console.log(`info: ${bundle.name} ${size} KB gzipped (bundled with core, informational)`);
  }
  if (!ok) process.exit(1);
}

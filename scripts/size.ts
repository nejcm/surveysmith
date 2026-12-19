import { join } from 'node:path';

export type SizeEntry = {
  name: string;
  entry: string;
  budgetBytes: number;
  external?: string[];
  target?: 'browser' | 'node';
};

export type SizeResult = {
  name: string;
  bytes: number;
  budgetBytes: number;
  ok: boolean;
};

const coreBudget = 10 * 1024;
// LP §4 excludes the agent subpath from the 10 KB browser budget; 14 KB leaves room for phase 8 types.
const coreAgentBudget = 14 * 1024;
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
  ];
}

export function coreAgentEntry(rootDir = join(import.meta.dir, '..')): SizeEntry {
  return {
    name: 'core/agent',
    entry: join(rootDir, 'packages/core/src/agent.ts'),
    budgetBytes: coreAgentBudget,
  };
}

export async function measure(entry: SizeEntry): Promise<SizeResult> {
  // write is supported at runtime but missing from the Bun 1.4.5 types.
  const options = {
    entrypoints: [entry.entry],
    format: 'esm' as const,
    target: entry.target ?? ('browser' as const),
    minify: true,
    write: false,
    external: entry.external ?? [],
  };
  const build = await Bun.build(options);
  if (!build.success) {
    const details = build.logs.map((log) => log.message).join('\n');
    throw new Error(`size build failed for ${entry.name}: ${details}`);
  }
  const output = build.outputs[0];
  if (!output) throw new Error(`size build produced no output for ${entry.name}`);
  const code = new Uint8Array(await output.arrayBuffer());
  const bytes = Bun.gzipSync(code).byteLength;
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

if (import.meta.main) {
  const { ok, results } = await checkSize([...defaultEntries(), coreAgentEntry()]);
  for (const result of results) {
    const size = (result.bytes / 1024).toFixed(2);
    const budget = (result.budgetBytes / 1024).toFixed(0);
    const headroom = ((result.budgetBytes - result.bytes) / 1024).toFixed(2);
    console.log(
      `${result.ok ? 'ok' : 'over'}: ${result.name} ${size} KB gzipped (budget ${budget} KB, headroom ${headroom} KB)`,
    );
  }
  if (!ok) process.exit(1);
}

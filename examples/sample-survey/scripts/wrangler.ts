import { join } from 'node:path';

export const packageRoot = join(import.meta.dir, '..');
export const wranglerBin = join(packageRoot, 'node_modules/.bin/wrangler');

export type WranglerResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

export function runWranglerSync(args: readonly string[], options: { persistTo?: string } = {}): WranglerResult {
  const command = [wranglerBin, ...args];
  if (options.persistTo !== undefined) command.push('--persist-to', options.persistTo);
  const result = Bun.spawnSync({
    cmd: command,
    cwd: packageRoot,
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
  });
  return {
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
    exitCode: result.exitCode ?? 1,
  };
}

export function queryD1<T>(sql: string, options: { persistTo?: string } = {}): T[] {
  const result = runWranglerSync(['d1', 'execute', 'DB', '--local', '--json', '--command', sql], options);
  if (result.exitCode !== 0) {
    throw new Error(`wrangler d1 execute failed: ${result.stderr.trim() || result.stdout.trim()}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    throw new Error(`wrangler d1 execute did not return JSON: ${result.stdout.slice(0, 200)}`);
  }
  const entries = Array.isArray(parsed) ? parsed : [parsed];
  const first = entries[0];
  if (typeof first === 'object' && first !== null && Array.isArray((first as { results?: unknown }).results)) {
    return (first as { results: T[] }).results;
  }
  throw new Error('wrangler d1 execute returned no results array');
}

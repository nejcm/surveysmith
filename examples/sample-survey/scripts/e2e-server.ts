import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { buildAssets } from './build-assets';
import { packageRoot, runWranglerSync, wranglerBin } from './wrangler';

const port = process.env.E2E_EXAMPLE_PORT ?? '8788';
const stateDir = join(packageRoot, '.wrangler/e2e-state');

await buildAssets();
rmSync(stateDir, { recursive: true, force: true });
const migrated = runWranglerSync(['d1', 'migrations', 'apply', 'DB', '--local', '--force'], { persistTo: stateDir });
if (migrated.exitCode !== 0) {
  console.error(migrated.stderr || migrated.stdout);
  process.exit(migrated.exitCode);
}

const child = Bun.spawn({
  cmd: [
    wranglerBin,
    'dev',
    '--local',
    '--ip',
    '127.0.0.1',
    '--port',
    port,
    '--persist-to',
    stateDir,
    '--show-interactive-dev-session=false',
    '--var',
    'START_TOKEN_SECRET:e2e-local-start-token-secret',
    '--var',
    'TURNSTILE_SITE_KEY:1x00000000000000000000AA',
    '--var',
    'TURNSTILE_SECRET_KEY:1x0000000000000000000000000000000AA',
  ],
  cwd: packageRoot,
  stdin: 'ignore',
  stdout: 'inherit',
  stderr: 'inherit',
  env: { ...process.env, WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    child.kill(signal);
  });
}

const exitCode = await child.exited;
process.exit(exitCode ?? 1);

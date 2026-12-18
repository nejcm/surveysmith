import { cp, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const packageRoot = join(import.meta.dir, '..');
const repoRoot = join(packageRoot, '../..');
const publicDir = join(packageRoot, 'public');
const assetsDir = join(publicDir, 'assets');

export async function buildAssets(): Promise<void> {
  await rm(publicDir, { recursive: true, force: true });
  await mkdir(assetsDir, { recursive: true });
  const result = await Bun.build({
    entrypoints: [join(packageRoot, 'src/app.ts')],
    outdir: assetsDir,
    target: 'browser',
    format: 'esm',
    minify: true,
  });
  if (!result.success) {
    throw new Error(result.logs.map((log) => log.message).join('\n'));
  }
  await cp(join(repoRoot, 'packages/dom/dist/styles.css'), join(assetsDir, 'styles.css'));
}

if (import.meta.main) await buildAssets();

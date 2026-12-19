import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { packAll, readTarballFile, runCommand } from './pack';
import { validatePackageManifest } from './pack-manifest';
import { lockstepVersion, publishablePackages } from './release-check';

const root = join(import.meta.dir, '..');

async function main(): Promise<void> {
  const temp = await mkdtemp(join(tmpdir(), 'surveysmith-pack-check-'));
  try {
    const version = await lockstepVersion(root);
    const packed = await packAll(root, join(temp, 'tarballs'));
    const violations: string[] = [];

    for (const item of packed) {
      const packageViolations = validatePackageManifest(item.package, item.manifest, {
        version,
        files: item.files,
      });
      violations.push(...packageViolations);

      if (item.package === 'cli') {
        const cliEntry = item.files.find((file) => file.path === 'package/dist/cli.js');
        if (cliEntry?.mode !== undefined && (cliEntry.mode & 0o111) === 0) {
          violations.push('cli: packaged bin is not executable');
        }
        const content = await readTarballFile(item.tarballPath, 'package/dist/cli.js', root);
        if (!content.startsWith('#!/usr/bin/env node\n')) {
          violations.push('cli: packaged bin is missing the node shebang');
        }
      }
    }

    if (violations.length > 0) {
      throw new Error(`packed manifest check failed:\n${violations.map((violation) => `  ${violation}`).join('\n')}`);
    }

    const publint = join(root, 'node_modules', '.bin', 'publint');
    const attw = join(root, 'node_modules', '.bin', 'attw');
    for (const item of packed) {
      const publintResult = await runCommand([publint, '--strict', item.tarballPath], { cwd: root });
      if (!publintResult.stdout.includes('All good!')) {
        throw new Error(`publint failed for ${item.name}:\n${publintResult.stdout}${publintResult.stderr}`);
      }
      console.log(`ok: publint ${item.name}@${item.version}`);

      const attwArgs = [attw, item.tarballPath, '--profile', 'esm-only', '--no-emoji', '--no-color'];
      if (item.package === 'dom') {
        attwArgs.push('--exclude-entrypoints', './styles.css');
      }
      const attwResult = await runCommand(attwArgs, { cwd: root });
      console.log(
        `ok: attw ${item.name}@${item.version}${attwResult.stdout.includes('ignoring resolutions') ? ' (esm-only)' : ''}`,
      );
    }

    console.log(
      `ok: packed manifests for ${publishablePackages.length} packages at lockstep ${version}; publint and attw passed`,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

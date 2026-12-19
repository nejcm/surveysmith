import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { publishablePackages, type PublishablePackage } from './release-check';
import type { PackageManifest, PackedFileLike } from './pack-manifest';

export type RunResult = {
  stdout: string;
  stderr: string;
};

export async function runCommand(
  command: string[],
  options: { cwd: string; env?: Record<string, string | undefined> },
): Promise<RunResult> {
  const processHandle = Bun.spawn(command, {
    cwd: options.cwd,
    env: { ...process.env, ...options.env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(processHandle.stdout).text(),
    new Response(processHandle.stderr).text(),
    processHandle.exited,
  ]);
  if (exitCode !== 0) {
    throw new Error(`${command.join(' ')} failed in ${options.cwd} (exit ${exitCode})\n${stderr}${stdout}`.trimEnd());
  }
  return { stdout, stderr };
}

export type PackedTarball = {
  package: PublishablePackage;
  name: string;
  version: string;
  filename: string;
  tarballPath: string;
  manifest: PackageManifest;
  files: PackedFileLike[];
};

type NpmPackEntry = {
  name: string;
  version: string;
  filename: string;
  files: PackedFileLike[];
};

function parsePackOutput(stdout: string): NpmPackEntry {
  const parsed = JSON.parse(stdout) as Record<string, NpmPackEntry> | NpmPackEntry[];
  const entry = Array.isArray(parsed) ? parsed[0] : Object.values(parsed)[0];
  if (!entry || typeof entry.filename !== 'string') {
    throw new Error(`unexpected npm pack output:\n${stdout}`);
  }
  return entry;
}

export async function readTarballFile(tarballPath: string, path: string, cwd: string): Promise<string> {
  const { stdout } = await runCommand(['tar', '-xOzf', tarballPath, path], { cwd });
  return stdout;
}

export async function packAll(
  rootDir: string,
  outDir: string,
  packages: readonly PublishablePackage[] = publishablePackages,
): Promise<PackedTarball[]> {
  await mkdir(outDir, { recursive: true });
  const packed: PackedTarball[] = [];
  for (const pkg of packages) {
    const packageDir = join(rootDir, 'packages', pkg);
    const { stdout } = await runCommand(['npm', 'pack', '--json', '--pack-destination', outDir], {
      cwd: packageDir,
    });
    const entry = parsePackOutput(stdout);
    const tarballPath = join(outDir, entry.filename);
    const manifestPath = 'package/package.json';
    const manifest = JSON.parse(await readTarballFile(tarballPath, manifestPath, rootDir)) as PackageManifest;
    packed.push({
      package: pkg,
      name: entry.name,
      version: entry.version,
      filename: entry.filename,
      tarballPath,
      manifest,
      files: entry.files.map((file) => ({ ...file, path: `package/${file.path}` })),
    });
  }
  return packed;
}

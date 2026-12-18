import { copyFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');

const builds = [
  {
    package: 'core',
    entrypoints: ['src/index.ts', 'src/validate.ts', 'src/agent.ts'],
    target: 'browser' as const,
    external: [],
    splitting: true,
  },
  {
    package: 'dom',
    entrypoints: ['src/index.ts'],
    target: 'browser' as const,
    external: ['@surveysmith/core', '@surveysmith/core/*'],
    copy: ['src/styles.css'],
  },
  {
    package: 'react',
    entrypoints: ['src/index.ts'],
    target: 'browser' as const,
    external: ['@surveysmith/core', '@surveysmith/core/*', 'react'],
  },
  {
    package: 'server',
    entrypoints: ['src/index.ts'],
    target: 'node' as const,
    external: ['@surveysmith/core', '@surveysmith/core/*'],
  },
  {
    package: 'cli',
    entrypoints: ['src/index.ts', 'src/cli.ts'],
    target: 'node' as const,
    external: ['@surveysmith/core', '@surveysmith/core/*'],
  },
];

for (const build of builds) {
  const dir = join(root, 'packages', build.package);
  await rm(join(dir, 'dist'), { recursive: true, force: true });
  const result = await Bun.build({
    entrypoints: build.entrypoints.map((entry) => join(dir, entry)),
    outdir: join(dir, 'dist'),
    format: 'esm',
    target: build.target,
    external: build.external,
    splitting: 'splitting' in build ? build.splitting : false,
  });
  if (!result.success) {
    for (const log of result.logs) console.error(log.message);
    process.exit(1);
  }
  for (const source of build.copy ?? []) {
    const name = source.slice(source.lastIndexOf('/') + 1);
    await mkdir(join(dir, 'dist'), { recursive: true });
    await copyFile(join(dir, source), join(dir, 'dist', name));
  }
}

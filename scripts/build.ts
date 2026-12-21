import { chmod, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { assertSharedCoreSplit } from './core-split';

const root = join(import.meta.dir, '..');

const builds = [
  {
    package: 'core',
    entrypoints: ['src/index.ts', 'src/validate.ts', 'src/agent.ts', 'src/adapter.ts'],
    target: 'browser' as const,
    external: [],
    splitting: true,
  },
  {
    package: 'dom',
    entrypoints: ['src/index.ts'],
    target: 'browser' as const,
    external: ['@nejcm/surveysmith-core', '@nejcm/surveysmith-core/*'],
  },
  {
    package: 'react',
    entrypoints: ['src/index.ts'],
    target: 'browser' as const,
    external: ['@nejcm/surveysmith-core', '@nejcm/surveysmith-core/*', 'react', 'react/*'],
  },
  {
    package: 'server',
    entrypoints: ['src/index.ts'],
    target: 'node' as const,
    external: ['@nejcm/surveysmith-core', '@nejcm/surveysmith-core/*'],
  },
  {
    package: 'cli',
    entrypoints: ['src/cli.ts'],
    target: 'node' as const,
    external: ['@nejcm/surveysmith-core', '@nejcm/surveysmith-core/*', 'ajv', 'yaml'],
  },
];

for (const build of builds) {
  const dir = join(root, 'packages', build.package);
  await rm(join(dir, 'dist'), { recursive: true, force: true });
  await rm(join(dir, 'tsconfig.tsbuildinfo'), { force: true });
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
  if (build.package === 'core') {
    const [agentCode, indexCode] = await Promise.all([
      Bun.file(join(dir, 'dist/agent.js')).text(),
      Bun.file(join(dir, 'dist/index.js')).text(),
    ]);
    try {
      assertSharedCoreSplit(agentCode, indexCode);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  if (build.package === 'dom' || build.package === 'react') {
    for (const file of ['styles.css', 'themes/aurora.css']) {
      const destination = join(dir, 'dist', file);
      await mkdir(dirname(destination), { recursive: true });
      await copyFile(join(root, 'packages/dom/src', file), destination);
    }
  }
  if (build.package === 'cli') {
    for (const file of ['index.js', 'index.d.ts']) await writeFile(join(dir, 'dist', file), 'export {};\n');
    const cliPath = join(dir, 'dist/cli.js');
    const code = await readFile(cliPath, 'utf8');
    if (!code.startsWith('#!')) await writeFile(cliPath, `#!/usr/bin/env node\n${code}`);
    await chmod(cliPath, 0o755);
    await mkdir(join(dir, 'dist/schema'), { recursive: true });
    await copyFile(join(root, 'schema/v1.json'), join(dir, 'dist/schema/v1.json'));
  }
}

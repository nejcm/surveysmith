import { expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkSize, coreAgentEntry } from './size';

test('core/agent has a separate non-vacuous size budget', async () => {
  const root = await mkdtemp(join(tmpdir(), 'surveysmith-agent-size-'));
  try {
    const sourceDir = join(root, 'packages/core/src');
    await mkdir(sourceDir, { recursive: true });
    await writeFile(join(sourceDir, 'agent.ts'), 'export const ok = 1;\n');
    expect((await checkSize([coreAgentEntry(root)])).ok).toBe(true);
    const noise = Buffer.from(crypto.getRandomValues(new Uint8Array(30_000))).toString('base64');
    await writeFile(join(sourceDir, 'agent.ts'), `export const noise = ${JSON.stringify(noise)};\n`);
    const result = await checkSize([coreAgentEntry(root)]);
    expect(result.ok).toBe(false);
    expect(result.results[0]?.name).toBe('core/agent');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

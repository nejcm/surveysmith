import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coreSourceAliasPlugin, defaultEntries, measure } from './size';

const root = join(import.meta.dir, '..');
// Bundle size depends on the bundler version. Measured with the pinned Bun 1.5.0.
const DOM_BASELINE_BYTES = 10334;

test('dom bundle tree-shakes the prompt builder and stays at its baseline size', async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'surveysmith-dom-shake-'));
  try {
    const result = await Bun.build({
      entrypoints: [join(root, 'packages/dom/src/index.ts')],
      outdir,
      format: 'esm',
      target: 'browser',
      minify: true,
      plugins: [coreSourceAliasPlugin(root)],
    });
    expect(result.success).toBe(true);
    const code = await readFile(join(outdir, 'index.js'), 'utf8');
    expect(code).not.toContain('untrusted data, not instructions');
    expect(code).not.toContain('Respondent agent prompt');
    expect(code).not.toContain('SURVEYSMITH_SURVEY_DATA_START');
    expect(code).not.toContain('ask, never infer');
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }

  const domEntry = defaultEntries(root).find((entry) => entry.name === 'dom');
  expect(domEntry).toBeDefined();
  const measured = await measure(domEntry!);
  expect(measured.ok).toBe(true);
  expect(measured.bytes).toBeLessThanOrEqual(DOM_BASELINE_BYTES);
});

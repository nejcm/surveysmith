import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SV_CLASS } from '../src/index';

const base = readFileSync(join(import.meta.dir, '../src/styles.css'), 'utf8');
const aurora = readFileSync(join(import.meta.dir, '../src/themes/aurora.css'), 'utf8');

function tokens(css: string, dark: boolean) {
  const section = css.split('@media (prefers-color-scheme: dark)')[dark ? 1 : 0];
  const root = section?.match(/\.sv-root\s*\{([^}]*)\}/)?.[1] ?? '';
  return [...root.matchAll(/(--sv-[\w-]+)\s*:/g)].map((match) => match[1]).toSorted();
}

test('Aurora declares the full default token set and dark palette', () => {
  expect(tokens(aurora, false)).toHaveLength(26);
  expect(tokens(aurora, true)).toHaveLength(13);
  expect(tokens(aurora, false)).toEqual(tokens(base, false));
  expect(tokens(aurora, true)).toEqual(tokens(base, true));
});

test('Aurora is a self-contained theme layer using stable hooks', () => {
  expect(aurora).toStartWith('@layer sv.theme {');
  expect(aurora).toContain('@media (forced-colors: active)');
  expect(aurora).not.toMatch(/@import|url\s*\(|https?:/i);
  expect(aurora.match(/\{/g)?.length).toBe(aurora.match(/\}/g)?.length);

  const hooks = Object.values(SV_CLASS).map((name) => `.${name}`);
  for (const [rule] of aurora.matchAll(/[^{}]+(?=\{)/g)) {
    const group = rule.trim();
    if (group.startsWith('@media') || group === '@layer sv.theme') continue;
    for (const selector of group.split(',')) {
      const hook = selector
        .trim()
        .replace(
          /(:hover|:active|:disabled|:has\(:(checked|focus-visible)\)|::before| ?:focus-visible|\[aria-(disabled|invalid)='true'\])$/,
          '',
        );
      expect(hooks, selector).toContain(hook);
    }
  }
});

test('Aurora removes decorative elevation and uses system colors in forced colors', () => {
  const forced = aurora.split('@media (forced-colors: active)')[1] ?? '';
  for (const hook of ['.sv-root', '.sv-option', '.sv-text-input', '.sv-button', '.sv-error-summary']) {
    const reset = forced.split('}').find((rule) => rule.includes(hook) && rule.includes('box-shadow: none'));
    expect(reset, hook).toMatch(/background: (Canvas|ButtonFace);/);
  }
  expect(forced).toContain('outline-color: Highlight');
  expect(forced).toContain('border-color: GrayText');
});

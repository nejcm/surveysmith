import { beforeAll, expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { canonicalJson, hashDefinition } from '../packages/core/src/hash';
import { helpText } from '../packages/cli/src/help';

function run(...args: string[]) {
  const result = Bun.spawnSync(args);
  expect(result.exitCode, result.stdout.toString() + result.stderr.toString()).toBe(0);
  return result.stdout.toString().trim();
}

const cli = (...args: string[]) => run('bun', 'packages/cli/dist/cli.js', ...args);

const exceptions = [
  ['docs/library-plan.md', '', 'survey.yaml ─', 'architecture diagram'],
  ['docs/library-plan.md', '', 'Condition =', 'condition grammar'],
  ['docs/library-plan.md', '', '{ if?:', 'branch grammar'],
  ['docs/library-plan.md', '', '0 ─', 'dependency diagram'],
  ['docs/library-plan.md', 'ts', '// core\ncreateSurvey(def,', 'historical API pseudocode, not valid TypeScript'],
  ['docs/release.md', 'sh', 'bun run release:check', 'would recursively invoke the test suite and install packages'],
  ['docs/release.md', 'sh', 'bun run pack:smoke -- --offline', 'requires a populated package manager cache'],
  ['docs/release.md', 'sh', 'npm publish --provenance --access public', 'publishes packages to npm'],
] as const;

const exercises: Record<string, string> = {
  'README.md-2': 'ssr(Visit)',
  'site/react.md-1': 'ssr(Visit)',
  'docs/react.md-1': 'ssr(SurveyPage)',
  'docs/react.md-2': 'ssr(() => <CustomForm definition={sample} />)',
  'docs/react.md-3': 'if (!render({definition: sample})) throw Error("empty server render")',
  'docs/server.md-1': 'endpoint(sample,"example",async () => {})',
  'docs/server.md-3': 'await timing("example")',
  'docs/server.md-4': 'challenge("example")',
  'site/server.md-1': 'endpoint(async () => {})',
};

const harness = `
import sampleJson from './survey.json';
import type { SurveyDefinition as Definition } from '@surveysmith/core';
import { createElement as element, type ComponentType } from 'react';
import { renderToString as html } from 'react-dom/server';
const sample = sampleJson as Definition;
function ssr(View: ComponentType) {
  if (!html(element(View))) throw Error("empty server render");
}
`;

function blocks(path: string) {
  const found: { language: string; code: string }[] = [];
  Bun.markdown.render(readFileSync(path, 'utf8'), {
    code(code, info) {
      found.push({ language: info?.language ?? '', code: code.trim() });
      return '';
    },
  });
  return found;
}

beforeAll(() => {
  run('bun', 'run', 'site');
}, 30000);

test('Pages artifact preserves the schema and resolves relative links and fragments', async () => {
  const root = 'build/site';
  const schema = readFileSync(join(root, 'schema/v1.json'), 'utf8');
  expect(schema).toBe(readFileSync('schema/v1.json', 'utf8'));
  expect(JSON.parse(schema).$id).toBe('https://nejcm.github.io/surveysmith/schema/v1.json');
  expect(readFileSync(join(root, 'logo.png'))).toEqual(readFileSync('assets/surveysmith.png'));
  const pages = new Map<string, Set<string>>();
  const links = new Set<string>();
  const base = 'https://nejcm.github.io/surveysmith/';
  for (const file of [...new Bun.Glob('*.html').scanSync(root)].toSorted()) {
    const ids = new Set<string>();
    const html = readFileSync(join(root, file), 'utf8');
    for (const [, id] of html.matchAll(/\sid="([^"]+)"/g)) {
      expect(ids.has(id!), file + '#' + id).toBe(false);
      ids.add(id!);
    }
    pages.set(file, ids);
    expect(html, file).toContain('<link rel="icon" href="logo.png">');
    for (const [, href] of html.matchAll(/\s(?:href|src)="([^"]+)"/g)) links.add(new URL(href!, base + file).href);
  }
  for (const [, href] of readFileSync(join(root, 'llms.txt'), 'utf8').matchAll(/\]\(([^)]+)\)/g))
    links.add(new URL(href!, base).href);
  const sources = [...new Bun.Glob('*.md').scanSync('site')].toSorted();
  expect([...pages.keys()]).toEqual(sources.map((name) => name.replace('.md', '.html')));
  for (const source of sources) {
    const markdown = readFileSync(join('site', source), 'utf8');
    for (const [, target] of markdown.matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g)) {
      if (!target || target.includes('://')) continue;
      expect(await Bun.file(join('site', target)).exists(), source + ' → ' + target).toBe(true);
    }
  }
  for (const link of links) {
    const url = new URL(link);
    if (url.origin !== new URL(base).origin) continue;
    expect(link.startsWith(base), link).toBe(true);
    const file = url.pathname.slice('/surveysmith/'.length);
    expect(await Bun.file(join(root, file)).exists(), link).toBe(true);
    if (url.hash) expect(pages.get(file)?.has(decodeURIComponent(url.hash.slice(1))), link).toBe(true);
  }
});

const slug = (heading: string) =>
  heading
    .trim()
    .toLowerCase()
    .replace(/[^\w\- ]/g, '')
    .replaceAll(' ', '-');
const anchors = (path: string) =>
  new Set([...readFileSync(path, 'utf8').matchAll(/^#{1,6} (.+)$/gm)].map(([, heading]) => slug(heading!)));

test('repository markdown links resolve to files and headings', () => {
  const sources = [
    'AGENTS.md',
    'README.md',
    'llms.txt',
    'examples/sample-survey/README.md',
    ...new Bun.Glob('docs/*.md').scanSync('.'),
    ...new Bun.Glob('.claude/skills/**/*.md').scanSync('.'),
  ];
  for (const source of sources) {
    for (const [, target = '', fragment] of readFileSync(source, 'utf8').matchAll(/\]\(([^)#\s]*)(?:#([^)\s]+))?\)/g)) {
      if (target.includes('://') || target.startsWith('mailto:')) continue;
      const path = target ? join(dirname(source), target) : source;
      expect(existsSync(path), `${source} → ${target}`).toBe(true);
      if (fragment && path.endsWith('.md')) {
        expect(anchors(path).has(fragment), `${source} → ${target}#${fragment}`).toBe(true);
      }
    }
  }
});

test('documentation examples compile and run against the built packages', async () => {
  mkdirSync('site/build', { recursive: true });
  const dir = mkdtempSync('site/build/docs-');
  const file = (name: string, code: string) => {
    const path = join(dir, name);
    writeFileSync(path, code);
    return path;
  };
  try {
    const sample = join(dir, 'survey.json');
    copyFileSync('site/survey.json', sample);
    cli('validate', sample);
    const modules = [
      file(
        'custom.tsx',
        `${harness}
      import { TagSurvey } from '../../custom';
      if (!html(element(TagSurvey)).includes('data-sv-type="tag"')) throw Error('Missing tag renderer');
    `,
      ),
    ];

    const used = new Set<string>();
    const markdown = [...new Bun.Glob('{docs,site}/**/*.md').scanSync('.')].toSorted();
    for (const path of ['README.md', 'llms.txt', '.claude/skills/survey-setup/SKILL.md', ...markdown]) {
      const examples = blocks(path);
      for (const [i, { code, language }] of examples.entries()) {
        const key = path + '-' + (i + 1);
        const except = exceptions.find(
          ([source, lang, start]) => source === path && language === lang && code.startsWith(start),
        );
        if (except) {
          used.add(except[3]);
          if (language === 'sh') run('bash', '-n', file('release.sh', code));
          continue;
        }
        switch (language) {
          case 'ts':
          case 'tsx':
          case 'js': {
            const exercise = exercises[key];
            const worker =
              key === 'docs/server.md-7'
                ? 'interface D1Database { prepare(sql:string): {bind(...fields: unknown[]): {run(): Promise<unknown>}} }'
                : '';
            const source = file(
              key.replaceAll('/', '-').replace(/^\./, '') + '.' + language,
              [worker, code, exercise ? harness : '', exercise].join('\n'),
            );
            if (key === 'README.md-1') {
              await Bun.build({ entrypoints: [source], target: 'browser' });
            } else modules.push(source);
            break;
          }
          case 'json': {
            const parsed = JSON.parse(code);
            if (key === 'docs/spec.md-1' || key === 'docs/library-plan.md-5') {
              expect(parsed).toMatchObject({
                schemaVersion: 1,
                surveyId: expect.any(String),
                answers: expect.any(Object),
                meta: { outcome: 'complete' },
              });
              break;
            }
            if (key === 'docs/cli.md-3' || key === 'docs/library-plan.md-8') {
              const diagnostic = parsed.issues?.[0] ?? parsed;
              expect(diagnostic).toMatchObject({
                code: 'logic/unknown-question',
                severity: 'error',
                path: expect.any(String),
              });
              if (parsed.issues)
                expect(examples[1]?.code).toBe(
                  `${parsed.file}:${diagnostic.line}:${diagnostic.column} error ${diagnostic.code} ${diagnostic.message}\n  hint: ${diagnostic.hint}`,
                );
              break;
            }
            cli('validate', file('definition.json', code));
            if (key === 'docs/spec.md-2') {
              expect(canonicalJson(parsed, true)).toBe(examples[i + 1]!.code);
              expect(await hashDefinition(parsed)).toBe(examples[i + 2]!.code);
            }
            break;
          }
          case 'yaml':
          case 'yml':
            cli('validate', file('definition.yaml', code));
            break;
          case 'toml':
            expect(Bun.TOML.parse(code)).toMatchObject({ main: 'src/worker.ts' });
            break;
          case 'jsonl':
            expect(key).toBe('docs/spec.md-6');
            expect(examples[i - 1]?.language).toBe('yaml');
            expect(cli('export', file('spec-export.yaml', examples[i - 1]!.code), file('responses.jsonl', code))).toBe(
              examples[i + 1]!.code,
            );
            break;
          case 'csv':
          case 'text':
            expect(['docs/spec.md-3', 'docs/spec.md-4', 'docs/spec.md-7', 'docs/cli.md-2']).toContain(key);
            break;
          case 'sh':
            expect(key).toBe('docs/cli.md-1');
            expect(
              helpText()
                .split('\n\n')[0]
                ?.replace(/^Usage: |^ +/gm, ''),
            ).toBe(code);
            break;
          default:
            throw Error(`Unverified block ${key} (${language})`);
        }
      }
    }
    expect(used.size).toBe(exceptions.length);
    run('node_modules/.bin/tsc', '--noEmit', '-p', 'site');
    run('bun', file('run.mjs', modules.map((path) => 'await import("./' + basename(path) + '");').join('\n')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30000);

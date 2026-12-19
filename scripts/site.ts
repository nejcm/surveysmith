import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const out = 'build/site';
const pages = {
  index: 'Home',
  'quick-start': 'Quick start',
  config: 'Configuration',
  styling: 'Styling',
  react: 'React',
  server: 'Server and guards',
  authoring: 'Authoring with agents',
  custom: 'Custom types',
  schema: 'Schema',
};

await rm(out, { force: true, recursive: true });
await mkdir(join(out, 'schema'), { recursive: true });
await copyFile('schema/v1.json', join(out, 'schema/v1.json'));
await copyFile('packages/dom/dist/styles.css', join(out, 'styles.css'));
await copyFile('assets/surveysmith.png', join(out, 'logo.png'));
for (const file of ['site.css', 'survey.json', 'custom.tsx', 'demo.ts']) {
  await copyFile(join('site', file), join(out, file));
}
const links = (await readFile('llms.txt', 'utf8'))
  .replaceAll('](site/', '](')
  .replace(/\]\(([\w-]+)\.md\)/g, ']($1.html)')
  .replace('](README.html)', '](quick-start.html)')
  .replace(/\]\(((?:docs|examples|\.claude)\/[^)]+)\)/g, '](https://github.com/nejcm/surveysmith/blob/main/$1)');
await writeFile(join(out, 'llms.txt'), links);
await Bun.build({
  entrypoints: ['site/demo.ts', 'site/custom.tsx'],
  outdir: out,
  target: 'browser',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});

for (const [name, title] of Object.entries(pages)) {
  const nav = Object.entries(pages)
    .map(([slug, label]) => `<a href="${slug}.html"${name === slug ? ' aria-current="page"' : ''}>${label}</a>`)
    .join('\n');
  let source = (await readFile(`site/${name}.md`, 'utf8'))
    .replace(/\]\(([\w-]+)\.md/g, ']($1.html')
    .replaceAll('](../packages/dom/src/styles.css)', '](styles.css)')
    .replaceAll('](../schema/v1.json)', '](schema/v1.json)')
    .replaceAll('](../llms.txt)', '](llms.txt)');
  for (const [token, file] of source.matchAll(/^\[View source\]\(([\w.-]+)\)$/gm)) {
    if (!file) throw new Error(token);
    const code = await readFile(join('site', file), 'utf8');
    source = source.replace(token, () => token + '\n\n```' + file.split('.').pop() + '\n' + code.trimEnd() + '\n```');
  }
  const body = Bun.markdown.html(source, { headings: { ids: true } });
  const script = name === 'custom' ? 'custom' : body.includes('id="demo"') ? 'demo' : '';
  await writeFile(
    join(out, name + '.html'),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · surveysmith</title>
<link rel="icon" href="logo.png">
<link rel="stylesheet" href="site.css">
${script ? `<link rel="stylesheet" href="styles.css"><script type="module" src="${script}.js"></script>` : ''}
</head>
<body${name === 'index' ? ' class="home"' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header><a href="index.html"><img src="logo.png" alt="" width="40" height="40">surveysmith</a><span>Docs / v1</span></header>
<nav aria-label="Documentation">${nav}</nav>
<main id="main">${body}</main>
</body>
</html>\n`,
  );
}

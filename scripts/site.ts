import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const out = 'build/site';
const siteUrl = 'https://nejcm.github.io/surveysmith/';
const imageUrl = `${siteUrl}logo.png`;

const pages: Record<string, { label: string; title: string; description: string }> = {
  index: {
    label: 'Home',
    title: 'surveysmith — Accessible, schema-validated YAML and JSON surveys',
    description:
      'Modular, accessible, schema-validated surveys defined in YAML or JSON, with a DOM adapter for plain JavaScript, React 19 package, headless core, Fetch server handler and CLI.',
  },
  'quick-start': {
    label: 'Quick start',
    title: 'Quick start · surveysmith',
    description:
      'Install surveysmith from npm, mount an accessible DOM form, persist drafts on reload, and compile YAML survey definitions with the CLI.',
  },
  config: {
    label: 'Configuration',
    title: 'Configuration · surveysmith',
    description:
      'Reference for surveysmith schemaVersion 1 definitions: all 15 question types, visibleIf conditions, section jumps, pagination, hidden fields and endings.',
  },
  styling: {
    label: 'Styling',
    title: 'Styling · surveysmith',
    description:
      'Customize surveysmith forms with CSS variables, the default and Aurora themes, cascade layers, stable selectors or unstyled mode.',
  },
  react: {
    label: 'React',
    title: 'React · surveysmith',
    description:
      'Use the surveysmith React 19 Survey component and useSurvey hook with SSR, hydration, draft persistence and custom question renderers.',
  },
  server: {
    label: 'Server and guards',
    title: 'Server and guards · surveysmith',
    description:
      'Revalidate survey submissions on the server with the Fetch-standard handler and honeypot, minTime, rateLimit, submissionLimit and Turnstile guards.',
  },
  authoring: {
    label: 'Authoring with agents',
    title: 'Authoring with agents · surveysmith',
    description:
      'Author, validate, lint and test YAML surveys with coding agents using llms.txt, the CLI loop and respondent prefill prompts.',
  },
  custom: {
    label: 'Custom types',
    title: 'Custom types · surveysmith',
    description:
      'Extend surveysmith with custom question validators via defineQuestionType and matching DOM and React renderers.',
  },
  schema: {
    label: 'Schema',
    title: 'Schema · surveysmith',
    description: 'Download and configure the surveysmith v1 JSON Schema for YAML 1.2 and JSON survey definitions.',
  },
};

const escapeHtml = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const pageHref = (slug: string) => (slug === 'index' ? './' : `${slug}.html`);
const pageUrl = (slug: string) => (slug === 'index' ? siteUrl : `${siteUrl}${slug}.html`);

const homeJsonLd = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareSourceCode',
  name: 'surveysmith',
  description: pages.index!.description,
  url: siteUrl,
  codeRepository: 'https://github.com/nejcm/surveysmith',
  programmingLanguage: 'TypeScript',
  runtimePlatform: 'Node.js, Bun, Browser',
});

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
  .replace(/\]\(index\.md(#[^)]*)?\)/g, '](./$1)')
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

for (const [name, page] of Object.entries(pages)) {
  const nav = Object.entries(pages)
    .map(
      ([slug, { label }]) => `<a href="${pageHref(slug)}"${name === slug ? ' aria-current="page"' : ''}>${label}</a>`,
    )
    .join('\n');
  let source = (await readFile(`site/${name}.md`, 'utf8'))
    .replace(/\]\(index\.md(#[^)]*)?\)/g, '](./$1)')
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
  const canonical = pageUrl(name);
  const title = escapeHtml(page.title);
  const description = escapeHtml(page.description);
  const structured = name === 'index' ? `\n<script type="application/ld+json">${homeJsonLd}</script>` : '';
  await writeFile(
    join(out, name + '.html'),
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="surveysmith">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${imageUrl}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${description}">
<meta name="twitter:image" content="${imageUrl}">
<link rel="icon" href="logo.png">
<link rel="stylesheet" href="site.css">
${script ? `<link rel="stylesheet" href="styles.css"><script type="module" src="${script}.js"></script>` : ''}${structured}
</head>
<body${name === 'index' ? ' class="home"' : ''}>
<a class="skip" href="#main">Skip to content</a>
<header><a href="./"><img src="logo.png" alt="" width="40" height="40">surveysmith</a><span>Docs / v1</span></header>
<nav aria-label="Documentation">${nav}</nav>
<main id="main">${body}</main>
</body>
</html>\n`,
  );
}

const sitemapEntries = Object.keys(pages)
  .map((slug) => `  <url><loc>${pageUrl(slug)}</loc></url>`)
  .join('\n');
await writeFile(
  join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemapEntries}\n</urlset>\n`,
);
await writeFile(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteUrl}sitemap.xml\n`);

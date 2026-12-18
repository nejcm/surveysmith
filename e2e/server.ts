import { join, resolve, sep } from 'node:path';

const root = resolve(import.meta.dir, '..');
const port = Number(process.env.E2E_PORT ?? 4173);
const hostname = '127.0.0.1';

const contentTypes: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.yaml': 'text/yaml; charset=utf-8',
  '.yml': 'text/yaml; charset=utf-8',
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function withinRoot(path: string): boolean {
  return path === root || path.startsWith(`${root}${sep}`);
}

Bun.serve({
  port,
  hostname,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/') {
      return Response.redirect(new URL('/packages/dom/demo/', url).toString(), 302);
    }
    if (url.pathname === '/__definition') {
      const requested = url.searchParams.get('path');
      if (requested === null) return jsonResponse({ error: 'missing path' }, 400);
      const filePath = resolve(root, requested);
      if (!withinRoot(filePath)) return jsonResponse({ error: 'forbidden' }, 403);
      const file = Bun.file(filePath);
      if (!(await file.exists())) return jsonResponse({ error: 'not found' }, 404);
      try {
        const text = await file.text();
        const parsed = filePath.endsWith('.json') ? JSON.parse(text) : Bun.YAML.parse(text);
        return jsonResponse(parsed);
      } catch (error) {
        return jsonResponse({ error: error instanceof Error ? error.message : String(error) }, 400);
      }
    }
    const pathname = decodeURIComponent(url.pathname);
    let filePath = resolve(root, `.${pathname}`);
    if (!withinRoot(filePath)) return new Response('Not found', { status: 404 });
    if (pathname.endsWith('/')) filePath = join(filePath, 'index.html');
    const file = Bun.file(filePath);
    if (!(await file.exists())) return new Response('Not found', { status: 404 });
    const extension = filePath.includes('.') ? filePath.slice(filePath.lastIndexOf('.')) : '';
    return new Response(file, {
      headers: { 'content-type': contentTypes[extension] ?? 'application/octet-stream' },
    });
  },
});

console.log(`e2e server listening on http://${hostname}:${port}`);

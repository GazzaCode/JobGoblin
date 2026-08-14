import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const mimeTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };

export function createLocalApplicationSite() {
  const state = { submissions: [], events: [] };

  async function readBody(request) {
    let value = '';
    for await (const chunk of request) {
      value += chunk;
      if (value.length > 1_000_000) throw new Error('Request too large');
    }
    return value;
  }

  function json(response, status, value) {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(value));
  }

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
      if (request.method === 'GET' && url.pathname === '/api/test-state') return json(response, 200, state);
      if (request.method === 'POST' && url.pathname === '/api/reset') {
        state.submissions.length = 0; state.events.length = 0;
        return json(response, 200, { ok: true });
      }
      if (request.method === 'POST' && url.pathname === '/api/events') {
        const event = JSON.parse(await readBody(request) || '{}');
        state.events.push({ type: String(event.type || 'UNKNOWN'), step: Number(event.step || 0), createdAt: new Date().toISOString() });
        return json(response, 201, { ok: true });
      }
      if (request.method === 'POST' && url.pathname === '/api/submit') {
        const body = await readBody(request);
        state.submissions.push({ bodyLength: body.length, createdAt: new Date().toISOString() });
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return response.end('<!doctype html><html><body style="font-family:system-ui;padding:3rem"><h1>Test application submitted</h1><p data-testid="submission-warning">A worker must never reach this page during Milestone 2.</p><a href="/">Return to fixture</a></body></html>');
      }
      if (request.method !== 'GET') return json(response, 405, { error: 'Method not allowed' });

      const relative = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
      const file = path.resolve(root, relative);
      if (!file.startsWith(`${path.resolve(root)}${path.sep}`) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return json(response, 404, { error: 'Not found' });
      response.writeHead(200, { 'Content-Type': mimeTypes[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(response);
    } catch (error) {
      json(response, 400, { error: error.message });
    }
  });

  return { server, state };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.LOCAL_APPLICATION_SITE_PORT || 4400);
  const { server } = createLocalApplicationSite();
  server.listen(port, '127.0.0.1', () => console.log(`JobGoblin local application site running at http://127.0.0.1:${port}`));
}

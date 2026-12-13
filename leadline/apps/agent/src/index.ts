import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { AGENT_PORT, type RunEvent } from '@leadline/core';
import { UserError, type Ctx, type Params, type Tool } from './util';
import { ping, ports, trace } from './tools/reach';
import { discover, lanscan, netinfo, vendor, wol } from './tools/network';
import { dnsLookup, resolvers, whois } from './tools/names';
import { cert, http as httpTool, mail, sessions, socket, spider } from './tools/inspect';

const TOOLS: Record<string, Tool> = {
  netinfo, lanscan, discover, wol, vendor, ping, trace, ports, dns: dnsLookup, resolvers, whois, cert, http: httpTool, spider, mail, socket,
};

const PORT = Number(process.env.LEADLINE_PORT ?? AGENT_PORT);
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist');
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain', '.webmanifest': 'application/manifest+json',
};

/**
 * The agent can scan and connect on the person's behalf, so only pages served from this
 * machine may drive it. Checking Host blocks DNS rebinding; checking Origin blocks other sites.
 */
function trusted(req: http.IncomingMessage): boolean {
  if (!LOCAL.test(req.headers.host ?? '')) return false;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return LOCAL.test(new URL(origin).host);
  } catch {
    return false;
  }
}

function readJson(req: http.IncomingMessage): Promise<Params> {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', (c) => {
      body += c;
      if (body.length > 65536) reject(new UserError('Request too large.'));
    });
    req.on('end', () => {
      try {
        const v = body ? JSON.parse(body) : {};
        resolve(v && typeof v === 'object' ? v : {});
      } catch {
        reject(new UserError('Request body is not JSON.'));
      }
    });
    req.on('error', reject);
  });
}

const json = (res: http.ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
};

async function runTool(tool: Tool, req: http.IncomingMessage, res: http.ServerResponse) {
  const params = await readJson(req);
  res.writeHead(200, { 'content-type': 'application/x-ndjson', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  const emit = (e: RunEvent) => void (!res.writableEnded && res.write(`${JSON.stringify(e)}\n`));
  const ctx: Ctx = {
    signal: abort.signal,
    emit,
    row: (id, data) => emit({ t: 'row', id: String(id), data }),
    meta: (data) => emit({ t: 'meta', data }),
    note: (text) => emit({ t: 'note', text }),
    progress: (done, total) => emit({ t: 'progress', done, total }),
  };
  try {
    emit({ t: 'done', summary: await tool(params, ctx) });
  } catch (e) {
    if (!abort.signal.aborted) {
      if (!(e instanceof UserError)) console.error(e);
      emit({ t: 'error', message: e instanceof UserError ? e.message : `The agent hit an unexpected error: ${(e as Error).message}` });
    }
  }
  res.end();
}

function serveStatic(url: URL, res: http.ServerResponse) {
  let file = path.join(WEB, decodeURIComponent(url.pathname));
  if (!file.startsWith(WEB)) return json(res, 403, { error: 'Forbidden' });
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(WEB, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    return res.end('Leadline agent is running. The web app is not built yet: run "pnpm build", or use "pnpm dev" and open http://localhost:5173.\n');
  }
  const immutable = url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/');
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (!trusted(req)) return json(res, 403, { error: 'Leadline only answers pages served from this machine.' });
    if (!url.pathname.startsWith('/api/')) return req.method === 'GET' ? serveStatic(url, res) : json(res, 405, { error: 'Method not allowed' });
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, hostname: os.hostname(), platform: process.platform });
    if (req.method !== 'POST' || !(req.headers['content-type'] ?? '').includes('application/json')) return json(res, 405, { error: 'Send JSON with POST.' });
    const run = /^\/api\/run\/([a-z]+)$/.exec(url.pathname);
    if (run && TOOLS[run[1]!]) return await runTool(TOOLS[run[1]!]!, req, res);
    const send = /^\/api\/socket\/([0-9a-f-]{36})\/send$/.exec(url.pathname);
    if (send) {
      const sock = sessions.get(send[1]!);
      if (!sock) return json(res, 410, { error: 'That connection has closed. Connect again.' });
      const body = await readJson(req);
      sock.write(String(body.data ?? ''));
      return json(res, 200, { ok: true });
    }
    json(res, 404, { error: 'No such instrument.' });
  } catch (e) {
    if (!res.headersSent) json(res, e instanceof UserError ? 400 : 500, { error: (e as Error).message });
    else res.end();
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Leadline agent listening on http://127.0.0.1:${PORT}`);
});

// The hub: one local HTTP server for every project and session. It serves the UI,
// watches each project's event log, and streams new events to browsers over SSE.

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { reduce, progress, activeTicket, buildOrder, columnOf } from '../shared/reducer.js';
import { buildStory, storyToMarkdown } from '../shared/story.js';
import { parseLines } from './store.js';
import { health } from './hub-client.js';
import { isTrustedRequest, newToken, hasToken } from './guard.js';
import { createRunManager } from './run-manager.js';
import { DEFAULT_PORT, EVENTS_FILE, PKG_ROOT, STORE_DIR, VERSION, ensureHome, home, hubInfoFile, projectId, readHubInfo } from './paths.js';

const STATIC_ROOTS = { '/ui/': path.join(PKG_ROOT, 'ui'), '/shared/': path.join(PKG_ROOT, 'shared') };
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.woff2': 'font/woff2',
};

export async function startHub({ port = Number(process.env.DEVSTORY_PORT) || DEFAULT_PORT, idleMinutes = 30, persistent = false, log = console.error, runDeps } = {}) {
  ensureHome();
  const projects = new Map(); // id -> entry
  const registryFile = path.join(home(), 'registry.json');
  let lastActivity = Date.now();
  const token = newToken(); // run endpoints require it; only pages served by this hub can read it

  // ---------- projects & watching ----------

  function addProject(root) {
    root = path.resolve(root);
    const id = projectId(root);
    if (projects.has(id)) return projects.get(id);
    const entry = {
      id, root,
      file: path.join(root, STORE_DIR, EVENTS_FILE),
      events: [], offset: 0, head: null, clients: new Set(), watcher: null, cache: null,
    };
    projects.set(id, entry);
    refresh(entry);
    watch(entry);
    return entry;
  }

  function watch(entry) {
    try {
      entry.watcher = fs.watch(path.dirname(entry.file), (_, name) => {
        if (!name || name === EVENTS_FILE) refresh(entry);
      });
      entry.watcher.on('error', () => {});
    } catch {
      /* directory missing; the poll loop still covers it */
    }
  }

  function refresh(entry) {
    let size;
    try {
      size = fs.statSync(entry.file).size;
    } catch {
      return;
    }
    const fd = fs.openSync(entry.file, 'r');
    try {
      // The log was replaced (e.g. the demo re-seeded) if it shrank or its first line changed. The first line is
      // project.init with a unique id, so a new file larger than the old one is still caught. Start over.
      if (entry.offset && (size < entry.offset || !sameHead(fd, entry.head))) {
        entry.events = [];
        entry.offset = 0;
        entry.head = null;
        entry.cache = null;
        broadcast(entry, 'reset', {});
      }
      if (size === entry.offset) return;
      const buf = Buffer.alloc(size - entry.offset);
      fs.readSync(fd, buf, 0, buf.length, entry.offset);
      const end = buf.lastIndexOf(0x0a);
      if (end < 0) return; // no complete line yet
      const fresh = parseLines(buf.subarray(0, end + 1).toString('utf8'));
      if (!entry.offset) entry.head = Buffer.from(buf.subarray(0, buf.indexOf(0x0a) + 1));
      entry.offset += end + 1;
      if (!fresh.length) return;
      const from = entry.events.length;
      entry.events.push(...fresh);
      entry.cache = null;
      lastActivity = Date.now();
      broadcast(entry, 'append', { from, events: fresh });
    } finally {
      fs.closeSync(fd);
    }
  }

  function sameHead(fd, head) {
    if (!head) return true;
    const buf = Buffer.alloc(head.length);
    fs.readSync(fd, buf, 0, buf.length, 0);
    return buf.equals(head);
  }

  function stateOf(entry) {
    if (!entry.cache) entry.cache = reduce(entry.events);
    return entry.cache;
  }

  function broadcast(entry, event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of entry.clients) res.write(payload);
  }

  function loadRegistry() {
    try {
      return JSON.parse(fs.readFileSync(registryFile, 'utf8')).projects || [];
    } catch {
      return [];
    }
  }

  function saveRegistry() {
    const list = [...projects.values()].map((e) => ({ root: e.root, name: stateOf(e).project?.name || path.basename(e.root), lastSeen: stateOf(e).lastTs }));
    fs.writeFileSync(registryFile, JSON.stringify({ projects: list }, null, 2));
  }

  // `devstory run` started from the board: one per project, output streamed as SSE 'run' events.
  const runs = createRunManager({ broadcast, ...(runDeps ? { deps: runDeps } : {}) });

  for (const p of loadRegistry()) if (p.root && fs.existsSync(path.join(p.root, STORE_DIR, EVENTS_FILE))) addProject(p.root);

  function summary(entry) {
    const s = stateOf(entry);
    const a = activeTicket(s);
    return {
      id: entry.id,
      root: entry.root,
      name: s.project?.name || path.basename(entry.root),
      prefix: s.project?.prefix,
      progress: progress(s),
      plans: s.planOrder.length,
      active: a ? { id: a.id, title: a.title } : null,
      lastTs: s.lastTs,
      goal: s.planOrder.length ? s.plans[s.planOrder[s.planOrder.length - 1]].goal : '',
      // one entry per step in build order: the home page draws the project's build orb from it
      steps: buildOrder(s).map((id) => s.tickets[id]).filter((t) => t.status !== 'cancelled').map((t) => columnOf(s, t)),
      skills: Object.values(s.learner.skills).map((x) => ({ name: x.name, level: x.level })),
    };
  }

  // ---------- http ----------

  const send = (res, status, body, type = 'text/plain; charset=utf-8', extra = {}) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', ...extra });
    res.end(body);
  };
  const json = (res, body, status = 200) => send(res, status, JSON.stringify(body), 'application/json');

  async function readJson(req) {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 64 * 1024) throw new Error('body too large');
    }
    return raw ? JSON.parse(raw) : {};
  }

  function serveFile(res, file) {
    fs.readFile(file, (err, data) => {
      if (err) return send(res, 404, 'Not found');
      send(res, 200, data, TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
    });
  }

  let actualPort = port;
  const allowedHost = (host) => {
    const h = String(host || '').toLowerCase();
    return [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`, `[::1]:${actualPort}`].includes(h);
  };

  const server = http.createServer(async (req, res) => {
    try {
      // Only answer requests addressed to us by a local name (blocks DNS-rebinding pages).
      if (!allowedHost(req.headers.host)) return send(res, 403, 'Forbidden');
      const url = new URL(req.url, 'http://local');
      const p = url.pathname;
      lastActivity = Date.now();

      if (req.method === 'POST') {
        // JSON-only POSTs force a CORS preflight, which we never grant, so other origins can't call these.
        if (!String(req.headers['content-type'] || '').startsWith('application/json')) return send(res, 415, 'JSON only');
        const trusted = isTrustedRequest(req.headers, actualPort);
        if (!trusted.ok) return send(res, 403, trusted.reason);
        // Anything that launches agents spends money: it needs the token as well.
        if (/^\/api\/projects\/[^/]+\/run\//.test(p) && !hasToken(req.headers, token)) return send(res, 403, 'missing or wrong X-Devstory-Token');
        const body = await readJson(req);
        if (p === '/api/heartbeat') return json(res, { ok: true });
        if (p === '/api/projects/register') {
          if (!body.root || !fs.existsSync(path.join(body.root, STORE_DIR, EVENTS_FILE))) return json(res, { error: 'no devstory log there' }, 400);
          const entry = addProject(body.root);
          saveRegistry();
          return json(res, { id: entry.id });
        }
        const forget = p.match(/^\/api\/projects\/([a-f0-9]{10})\/forget$/);
        if (forget && projects.has(forget[1])) {
          const entry = projects.get(forget[1]);
          entry.watcher?.close();
          for (const c of entry.clients) c.end();
          projects.delete(forget[1]);
          saveRegistry();
          return json(res, { ok: true });
        }
        const run = p.match(/^\/api\/projects\/([a-f0-9]{10})\/run\/(preview|start|stop)$/);
        if (run) {
          const entry = projects.get(run[1]);
          if (!entry) return json(res, { error: 'unknown project' }, 404);
          try {
            if (run[2] === 'preview') return json(res, await runs.preview(entry, body));
            if (run[2] === 'start') return json(res, await runs.start(entry, body));
            return json(res, runs.stop(entry));
          } catch (err) {
            if (err.status) return json(res, { error: err.message }, err.status); // RunError: the user can fix it
            throw err;
          }
        }
        if (p === '/api/shutdown') {
          json(res, { ok: true });
          setTimeout(() => shutdown('asked to shut down'), 50);
          return;
        }
        return send(res, 404, 'Not found');
      }

      if (req.method !== 'GET') return send(res, 405, 'Method not allowed');

      if (p === '/api/session') {
        // No CORS headers: another site can make this request but can never read the answer.
        const trusted = isTrustedRequest(req.headers, actualPort);
        if (!trusted.ok) return send(res, 403, trusted.reason);
        return json(res, { token });
      }
      if (p === '/api/health') return json(res, { app: 'devstory', version: VERSION, pid: process.pid, port: actualPort, projects: projects.size });
      if (p === '/api/agents') {
        // The scoreboard needs tiers and prices. Read fresh, so edits to agents.json show on reload.
        const { loadProfiles } = await import('./agent-profiles.js');
        const r = loadProfiles();
        return json(res, { profiles: r.profiles.map(({ id, cli, vendor, model, tier, cost, clients, experimental }) => ({ id, cli, vendor, model, tier, cost, clients, experimental })) });
      }
      if (p === '/api/projects') {
        const list = [...projects.values()].map(summary).sort((a, b) => String(b.lastTs).localeCompare(String(a.lastTs)));
        return json(res, list);
      }

      const m = p.match(/^\/api\/projects\/([a-f0-9]{10})\/(events|stream|story\.md|run)$/);
      if (m) {
        const entry = projects.get(m[1]);
        if (!entry) return json(res, { error: 'unknown project' }, 404);
        refresh(entry);
        if (m[2] === 'events') return json(res, { id: entry.id, root: entry.root, events: entry.events });
        if (m[2] === 'run') return json(res, runs.status(entry));
        if (m[2] === 'story.md') {
          const md = storyToMarkdown(buildStory(stateOf(entry)));
          const name = (stateOf(entry).project?.name || 'project').replace(/[^\w.-]+/g, '-');
          return send(res, 200, md, 'text/markdown; charset=utf-8', { 'Content-Disposition': `inline; filename="${name}-story.md"` });
        }
        // SSE stream
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.write('retry: 2000\n\n');
        const from = Math.max(0, Number(url.searchParams.get('from')) || 0);
        if (from < entry.events.length) res.write(`event: append\ndata: ${JSON.stringify({ from, events: entry.events.slice(from) })}\n\n`);
        // A board opened mid-run catches up: current state plus the buffered output.
        res.write(`event: run\ndata: ${JSON.stringify({ kind: 'snapshot', ...runs.status(entry) })}\n\n`);
        entry.clients.add(res);
        req.on('close', () => entry.clients.delete(res));
        return;
      }

      for (const [prefix, dir] of Object.entries(STATIC_ROOTS)) {
        if (!p.startsWith(prefix)) continue;
        const file = path.resolve(dir, decodeURIComponent(p.slice(prefix.length)));
        if (!file.startsWith(dir + path.sep)) return send(res, 403, 'Forbidden');
        return serveFile(res, file);
      }
      if (p === '/favicon.ico') return serveFile(res, path.join(PKG_ROOT, 'ui', 'favicon.svg'));
      if (p === '/' || p.startsWith('/p/')) return serveFile(res, path.join(PKG_ROOT, 'ui', 'index.html'));
      return send(res, 404, 'Not found');
    } catch (err) {
      log(`[hub] ${req.method} ${req.url}: ${err.stack || err}`);
      if (!res.headersSent) send(res, 500, 'Internal error');
    }
  });

  // ---------- listen (with fallback ports) ----------

  const listen = (p) =>
    new Promise((resolve, reject) => {
      const onError = (err) => {
        server.off('listening', onListening);
        reject(err);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(server.address().port);
      };
      server.once('error', onError);
      server.once('listening', onListening);
      server.listen(p, '127.0.0.1');
    });

  let bound = null;
  for (let i = 0; i < 10 && bound === null; i++) {
    const candidate = port === 0 ? 0 : port + i;
    try {
      bound = await listen(candidate);
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
      if (await health(candidate)) {
        log(`[hub] another devstory hub already runs on ${candidate}; exiting`);
        return null;
      }
    }
  }
  if (bound === null) throw new Error(`no free port in ${port}-${port + 9}`);
  actualPort = bound;
  fs.writeFileSync(hubInfoFile(), JSON.stringify({ port: bound, pid: process.pid, version: VERSION, startedAt: new Date().toISOString() }, null, 2));
  log(`[hub] devstory ${VERSION} listening on http://127.0.0.1:${bound} (pid ${process.pid}, ${projects.size} projects)`);

  // ---------- housekeeping ----------

  const poll = setInterval(() => projects.forEach(refresh), 1500);
  const ping = setInterval(() => projects.forEach((e) => e.clients.forEach((c) => c.write(': ping\n\n'))), 20_000);
  const idle = setInterval(() => {
    if (persistent) return;
    const viewers = [...projects.values()].reduce((n, e) => n + e.clients.size, 0);
    if (runs.active()) return; // agents are working even if nobody watches
    if (!viewers && Date.now() - lastActivity > idleMinutes * 60_000) shutdown(`idle for ${idleMinutes} min`);
  }, 60_000);

  let closed = false;
  function shutdown(reason) {
    if (closed) return;
    closed = true;
    log(`[hub] shutting down: ${reason}`);
    clearInterval(poll);
    clearInterval(ping);
    clearInterval(idle);
    runs.stopAll(); // never leave agents running with nothing left to stop them
    for (const e of projects.values()) {
      e.watcher?.close();
      for (const c of e.clients) c.end();
    }
    if (readHubInfo()?.pid === process.pid) {
      try {
        fs.unlinkSync(hubInfoFile());
      } catch {
        /* already gone */
      }
    }
    server.close();
    server.closeAllConnections?.();
  }

  return { port: bound, server, shutdown, projects, token, runs };
}

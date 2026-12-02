// Finding, starting and talking to the shared hub (the HTTP server behind the UI).
// One hub serves every project and every session; it runs detached so the board
// outlives the agent session that started it.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DEFAULT_PORT, PKG_ROOT, VERSION, boardUrl, ensureHome, home, readHubInfo } from './paths.js';

const HUB_MAIN = path.join(PKG_ROOT, 'bin', 'devstory.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function health(port, timeoutMs = 800) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    const body = await res.json();
    return body && body.app === 'devstory' ? body : null;
  } catch {
    return null;
  }
}

function newer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) > (pb[i] || 0);
  return false;
}

async function findRunningHub() {
  const ports = [readHubInfo()?.port, Number(process.env.DEVSTORY_PORT) || DEFAULT_PORT].filter(Boolean);
  for (const port of new Set(ports)) {
    const h = await health(port);
    if (h) return { port, version: h.version };
  }
  return null;
}

export function spawnHub() {
  ensureHome();
  const logFile = path.join(home(), 'hub.log');
  try {
    if (fs.statSync(logFile).size > 1_000_000) fs.truncateSync(logFile, 0);
  } catch {
    /* no log yet */
  }
  const fd = fs.openSync(logFile, 'a');
  const child = spawn(process.execPath, [HUB_MAIN, 'hub'], {
    detached: true,
    stdio: ['ignore', fd, fd],
    windowsHide: true,
    env: process.env,
  });
  child.on('error', () => {});
  child.unref();
  fs.closeSync(fd);
}

/** Make sure a hub of at least our version is running; start one if needed. Returns { port }. */
export async function ensureHub({ spawnIfMissing = true, timeoutMs = 8000 } = {}) {
  let hub = await findRunningHub();
  if (hub && newer(VERSION, hub.version)) {
    // An older hub is running (plugin was updated). Ask it to step aside.
    await post(hub.port, '/api/shutdown', {});
    await sleep(300);
    hub = null;
  }
  if (hub) return hub;
  if (!spawnIfMissing) return null;
  spawnHub();
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await sleep(150);
    hub = await findRunningHub();
    if (hub) return hub;
  }
  throw new Error(`devstory hub did not start; see ${path.join(home(), 'hub.log')}`);
}

export async function post(port, route, body) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(2000),
    });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

export function openBrowser(url) {
  const [cmd, args] =
    process.platform === 'win32'
      ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/** A session's link to the hub: lazily starts it, registers the project, sends heartbeats. */
export class HubLink {
  constructor(store, { disabled = false } = {}) {
    this.store = store;
    this.disabled = disabled;
    this.port = null;
    this.checkedAt = 0;
    this.registered = false;
    this.lastError = null;
    this.timer = null;
  }

  async ensure() {
    if (this.disabled) return null;
    if (this.port && Date.now() - this.checkedAt < 30_000) return this.port;
    try {
      const hub = await ensureHub();
      if (hub.port !== this.port) this.registered = false;
      this.port = hub.port;
      this.checkedAt = Date.now();
      this.lastError = null;
      if (!this.timer) {
        this.timer = setInterval(() => this.heartbeat(), 60_000);
        this.timer.unref();
      }
      return this.port;
    } catch (err) {
      this.lastError = err.message;
      this.port = null;
      return null;
    }
  }

  async heartbeat() {
    if (!this.port) return;
    const ok = await post(this.port, '/api/heartbeat', { id: this.store.id });
    if (!ok) {
      this.port = null; // hub went away; next ensure() restarts it
      await this.ensure();
      if (this.store.exists()) await this.register();
    }
  }

  async register() {
    const port = await this.ensure();
    if (!port || !this.store.exists()) return false;
    if (this.registered) return true;
    const res = await post(port, '/api/projects/register', { root: this.store.root });
    this.registered = Boolean(res);
    return this.registered;
  }

  /** Board URL for this project, or null when the hub is unavailable. */
  async url(view = '') {
    await this.register();
    return this.port ? boardUrl(this.port, this.store.id, view) : null;
  }

  /** Fire-and-forget startup: bring the hub up so the board is there when the user looks. */
  warmup() {
    if (this.disabled) return;
    this.ensure()
      .then(() => this.register())
      .catch(() => {});
  }
}

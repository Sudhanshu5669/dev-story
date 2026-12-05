import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const PKG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8'));
export const PKG_NAME = PKG.name;
export const VERSION = PKG.version;
export const DEFAULT_PORT = 4747;
export const STORE_DIR = '.devstory';
export const EVENTS_FILE = 'events.jsonl';

/** Global devstory home: hub info, logs, project registry. */
export function home() {
  return process.env.DEVSTORY_HOME || path.join(os.homedir(), '.devstory');
}

export function ensureHome() {
  fs.mkdirSync(home(), { recursive: true });
  return home();
}

export function projectId(root) {
  let key = path.resolve(root);
  if (process.platform === 'win32') key = key.toLowerCase();
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 10);
}

/** Walk up from `start` looking for an existing devstory log (like git looks for .git). */
export function findProjectRoot(start) {
  let dir = path.resolve(start);
  const stopAt = path.resolve(os.homedir());
  for (;;) {
    if (fs.existsSync(path.join(dir, STORE_DIR, EVENTS_FILE))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir || dir === stopAt) return null;
    dir = parent;
  }
}

export function resolveRoot(start) {
  return findProjectRoot(start) || path.resolve(start);
}

export function hubInfoFile() {
  return path.join(home(), 'hub.json');
}

export function readHubInfo() {
  try {
    return JSON.parse(fs.readFileSync(hubInfoFile(), 'utf8'));
  } catch {
    return null;
  }
}

export function boardUrl(port, id, view = '') {
  return `http://127.0.0.1:${port}/p/${id}${view ? `/${view}` : ''}`;
}

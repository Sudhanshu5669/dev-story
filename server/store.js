// Append-only event store, one per project, at <project>/.devstory/events.jsonl.
// Every writer (MCP server, hooks, other sessions) only ever appends whole lines,
// so concurrent processes never clobber each other.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { reduce } from '../shared/reducer.js';
import { buildStory, storyToMarkdown } from '../shared/story.js';
import { projectId, STORE_DIR, EVENTS_FILE } from './paths.js';

export class Store {
  constructor(root) {
    this.root = path.resolve(root);
    this.dir = path.join(this.root, STORE_DIR);
    this.file = path.join(this.dir, EVENTS_FILE);
    this.id = projectId(this.root);
  }

  exists() {
    return fs.existsSync(this.file);
  }

  /** The project.init event a brand-new store would start with. */
  initEvent(name) {
    const projectName = name || detectName(this.root);
    return { type: 'project.init', name: projectName, root: this.root, prefix: prefixFor(projectName) };
  }

  init(name) {
    if (this.exists()) return false;
    fs.mkdirSync(this.dir, { recursive: true });
    const gi = path.join(this.dir, '.gitignore');
    if (!fs.existsSync(gi)) fs.writeFileSync(gi, '# transient hook state; events.jsonl and STORY.md are worth committing\nhook-state.json\n');
    this.append(this.initEvent());
    return true;
  }

  readEvents() {
    if (!this.exists()) return [];
    return parseLines(fs.readFileSync(this.file, 'utf8'));
  }

  /** Current state. If the store doesn't exist yet, a virtual state with just the project header. */
  state() {
    if (!this.exists()) return reduce([stamp(this.initEvent())]);
    return reduce(this.readEvents());
  }

  append(...events) {
    const stamped = events.map(stamp);
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.file, stamped.map((e) => JSON.stringify(e)).join('\n') + '\n');
    return stamped;
  }

  /** Regenerate .devstory/STORY.md so the story is readable without the UI (and by the agent). */
  writeStory(state = this.state()) {
    try {
      fs.writeFileSync(path.join(this.dir, 'STORY.md'), storyToMarkdown(buildStory(state)));
    } catch {
      /* best effort */
    }
  }
}

export function stamp(e) {
  const { type, ts, id, v, ...rest } = e;
  return { v: 1, ts: ts || new Date().toISOString(), id: id || newId(), type, ...rest };
}

export function newId() {
  return Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
}

export function parseLines(text) {
  const out = [];
  for (const line of text.split('\n')) {
    const l = line.trim();
    if (!l) continue;
    try {
      out.push(JSON.parse(l));
    } catch {
      /* skip a corrupt line rather than lose the whole log */
    }
  }
  return out;
}

export function detectName(root) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (pkg.name) return String(pkg.name).replace(/^@[^/]+\//, '');
  } catch {
    /* no package.json */
  }
  try {
    const py = fs.readFileSync(path.join(root, 'pyproject.toml'), 'utf8');
    const m = py.match(/^\s*name\s*=\s*["']([^"']+)["']/m);
    if (m) return m[1];
  } catch {
    /* no pyproject */
  }
  return path.basename(root) || 'project';
}

export function prefixFor(name) {
  const words = String(name).split(/[^a-zA-Z0-9]+/).filter(Boolean);
  let p = words.length >= 2 ? words.map((w) => w[0]).join('') : (words[0] || 'ds').slice(0, 3);
  p = p.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  if (!/^[A-Z]/.test(p)) p = `T${p}`.slice(0, 3);
  return p || 'DS';
}

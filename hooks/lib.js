// Shared helpers for Claude Code hook scripts. Hooks must be fast and must never
// break the session, so every failure path exits 0 quietly.

import fs from 'node:fs';
import path from 'node:path';
import { findProjectRoot } from '../server/paths.js';
import { Store } from '../server/store.js';

export async function readInput() {
  let raw = '';
  for await (const chunk of process.stdin) raw += chunk;
  try {
    return JSON.parse(raw || '{}');
  } catch {
    return {};
  }
}

/** The devstory store for this hook call, or null when devstory isn't in use in this project. */
export function storeFor(input) {
  const start = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const root = findProjectRoot(start);
  return root ? new Store(root) : null;
}

export function emit(hookEventName, additionalContext) {
  if (!additionalContext) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName, additionalContext } }));
}

export function readHookState(store) {
  try {
    return JSON.parse(fs.readFileSync(path.join(store.dir, 'hook-state.json'), 'utf8'));
  } catch {
    return {};
  }
}

export function writeHookState(store, state) {
  try {
    fs.writeFileSync(path.join(store.dir, 'hook-state.json'), JSON.stringify(state));
  } catch {
    /* best effort */
  }
}

export function guard(fn) {
  fn().then(
    () => process.exit(0),
    (err) => {
      if (process.env.DEVSTORY_DEBUG) process.stderr.write(`devstory hook: ${err?.stack || err}\n`);
      process.exit(0);
    }
  );
}

// Run one agent CLI on one ticket in one worktree, and turn what it printed into a result.
//
//   runAgent({ adapter, job, root }) -> { ok, summary, usage, error?, code, timedOut, cancelled,
//                                        durationMs, stdout, stderr, truncated, command }
//
// Never throws for things that go wrong with the agent (not installed, crashed, hung): those
// come back as { ok: false, error } so the runner can record a failed attempt.
// Safety rules from the child_process primer (DEV-13): no shell, the prompt on stdin, a
// timeout that kills the whole process tree, and npm .cmd shims resolved on Windows.

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { checkCommand, emptyUsage } from './adapters/index.js';

export const DEFAULT_TIMEOUT_MS = 30 * 60_000;
export const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const KILL_GRACE_MS = 3000;

/** The last "%dp0%\<path>.(exe|js|cjs|mjs)" in an npm .cmd shim: the program it really runs. */
export function parseShim(text) {
  const m = [...String(text).matchAll(/"%~?dp0%?\\([^"]+\.(?:exe|js|cjs|mjs))"/gi)].pop();
  return m ? m[1] : null;
}

/**
 * Find how to start `cmd` without a shell. Returns { cmd, pre } where pre are arguments that go
 * before the adapter's own (the script path when the real program is a .js file run by node).
 */
export function resolveCommand(cmd, { env = process.env, platform = process.platform } = {}) {
  const viaNode = (file) => ({ cmd: process.execPath, pre: [file] });
  if (path.isAbsolute(cmd)) return /\.[cm]?js$/i.test(cmd) ? viaNode(cmd) : { cmd, pre: [] };
  if (platform !== 'win32') return { cmd, pre: [] }; // spawn searches PATH itself on macOS/Linux

  const dirs = String(env.PATH || env.Path || '').split(';').filter(Boolean);
  const exts = String(env.PATHEXT || '.COM;.EXE;.BAT;.CMD').split(';').map((e) => e.toLowerCase()).filter(Boolean);
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, cmd + ext);
      if (!isFile(file)) continue;
      if (ext === '.exe' || ext === '.com') return { cmd: file, pre: [] };
      if (ext === '.cmd' || ext === '.bat') {
        const target = parseShim(fs.readFileSync(file, 'utf8'));
        if (!target) throw new Error(`${file} is a batch script devstory can't run without a shell. Point the profile at the program it starts instead.`);
        const real = path.join(dir, target);
        return /\.exe$/i.test(real) ? { cmd: real, pre: [] } : viaNode(real);
      }
    }
  }
  throw Object.assign(new Error(`${cmd} was not found on PATH.`), { code: 'ENOENT' });
}

function isFile(f) {
  try {
    return fs.statSync(f).isFile();
  } catch {
    return false;
  }
}

/** Kill a process and everything it started. */
export function killTree(child) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true });
    return;
  }
  const signal = (sig) => {
    try {
      process.kill(-child.pid, sig); // negative pid = the whole process group (spawned detached)
    } catch {
      /* already gone */
    }
  };
  signal('SIGTERM');
  setTimeout(() => signal('SIGKILL'), KILL_GRACE_MS).unref();
}

/** Keep at most `max` characters of a growing string, dropping the oldest (results come last). */
function capped(max) {
  let text = '';
  let truncated = false;
  return {
    add(chunk) {
      text += chunk;
      if (text.length > max * 2) {
        text = text.slice(-max);
        truncated = true;
      }
    },
    get text() {
      if (text.length > max) {
        truncated = true;
        return text.slice(-max);
      }
      return text;
    },
    get truncated() {
      return truncated;
    },
  };
}

/**
 * job = { ticket, prompt, cwd (worktree), profile, allowedCommands }
 * root = the main checkout, where the shared .devstory log lives.
 */
export function runAgent({ adapter, job, root, timeoutMs, signal, env: extraEnv = {}, maxOutputBytes = MAX_OUTPUT_BYTES }) {
  const started = Date.now();
  const fail = (error, more = {}) => ({ ok: false, summary: '', usage: emptyUsage(), error, code: null, timedOut: false, cancelled: false, durationMs: Date.now() - started, stdout: '', stderr: '', truncated: false, ...more });

  let c;
  try {
    c = adapter.buildCommand(job);
  } catch (e) {
    return Promise.resolve(fail(`${adapter.cli} adapter could not build a command: ${e.message}`));
  }
  const problems = checkCommand(c);
  if (problems.length) return Promise.resolve(fail(`${adapter.cli} adapter built an unsafe command: ${problems.join('; ')}`));

  let resolved;
  try {
    resolved = resolveCommand(c.cmd);
  } catch (e) {
    return Promise.resolve(fail(`Couldn't start ${c.cmd}: ${e.message}`));
  }
  const command = { cmd: resolved.cmd, args: [...resolved.pre, ...c.args] };
  const limit = timeoutMs ?? adapter.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const env = {
    ...process.env,
    ...(c.env || {}),
    ...extraEnv,
    // Read by devstory's hooks and MCP server inside the agent: write to the main log, under
    // this agent's name, attributed to this ticket, with paths relative to the worktree.
    DEVSTORY_ROOT: root,
    DEVSTORY_AGENT: job.profile?.id || adapter.cli,
    DEVSTORY_TICKET: job.ticket?.id || '',
    DEVSTORY_WORKTREE: job.cwd,
  };

  return new Promise((resolve) => {
    const out = capped(maxOutputBytes);
    const err = capped(maxOutputBytes);
    let timedOut = false;
    let cancelled = false;
    let settled = false;

    const child = spawn(command.cmd, command.args, {
      cwd: job.cwd,
      env,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      detached: process.platform !== 'win32', // its own process group, so killTree reaches its children
    });
    child.stdout.setEncoding('utf8').on('data', (d) => out.add(d));
    child.stderr.setEncoding('utf8').on('data', (d) => err.add(d));
    child.stdin.on('error', () => {}); // the CLI may exit before reading all of stdin
    child.stdin.end(c.stdin ?? '');

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, limit);
    const onAbort = () => {
      cancelled = true;
      killTree(child);
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });

    const finish = (code, startError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      const run = { stdout: out.text, stderr: err.text, code, timedOut };
      let parsed;
      if (startError) parsed = { ok: false, summary: '', usage: emptyUsage(), error: `Couldn't start ${c.cmd}: ${startError.message}` };
      else if (cancelled) parsed = { ...safeParse(adapter, run), ok: false, error: 'cancelled' };
      else parsed = safeParse(adapter, run);
      resolve({ ...parsed, code, timedOut, cancelled, durationMs: Date.now() - started, stdout: run.stdout, stderr: run.stderr, truncated: out.truncated || err.truncated, command });
    };
    child.on('error', (e) => finish(null, e));
    child.on('close', (code) => finish(code));
  });
}

function safeParse(adapter, run) {
  try {
    return adapter.parseResult(run);
  } catch (e) {
    return { ok: false, summary: '', usage: emptyUsage(), error: `${adapter.cli} output could not be read: ${e.message}` };
  }
}

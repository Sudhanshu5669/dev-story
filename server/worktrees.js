// One git worktree per launched ticket, so parallel agents never edit the same folder.
//
//   create  -> <DEVSTORY_HOME>/worktrees/<projectId>/<TICKET>  on branch devstory/<TICKET>
//   merge   -> into the integration branch with --no-ff, one merge at a time (a lock file),
//              aborted cleanly on conflict, which is reported with the conflicting files
//   remove  -> delete the folder and the branch; prune clears what a crash left behind
//
// Worktrees live outside the project: inside it they would show up as untracked files in the
// main checkout, and the edit hook ignores everything under .devstory/.
// Every git call is spawnSync('git', [args]) with no shell, like the agent CLIs.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { home, projectId } from './paths.js';

export const BRANCH_PREFIX = 'devstory/';
const LOCK_STALE_MS = 10 * 60_000;

export function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', shell: false, windowsHide: true });
  if (r.error) throw new Error(`git could not be started: ${r.error.message}`);
  // trimEnd, not trim: porcelain status lines start with a meaningful space (' M file').
  return { code: r.status, out: (r.stdout || '').trimEnd(), err: (r.stderr || '').trim() };
}

function must(args, cwd) {
  const r = git(args, cwd);
  if (r.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.err || r.out || `exit ${r.code}`}`);
  return r.out;
}

export const branchFor = (ticketId) => `${BRANCH_PREFIX}${ticketId}`;
export const worktreesDir = (root) => path.join(home(), 'worktrees', projectId(root));
export const worktreePath = (root, ticketId) => path.join(worktreesDir(root), ticketId);

const same = (a, b) => {
  const norm = (p) => path.resolve(p).replace(/\\/g, '/').replace(/\/$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
};

/** The branch the main checkout is on: work branches start from it and merge back into it. */
export function integrationBranch(root) {
  const b = must(['rev-parse', '--abbrev-ref', 'HEAD'], root);
  if (b === 'HEAD') throw new Error('The main checkout is on a detached HEAD. Check out a branch before launching agents.');
  return b;
}

/** Registered worktrees, from `git worktree list --porcelain`. */
export function listWorktrees(root) {
  const out = must(['worktree', 'list', '--porcelain'], root);
  const list = [];
  let cur = null;
  for (const line of out.split(/\r?\n/)) {
    if (line.startsWith('worktree ')) list.push((cur = { path: line.slice(9), branch: null, prunable: false }));
    else if (cur && line.startsWith('branch refs/heads/')) cur.branch = line.slice(18);
    else if (cur && line.startsWith('prunable')) cur.prunable = true;
  }
  return list;
}

/** devstory's own worktrees: on a devstory/ branch and inside this project's worktrees folder. */
export function ticketWorktrees(root) {
  const dir = worktreesDir(root);
  return listWorktrees(root)
    .filter((w) => w.branch?.startsWith(BRANCH_PREFIX) && same(path.dirname(w.path), dir))
    .map((w) => ({ ...w, ticketId: w.branch.slice(BRANCH_PREFIX.length) }));
}

const branchExists = (root, b) => git(['rev-parse', '--verify', '--quiet', `refs/heads/${b}`], root).code === 0;

/**
 * Make (or reuse) the ticket's worktree. A branch left over from an earlier run is reused,
 * so unmerged work survives a crash; a fresh branch starts from `base`.
 */
export function createWorktree(root, ticketId, { base = integrationBranch(root) } = {}) {
  const wtPath = worktreePath(root, ticketId);
  const branch = branchFor(ticketId);
  const existing = listWorktrees(root).find((w) => same(w.path, wtPath));
  if (existing && fs.existsSync(wtPath)) return { path: wtPath, branch, base, reused: true };
  git(['worktree', 'prune'], root); // a folder deleted by hand still blocks `worktree add` until pruned
  fs.mkdirSync(path.dirname(wtPath), { recursive: true });
  const resumed = branchExists(root, branch);
  if (resumed) must(['worktree', 'add', wtPath, branch], root);
  else must(['worktree', 'add', '-b', branch, wtPath, base], root);
  return { path: wtPath, branch, base, reused: false, resumed };
}

/** Files with uncommitted changes (tracked or new), ignoring devstory's own folder. */
export function pendingChanges(cwd) {
  const out = git(['status', '--porcelain', '--', '.', ':(exclude).devstory'], cwd).out;
  return out ? out.split(/\r?\n/).map((l) => l.slice(3)) : [];
}

/**
 * Agents are asked to commit, but some forget: keep their work as one extra commit on the
 * ticket's branch. Returns the files committed.
 */
export function commitLeftovers(root, ticketId) {
  const wtPath = worktreePath(root, ticketId);
  if (!fs.existsSync(wtPath)) return [];
  const left = pendingChanges(wtPath);
  if (!left.length) return [];
  must(['add', '-A', '--', '.', ':(exclude).devstory'], wtPath);
  must(['-c', 'user.name=devstory', '-c', 'user.email=devstory@localhost', 'commit', '-q', '--no-verify', '-m', `${ticketId}: commit work the agent left uncommitted`], wtPath);
  return left;
}

/**
 * Put a worktree back exactly at commit `to`: drop new commits, edits and new files.
 * Used after a review, which must not change the work. Returns what changed.
 */
export function discardChanges(root, ticketId, to = 'HEAD') {
  const wtPath = worktreePath(root, ticketId);
  if (!fs.existsSync(wtPath)) return [];
  const committed = to === 'HEAD' ? [] : git(['diff', '--name-only', to, 'HEAD'], wtPath).out.split(/\r?\n/).filter(Boolean);
  const changed = [...new Set([...committed, ...pendingChanges(wtPath)])];
  if (changed.length) {
    git(['reset', '-q', '--hard', to], wtPath);
    git(['clean', '-q', '-fd', '--', '.', ':(exclude).devstory'], wtPath);
  }
  return changed;
}

/**
 * Merge the ticket's branch into the integration branch. Serialized with a lock file, so two
 * finishing agents never merge at once. Never throws for expected outcomes; returns
 *   { ok: true, merged: true, commit }        merged
 *   { ok: true, merged: false, empty: true }  the agent committed nothing
 *   { ok: false, conflict: true, files }      conflict, aborted; the main checkout is untouched
 *   { ok: false, reason }                     refused (dirty main checkout, wrong branch, ...)
 */
export async function mergeWorktree(root, ticketId, { base = null, message = '', commitPending = true, lockTimeoutMs = 120_000 } = {}) {
  const branch = branchFor(ticketId);
  if (!branchExists(root, branch)) return { ok: false, reason: `There is no branch ${branch} to merge.` };

  if (commitPending) commitLeftovers(root, ticketId);

  const release = await acquireLock(root, lockTimeoutMs);
  try {
    const target = base || integrationBranch(root);
    const current = integrationBranch(root);
    if (current !== target) return { ok: false, reason: `The main checkout is on ${current}, not ${target}. Switch back before merging.` };
    const dirty = git(['status', '--porcelain', '--untracked-files=no', '--', '.', ':(exclude).devstory'], root).out;
    if (dirty) return { ok: false, reason: `The main checkout has uncommitted changes (${dirty.split(/\r?\n/).map((l) => l.slice(3)).join(', ')}). Commit or stash them, then merge again.` };
    if (Number(must(['rev-list', '--count', `${target}..${branch}`], root)) === 0) return { ok: true, merged: false, empty: true };

    const r = git(['merge', '--no-ff', '--no-edit', '-m', message || `Merge ${branch}`, branch], root);
    if (r.code === 0) return { ok: true, merged: true, commit: must(['rev-parse', 'HEAD'], root) };

    const files = git(['diff', '--name-only', '--diff-filter=U'], root).out.split(/\r?\n/).filter(Boolean);
    // Undo the half-done merge so the main checkout is exactly as it was.
    if (fs.existsSync(path.resolve(root, must(['rev-parse', '--git-path', 'MERGE_HEAD'], root)))) git(['merge', '--abort'], root);
    return files.length
      ? { ok: false, conflict: true, files, reason: `Merging ${branch} conflicts with ${target} in ${files.join(', ')}.` }
      : { ok: false, reason: `git merge failed: ${r.err || r.out}` };
  } finally {
    release();
  }
}

/** Delete the ticket's worktree and, unless told otherwise, its branch. */
export function removeWorktree(root, ticketId, { deleteBranch = true, force = false } = {}) {
  const wtPath = worktreePath(root, ticketId);
  const branch = branchFor(ticketId);
  if (listWorktrees(root).some((w) => same(w.path, wtPath))) {
    const r = git(['worktree', 'remove', ...(force ? ['--force'] : []), wtPath], root);
    if (r.code !== 0) return { ok: false, reason: r.err };
  }
  git(['worktree', 'prune'], root);
  if (deleteBranch && branchExists(root, branch)) {
    // -d refuses to delete unmerged work; -D (force) discards it, used for failed attempts.
    const r = git(['branch', force ? '-D' : '-d', branch], root);
    if (r.code !== 0) return { ok: false, reason: r.err, kept: branch };
  }
  return { ok: true };
}

/**
 * Clean up after a crash or an interrupted run: remove devstory worktrees for tickets not in
 * `keep`. Branches holding unmerged commits are kept (git branch -d refuses them), so the next
 * attempt resumes from that work instead of losing it.
 */
export function pruneWorktrees(root, { keep = [] } = {}) {
  git(['worktree', 'prune'], root);
  const keepSet = new Set(keep);
  const removed = [];
  const kept = [];
  // Tickets with a devstory worktree, plus devstory branches whose folder is already gone.
  const branches = git(['for-each-ref', '--format=%(refname:short)', `refs/heads/${BRANCH_PREFIX}`], root).out;
  const ids = new Set([
    ...ticketWorktrees(root).map((w) => w.ticketId),
    ...branches.split(/\r?\n/).filter(Boolean).map((b) => b.slice(BRANCH_PREFIX.length)),
  ]);
  for (const ticketId of ids) {
    if (keepSet.has(ticketId)) continue;
    const r = removeWorktree(root, ticketId, { force: false });
    if (r.ok) removed.push(ticketId);
    else kept.push({ ticketId, reason: r.reason }); // uncommitted edits, or unmerged commits on the branch
  }
  return { removed, kept };
}

// ---- merge lock ---------------------------------------------------------------------------

function lockFile(root) {
  const common = must(['rev-parse', '--git-common-dir'], root);
  return path.join(path.isAbsolute(common) ? common : path.join(root, common), 'devstory-merge.lock');
}

async function acquireLock(root, timeoutMs) {
  const file = lockFile(root);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      // 'wx' = create, fail if it exists: only one process can win this.
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, at: Date.now() }));
      fs.closeSync(fd);
      return () => fs.rmSync(file, { force: true });
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
    }
    if (isStale(file)) {
      fs.rmSync(file, { force: true });
      continue;
    }
    if (Date.now() > deadline) throw new Error(`Another merge has held ${file} for too long. If no devstory run is active, delete the file.`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

function isStale(file) {
  try {
    const { pid, at } = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (Date.now() - at > LOCK_STALE_MS) return true;
    process.kill(pid, 0); // throws if that process no longer exists
    return false;
  } catch (e) {
    return e.code === 'ESRCH' || e instanceof SyntaxError || e.code === 'ENOENT';
  }
}

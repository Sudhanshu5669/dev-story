import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  git, createWorktree, mergeWorktree, removeWorktree, pruneWorktrees, ticketWorktrees, worktreePath, branchFor, integrationBranch,
} from '../server/worktrees.js';
import { Store } from '../server/store.js';
import { runHook, tmpDir } from './helpers.js';

process.env.DEVSTORY_HOME = tmpDir('devstory-home-'); // worktrees go under a temp home, never the real one

const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];
function repo() {
  const root = tmpDir('devstory-wt-');
  git(['init', '-q', '-b', 'main'], root);
  git(['config', 'core.autocrlf', 'false'], root);
  fs.writeFileSync(path.join(root, 'greet.js'), 'export const greet = () => "hello";\n');
  fs.writeFileSync(path.join(root, 'README.md'), '# demo\n');
  git(['add', '-A'], root);
  git([...ID, 'commit', '-qm', 'start'], root);
  return root;
}
const write = (dir, file, text) => fs.writeFileSync(path.join(dir, file), text);
const commit = (dir, msg) => {
  git(['add', '-A'], dir);
  assert.equal(git([...ID, 'commit', '-qm', msg], dir).code, 0);
};
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');
const clean = (root) => git(['status', '--porcelain'], root).out === '';

test('worktrees: two tickets edit different files in parallel and both merge', async () => {
  const root = repo();
  const a = createWorktree(root, 'D-1');
  const b = createWorktree(root, 'D-2');
  assert.equal(a.branch, 'devstory/D-1');
  assert.equal(a.base, 'main');
  assert.ok(!a.path.startsWith(root), 'worktrees live outside the project');
  assert.deepEqual(ticketWorktrees(root).map((w) => w.ticketId).sort(), ['D-1', 'D-2']);

  write(a.path, 'greet.js', 'export const greet = (n) => `hello ${n}`;\n');
  commit(a.path, 'D-1: greet takes a name');
  write(b.path, 'README.md', '# demo\nUsage: greet(name)\n');
  commit(b.path, 'D-2: document usage');
  assert.match(read(root, 'greet.js'), /"hello"/, 'the main checkout does not see unmerged work');

  const [m1, m2] = await Promise.all([mergeWorktree(root, 'D-1', { message: 'Merge D-1' }), mergeWorktree(root, 'D-2', { message: 'Merge D-2' })]);
  assert.deepEqual([m1.ok, m1.merged, m2.ok, m2.merged], [true, true, true, true], JSON.stringify([m1, m2]));
  assert.match(read(root, 'greet.js'), /hello \$\{n\}/);
  assert.match(read(root, 'README.md'), /Usage/);
  const merges = git(['log', '--merges', '--format=%s'], root).out.split('\n').sort();
  assert.deepEqual(merges, ['Merge D-1', 'Merge D-2'], 'one --no-ff merge commit per ticket');

  for (const id of ['D-1', 'D-2']) assert.deepEqual(removeWorktree(root, id), { ok: true });
  assert.deepEqual(ticketWorktrees(root), []);
  assert.equal(git(['branch', '--list', 'devstory/*'], root).out, '', 'merged branches are deleted');
  assert.ok(clean(root));
});

test('worktrees: a conflicting merge is aborted, the main checkout is untouched, and the files are reported', async () => {
  const root = repo();
  const a = createWorktree(root, 'D-3');
  const b = createWorktree(root, 'D-4');
  write(a.path, 'greet.js', 'export const greet = (n) => `hi ${n}`;\n');
  commit(a.path, 'D-3: hi');
  write(b.path, 'greet.js', 'export const greet = (n) => `hey ${n}!`;\n');
  commit(b.path, 'D-4: hey');

  assert.equal((await mergeWorktree(root, 'D-3')).merged, true);
  const head = git(['rev-parse', 'HEAD'], root).out;
  const r = await mergeWorktree(root, 'D-4');
  assert.equal(r.ok, false);
  assert.equal(r.conflict, true);
  assert.deepEqual(r.files, ['greet.js']);
  assert.match(r.reason, /Merging devstory\/D-4 conflicts with main in greet\.js/);
  assert.equal(git(['rev-parse', 'HEAD'], root).out, head, 'no merge commit');
  assert.ok(clean(root), 'no conflict markers or half-merged files left behind');
  assert.match(read(root, 'greet.js'), /hi \$\{n\}/);
  assert.ok(!fs.existsSync(path.join(root, '.git', 'devstory-merge.lock')), 'the lock is released after a failed merge');
});

test('worktrees: uncommitted agent work is committed; empty branches and dirty main checkouts are reported', async () => {
  const root = repo();
  const a = createWorktree(root, 'D-5');
  write(a.path, 'new.txt', 'forgot to commit\n');
  const m = await mergeWorktree(root, 'D-5');
  assert.equal(m.merged, true);
  assert.equal(read(root, 'new.txt'), 'forgot to commit\n');
  assert.equal(git(['log', '-1', '--format=%s', 'devstory/D-5'], root).out, 'D-5: commit work the agent left uncommitted');

  createWorktree(root, 'D-6');
  assert.deepEqual(await mergeWorktree(root, 'D-6'), { ok: true, merged: false, empty: true });

  const c = createWorktree(root, 'D-7');
  write(c.path, 'c.txt', 'c\n');
  commit(c.path, 'D-7');
  write(root, 'README.md', 'user is editing this\n');
  const dirty = await mergeWorktree(root, 'D-7');
  assert.equal(dirty.ok, false);
  assert.match(dirty.reason, /uncommitted changes \(README\.md\)/);
  assert.equal(read(root, 'README.md'), 'user is editing this\n', "the user's work is never touched");
});

test('worktrees: prune removes leftovers but keeps branches with unmerged work, and create resumes them', async () => {
  const root = repo();
  const done = createWorktree(root, 'D-8'); // nothing committed: safe to delete entirely
  const crashed = createWorktree(root, 'D-9');
  write(crashed.path, 'half.txt', 'half done\n');
  commit(crashed.path, 'D-9: half');
  createWorktree(root, 'D-10'); // still running: kept

  fs.rmSync(done.path, { recursive: true, force: true }); // a folder deleted by hand
  const r = pruneWorktrees(root, { keep: ['D-10'] });
  assert.deepEqual(r.removed.sort(), ['D-8']);
  assert.deepEqual(r.kept.map((k) => k.ticketId), ['D-9']);
  assert.deepEqual(ticketWorktrees(root).map((w) => w.ticketId), ['D-10']);
  assert.ok(git(['rev-parse', '--verify', '--quiet', branchFor('D-9')], root).code === 0, 'unmerged work survives');

  const again = createWorktree(root, 'D-9');
  assert.equal(again.resumed, true);
  assert.equal(read(again.path, 'half.txt'), 'half done\n', 'the next attempt starts from the earlier work');
  assert.equal(createWorktree(root, 'D-9').reused, true, 'creating twice reuses the same folder');
  assert.deepEqual(removeWorktree(root, 'D-9', { force: true }), { ok: true }, 'failed attempts are discarded with force');
});

test('worktrees: refuses a detached HEAD and merges into the wrong branch', async () => {
  const root = repo();
  createWorktree(root, 'D-11');
  git(['checkout', '-q', '-b', 'feature'], root);
  const r = await mergeWorktree(root, 'D-11', { base: 'main' });
  assert.match(r.reason, /on feature, not main/);
  git(['checkout', '-q', '--detach'], root);
  assert.throws(() => integrationBranch(root), /detached HEAD/);
});

test('track-edit: an edit inside a launched worktree is recorded relative to the worktree', async () => {
  const root = repo();
  const store = new Store(root);
  store.init();
  store.append({ type: 'ticket.created', ticket: { id: 'D-12', title: 'x', dependsOn: [], acceptance: ['a'] } });
  const wt = createWorktree(root, 'D-12');
  const file = path.join(wt.path, 'src', 'login.js');
  const res = await runHook(
    'track-edit.js',
    { session_id: 's', cwd: wt.path, tool_name: 'Write', tool_input: { file_path: file, content: 'x\n' }, tool_response: { type: 'create' } },
    { DEVSTORY_ROOT: root, DEVSTORY_WORKTREE: wt.path, DEVSTORY_AGENT: 'codex', DEVSTORY_TICKET: 'D-12' }
  );
  assert.equal(res.code, 0, res.err);
  assert.deepEqual(Object.keys(store.state().tickets['D-12'].files), ['src/login.js']);
  assert.equal(worktreePath(root, 'D-12'), wt.path);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runAgent, resolveCommand, parseShim } from '../server/launch.js';
import { resultLine } from '../server/adapters/index.js';
import { fakeAdapter } from '../test-fixtures/fake-adapter.js';
import { tmpDir } from './helpers.js';

const ticket = { id: 'D-1', title: 'Add login', acceptance: ['works'] };
const jobIn = (cwd) => ({ ticket, prompt: 'Your ticket is D-1: Add login', cwd, profile: { id: 'codex-mini', model: 'm' } });
const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test('runAgent: a passing agent; env reaches the child and stdout is parsed by the adapter', async () => {
  const cwd = tmpDir();
  const log = path.join(tmpDir(), 'calls.jsonl');
  const r = await runAgent({ adapter: fakeAdapter({ mode: 'pass', env: { FAKE_AGENT_LOG: log } }), job: jobIn(cwd), root: 'C:/main-checkout' });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.code, 0);
  assert.deepEqual(resultLine(r.summary), { passed: true, reason: '' });
  assert.equal(r.usage.costUsd, 0.01);
  assert.ok(r.durationMs >= 0);
  assert.ok(fs.existsSync(path.join(cwd, 'fake-D-1.txt')), 'the agent ran in the worktree');

  const call = JSON.parse(fs.readFileSync(log, 'utf8'));
  assert.equal(call.agent, 'codex-mini', 'DEVSTORY_AGENT is the profile id');
  assert.equal(call.root, 'C:/main-checkout', 'DEVSTORY_ROOT points at the main checkout');
  assert.equal(call.ticket, 'D-1');
  assert.equal(fs.realpathSync(call.cwd), fs.realpathSync(cwd));
  assert.deepEqual(call.args, ['--model', 'm']);
});

test('runAgent: a crash (non-zero exit) comes back as a reason, not an exception', async () => {
  const r = await runAgent({ adapter: fakeAdapter({ mode: 'crash' }), job: jobIn(tmpDir()), root: tmpDir() });
  assert.deepEqual([r.ok, r.code, r.timedOut], [false, 3, false]);
  assert.match(r.error, /authentication required/);
});

test('runAgent: a hung agent is killed at the timeout (the agy guard)', async () => {
  const pidFile = path.join(tmpDir(), 'pid');
  const adapter = { ...fakeAdapter({ mode: 'hang' }), timeoutMs: 700 };
  const t0 = Date.now();
  const r = await runAgent({ adapter, job: jobIn(tmpDir()), root: tmpDir(), env: { FAKE_AGENT_PID_FILE: pidFile } });
  assert.equal(r.timedOut, true);
  assert.equal(r.ok, false);
  assert.equal(r.error, 'timed out');
  assert.ok(Date.now() - t0 < 10_000, 'it did not wait forever');
  assert.ok(Date.now() - t0 >= 650, 'it waited for the timeout');
  const grandchild = Number(fs.readFileSync(pidFile, 'utf8'));
  for (let i = 0; i < 50 && alive(grandchild); i++) await new Promise((res) => setTimeout(res, 100));
  assert.equal(alive(grandchild), false, 'the process the agent started was killed too');
});

test('runAgent: an explicit timeout beats the adapter default; cancel via AbortSignal', async () => {
  const ac = new AbortController();
  setTimeout(() => ac.abort(), 300);
  const r = await runAgent({ adapter: fakeAdapter({ mode: 'hang' }), job: jobIn(tmpDir()), root: tmpDir(), timeoutMs: 60_000, signal: ac.signal });
  assert.deepEqual([r.ok, r.cancelled, r.timedOut, r.error], [false, true, false, 'cancelled']);
});

test('runAgent: refuses unsafe commands and reports a missing CLI', async () => {
  const shelly = { ...fakeAdapter(), buildCommand: () => ({ cmd: 'claude -p "hi"', args: '-p' }) };
  assert.match((await runAgent({ adapter: shelly, job: jobIn(tmpDir()), root: tmpDir() })).error, /unsafe command: args must be an array/);
  const missing = { ...fakeAdapter(), buildCommand: () => ({ cmd: 'definitely-not-a-real-cli-xyz', args: [], stdin: '' }) };
  const r = await runAgent({ adapter: missing, job: jobIn(tmpDir()), root: tmpDir() });
  assert.equal(r.ok, false);
  assert.match(r.error, /Couldn't start definitely-not-a-real-cli-xyz/);
});

test('resolveCommand: npm .cmd shims on Windows resolve to the real program, never a shell', () => {
  assert.equal(parseShim('@IF EXIST "%dp0%\\node.exe" (\r\n  "%dp0%\\node.exe" "%dp0%\\node_modules\\@openai\\codex\\bin\\codex.js" %*\r\n)'), 'node_modules\\@openai\\codex\\bin\\codex.js');
  assert.equal(parseShim('"%dp0%\\node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe"   %*'), 'node_modules\\@anthropic-ai\\claude-code\\bin\\claude.exe');
  assert.equal(parseShim('@echo off\r\necho hi'), null);
  assert.deepEqual(resolveCommand('claude', { platform: 'linux' }), { cmd: 'claude', pre: [] });
  assert.deepEqual(resolveCommand('/opt/x/agent.mjs', { platform: 'linux' }), { cmd: process.execPath, pre: ['/opt/x/agent.mjs'] });

  if (process.platform !== 'win32') return;
  const bin = tmpDir('devstory-bin-');
  fs.mkdirSync(path.join(bin, 'node_modules', 'fake', 'bin'), { recursive: true });
  const js = path.join(bin, 'node_modules', 'fake', 'bin', 'fake.js');
  fs.writeFileSync(js, '');
  fs.writeFileSync(path.join(bin, 'fakecli.cmd'), '@ECHO off\r\n"%dp0%\\node.exe" "%dp0%\\node_modules\\fake\\bin\\fake.js" %*\r\n');
  fs.writeFileSync(path.join(bin, 'weird.cmd'), '@echo off\r\necho hi\r\n');
  const env = { PATH: bin, PATHEXT: '.COM;.EXE;.BAT;.CMD' };
  assert.deepEqual(resolveCommand('fakecli', { env }), { cmd: process.execPath, pre: [js] });
  assert.throws(() => resolveCommand('weird', { env }), /can't run without a shell/);
  assert.throws(() => resolveCommand('nope', { env }), /not found on PATH/);
});

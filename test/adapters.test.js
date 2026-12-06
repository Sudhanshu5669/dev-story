import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  validateAdapter, registerAdapter, adapterFor, checkCommand, ticketPrompt, resultLine, reviewLine,
} from '../server/adapters/index.js';
import { fakeAdapter } from '../test-fixtures/fake-adapter.js';
import { tmpDir } from './helpers.js';

const ticket = { id: 'D-7', title: 'Add login', description: 'Users need accounts.', acceptance: ['valid password logs in', 'wrong password is refused'] };

test('adapter contract: validation names what is missing', () => {
  assert.deepEqual(validateAdapter({ cli: 'x' }), ['adapter is missing vendor, buildCommand, parseResult']);
  assert.deepEqual(validateAdapter({ cli: 'x', vendor: 'y', buildCommand: 1, parseResult: () => {} }), ['buildCommand must be a function']);
  assert.deepEqual(validateAdapter(fakeAdapter()), []);
  assert.throws(() => registerAdapter({ cli: 'broken' }), /Can't register adapter broken/);
});

test('adapter contract: the registry finds an adapter by profile cli', () => {
  const a = registerAdapter(fakeAdapter({ cli: 'fake-registry-test', vendor: 'acme' }));
  assert.equal(adapterFor({ cli: 'fake-registry-test' }), a);
  assert.equal(adapterFor({ cli: 'nope' }), null);
  assert.equal(adapterFor(null), null);
});

test('adapter contract: commands must be argument arrays, never shell strings', () => {
  assert.deepEqual(checkCommand({ cmd: 'claude', args: ['-p'], stdin: 'hi' }), []);
  assert.match(checkCommand({ cmd: 'claude -p "hi"', args: '-p' })[0], /args must be an array/);
  assert.match(checkCommand({ cmd: '', args: [] })[0], /cmd must be a program name/);
});

test('ticket prompt: says what to build, how to report, and asks for a result line', () => {
  const p = ticketPrompt(ticket, { planGoal: 'Auth' });
  assert.match(p, /Your ticket is D-7: Add login/);
  assert.match(p, /- valid password logs in\n- wrong password is refused/);
  assert.match(p, /report_attempt/);
  assert.match(p, /DEVSTORY_RESULT: passed/);
  const r = ticketPrompt(ticket, { reviewOf: { author: 'codex' } });
  assert.match(r, /written by another agent \(codex\)\. Do not change any files/);
  assert.match(r, /DEVSTORY_REVIEW: approve/);
});

test('result lines: found anywhere in the final message, case-insensitive', () => {
  assert.deepEqual(resultLine('done.\nDEVSTORY_RESULT: passed'), { passed: true, reason: '' });
  assert.deepEqual(resultLine('devstory_result: FAILED 2 tests fail\nthanks'), { passed: false, reason: '2 tests fail' });
  assert.equal(resultLine('no marker here'), null);
  assert.deepEqual(reviewLine('DEVSTORY_REVIEW: reject no tests'), { approved: false, reason: 'no tests' });
});

test('fake adapter: builds a command, runs the fake CLI, parses its output', () => {
  const run = (mode) => {
    const a = fakeAdapter({ mode });
    const c = a.buildCommand({ ticket, prompt: ticketPrompt(ticket), cwd: tmpDir(), profile: { model: 'm1' } });
    assert.deepEqual(checkCommand(c), []);
    const r = spawnSync(c.cmd, c.args, { input: c.stdin, cwd: tmpDir(), env: { ...process.env, ...c.env }, encoding: 'utf8' });
    return a.parseResult({ stdout: r.stdout, stderr: r.stderr, code: r.status, timedOut: false });
  };
  const ok = run('pass');
  assert.equal(ok.ok, true);
  assert.deepEqual(resultLine(ok.summary), { passed: true, reason: '' });
  assert.equal(ok.usage.costUsd, 0.01);
  assert.ok(ok.usage.inputTokens > 1000, 'the prompt length shows up in the token count');

  const failed = run('fail');
  assert.equal(failed.ok, true, 'the CLI ran fine; the agent reported failure');
  assert.deepEqual(resultLine(failed.summary), { passed: false, reason: '2 tests still fail' });

  const crashed = run('crash');
  assert.equal(crashed.ok, false);
  assert.match(crashed.error, /authentication required/);
});

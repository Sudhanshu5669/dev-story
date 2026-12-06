import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, isClaimable, columnOf } from '../shared/reducer.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const run = (...extra) =>
  reduce(
    [
      { type: 'project.init', name: 'demo', prefix: 'D' },
      { type: 'ticket.created', ticket: { id: 'D-1', title: 'Login' } },
      ...extra,
    ].map((e, i) => ({ ts: ts(i), ...e }))
  );
const start = (agent, pid) => ({ type: 'ticket.started', ticketId: 'D-1', agent, instance: `${agent}:${pid}` });
const attempt = (agent, pid, outcome, extra = {}) => ({ type: 'ticket.attempt', ticketId: 'D-1', agent, instance: `${agent}:${pid}`, outcome, ...extra });

test('attempts: a failed attempt is recorded, counted, and puts the ticket back in the pool', () => {
  const usage = { inputTokens: 1200, outputTokens: 300, costUsd: 0.02 };
  const s = run(start('gemini', 1), attempt('gemini', 1, 'failed', { reason: '2 tests fail', usage, durationMs: 41000 }));
  const t = s.tickets['D-1'];
  assert.equal(t.attempts.length, 1);
  assert.deepEqual(t.attempts[0], { ts: ts(3), agent: 'gemini', instance: 'gemini:1', outcome: 'failed', reason: '2 tests fail', usage, durationMs: 41000 });
  assert.equal(t.failures, 1);
  assert.equal(t.claimedBy, null, 'the claim is released');
  assert.equal(t.status, 'todo');
  assert.deepEqual(s.inProgress, []);
  assert.ok(isClaimable(s, t));
  assert.match(s.feed.at(-1).text, /gemini's attempt at D-1 failed — 2 tests fail/);
});

test('attempts: a passed attempt does not count as a failure or move the ticket', () => {
  const s = run(start('codex', 1), attempt('codex', 1, 'passed'), { type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's' } });
  const t = s.tickets['D-1'];
  assert.equal(t.failures, 0);
  assert.equal(t.attempts[0].outcome, 'passed');
  assert.equal(t.status, 'done');
});

test('attempts: a rejected review reopens a finished ticket', () => {
  const s = run(
    start('codex', 1),
    { type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's' } },
    attempt('codex', 1, 'rejected', { reason: 'reviewer: no input validation' })
  );
  const t = s.tickets['D-1'];
  assert.equal(t.status, 'todo');
  assert.equal(t.completedAt, null);
  assert.equal(t.reopened, 1);
  assert.equal(columnOf(s, t), 'ready');
  assert.match(s.feed.at(-1).text, /was rejected in review — reviewer: no input validation/);
});

test('attempts: failures accumulate across agents; unknown outcomes count as errors', () => {
  const s = run(start('gemini', 1), attempt('gemini', 1, 'timeout'), start('codex', 2), attempt('codex', 2, 'exploded'));
  const t = s.tickets['D-1'];
  assert.equal(t.failures, 2);
  assert.deepEqual(t.attempts.map((a) => [a.agent, a.outcome]), [['gemini', 'timeout'], ['codex', 'error']]);
});

test('attempts: a blocked ticket stays blocked after a failure', () => {
  const s = run(start('codex', 1), { type: 'ticket.status', ticketId: 'D-1', status: 'blocked', reason: 'needs API key' }, attempt('codex', 1, 'failed'));
  assert.equal(s.tickets['D-1'].status, 'blocked');
  assert.equal(s.tickets['D-1'].failures, 1);
});

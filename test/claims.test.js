import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, isClaimable } from '../shared/reducer.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const base = [
  { type: 'project.init', name: 'demo', prefix: 'D' },
  { type: 'ticket.created', ticket: { id: 'D-1', title: 'Add login' } },
  { type: 'ticket.created', ticket: { id: 'D-2', title: 'Add logout', dependsOn: ['D-1'] } },
];
const claim = (ticketId, agent, pid) => ({ type: 'ticket.claimed', ticketId, agent, instance: `${agent}:${pid}` });
const run = (...extra) => reduce([...base, ...extra].map((e, i) => ({ ts: ts(i), ...e })));

test('claims: the first claim in the log wins and later ones are recorded as lost', () => {
  const s = run(claim('D-1', 'codex', 1), claim('D-1', 'claude', 2));
  const t = s.tickets['D-1'];
  assert.equal(t.claimedBy.agent, 'codex');
  assert.equal(t.claimedBy.instance, 'codex:1');
  assert.ok(t.history.some((h) => h.kind === 'claim-lost' && /claude lost the claim to codex/.test(h.text)));
  assert.equal(isClaimable(s, t), false);
});

test('claims: the same session claiming twice changes nothing', () => {
  const s = run(claim('D-1', 'codex', 1), claim('D-1', 'codex', 1));
  const t = s.tickets['D-1'];
  assert.equal(t.claimedBy.instance, 'codex:1');
  assert.equal(t.history.filter((h) => h.kind === 'claim-lost').length, 0);
});

test('claims: two sessions of the same agent are still different claimants', () => {
  const s = run(claim('D-1', 'claude', 1), claim('D-1', 'claude', 2));
  assert.equal(s.tickets['D-1'].claimedBy.instance, 'claude:1');
});

test('claims: only the holder releases, unless the release is forced', () => {
  let s = run(claim('D-1', 'codex', 1), { type: 'ticket.released', ticketId: 'D-1', instance: 'claude:2' });
  assert.equal(s.tickets['D-1'].claimedBy.agent, 'codex', 'a stranger cannot release');

  s = run(claim('D-1', 'codex', 1), { type: 'ticket.released', ticketId: 'D-1', instance: 'codex:1', reason: 'tests failed' });
  assert.equal(s.tickets['D-1'].claimedBy, null);
  assert.ok(isClaimable(s, s.tickets['D-1']));
  assert.match(s.feed.at(-1).text, /codex released D-1 — tests failed/);

  s = run(claim('D-1', 'codex', 1), { type: 'ticket.released', ticketId: 'D-1', reason: 'agent crashed' });
  assert.equal(s.tickets['D-1'].claimedBy, null, 'a release with no instance is forced');
});

test('claims: completion, cancel and reopen clear the claim; closed tickets cannot be claimed', () => {
  let s = run(claim('D-1', 'codex', 1), { type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's' } });
  assert.equal(s.tickets['D-1'].claimedBy, null);

  s = run(claim('D-1', 'codex', 1), { type: 'ticket.status', ticketId: 'D-1', status: 'cancelled', reason: 'not needed' });
  assert.equal(s.tickets['D-1'].claimedBy, null);
  s = run({ type: 'ticket.status', ticketId: 'D-1', status: 'cancelled' }, claim('D-1', 'codex', 1));
  assert.equal(s.tickets['D-1'].claimedBy, null);

  s = run(
    { type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's' } },
    { type: 'ticket.status', ticketId: 'D-1', status: 'todo', reason: 'bug found' },
    claim('D-1', 'claude', 3),
    { type: 'ticket.status', ticketId: 'D-1', status: 'todo', reason: 'rescoped' }
  );
  assert.equal(s.tickets['D-1'].claimedBy, null);
});

test('claims: a ticket whose dependencies are open is not claimable, and replay is deterministic', () => {
  const evs = [claim('D-1', 'codex', 1), claim('D-1', 'claude', 2)];
  const s = run(...evs);
  assert.equal(isClaimable(s, s.tickets['D-2']), false);
  assert.deepEqual(run(...evs).tickets['D-1'].claimedBy, s.tickets['D-1'].claimedBy);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, buildOrder, isClaimable } from '../shared/reducer.js';
import { normalizeProfiles } from '../shared/agents.js';
import { effectiveTier, pickTicket, chooseAgent, canTake } from '../shared/routing.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const board = (tickets, extra = []) =>
  reduce(
    [
      { type: 'project.init', name: 'demo', prefix: 'D' },
      ...tickets.map((ticket) => ({ type: 'ticket.created', ticket })),
      ...extra,
    ].map((e, i) => ({ ts: ts(i), ...e }))
  );
const fail = (ticketId, agent) => ({ type: 'ticket.attempt', ticketId, agent, instance: `${agent}:1`, outcome: 'failed' });

const { profiles } = normalizeProfiles([
  { id: 'opus', cli: 'claude', tier: 3, cost: { inputPerMTok: 5, outputPerMTok: 25 } },
  { id: 'codex', cli: 'codex', tier: 2, cost: 'subscription' },
  { id: 'sonnet', cli: 'claude', tier: 2, cost: { inputPerMTok: 3, outputPerMTok: 15 } },
  { id: 'flash', cli: 'gemini', tier: 1, cost: { inputPerMTok: 0.3, outputPerMTok: 2.5 }, parallel: 2 },
  { id: 'byhand', tier: 3 }, // no cli: can claim work, can't be launched
]);
const P = Object.fromEntries(profiles.map((p) => [p.id, p]));

// D-1 interface (default 3) → D-2 implementation (2) and D-3 docs (1), both ready once D-1 is done.
const tickets = [
  { id: 'D-1', title: 'Contract', type: 'interface' },
  { id: 'D-2', title: 'Impl', type: 'implementation', dependsOn: ['D-1'] },
  { id: 'D-3', title: 'Docs', type: 'docs', dependsOn: ['D-1'] },
  { id: 'D-4', title: 'Tests', type: 'test' },
];
const done1 = { type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's' } };

test('routing: effective tier rises one step per 2 failures and stops at 3', () => {
  const s = board(tickets, [fail('D-4', 'flash'), fail('D-4', 'flash'), fail('D-2', 'codex'), fail('D-2', 'codex'), fail('D-2', 'sonnet'), fail('D-2', 'sonnet')]);
  assert.equal(effectiveTier(s.tickets['D-3']), 1);
  assert.equal(effectiveTier(s.tickets['D-4']), 2, 'tier 1 + 2 failures');
  assert.equal(effectiveTier(s.tickets['D-2']), 3, 'tier 2 + 4 failures would be 4; capped');
  assert.equal(effectiveTier(s.tickets['D-4'], { every: 1 }), 3, 'the step size is a parameter');
});

test('routing: tier gating, and no profile means no gating', () => {
  const s = board(tickets);
  assert.equal(canTake(P.flash, s.tickets['D-1']), false);
  assert.equal(canTake(P.opus, s.tickets['D-1']), true);
  assert.equal(canTake(null, s.tickets['D-1']), true);
});

test('routing: pickTicket gives strong agents the hardest work they can do, weak agents what fits', () => {
  const s = board(tickets, [done1]); // ready: D-2 (tier 2), D-3 (tier 1), D-4 (tier 1)
  assert.equal(pickTicket(s, P.opus).id, 'D-2');
  assert.equal(pickTicket(s, P.flash).id, 'D-4', 'tier 1 tickets in build order: tests come before docs');
  const firstReady = buildOrder(s).find((id) => isClaimable(s, s.tickets[id]));
  assert.equal(pickTicket(s, null).id, firstReady, 'no profile: plain build order');
});

test('routing: pickTicket skips claimed tickets and returns null when nothing fits', () => {
  const s = board(tickets); // only D-1 (tier 3) and D-4 (tier 1) ready
  const claimed = board(tickets, [{ type: 'ticket.claimed', ticketId: 'D-4', agent: 'flash', instance: 'flash:1' }]);
  assert.equal(pickTicket(claimed, P.flash), null, 'D-4 is held and D-1 is too hard');
  assert.equal(pickTicket(s, P.sonnet).id, 'D-4');
});

test('routing: chooseAgent picks the cheapest tier that fits, then the lower price', () => {
  const s = board(tickets, [done1]);
  let r = chooseAgent(s, s.tickets['D-3'], profiles);
  assert.equal(r.agent.id, 'flash');
  assert.match(r.reason, /needs tier 1; flash is the cheapest tier that fits/);

  r = chooseAgent(s, s.tickets['D-2'], profiles);
  assert.equal(r.agent.id, 'codex', 'tier 2: the subscription is cheaper per ticket than sonnet');
  assert.match(r.reason, /cheaper than sonnet/);
});

test('routing: chooseAgent respects capacity, launchability and exclusions', () => {
  const s = board(tickets, [done1]);
  assert.equal(chooseAgent(s, s.tickets['D-3'], profiles, { busy: { flash: 2 } }).agent.id, 'codex', 'flash is full; next weakest strong enough');
  const none = chooseAgent(s, s.tickets['D-1'], profiles, { busy: { opus: 1 } });
  assert.equal(none.agent, null, 'byhand is tier 3 but has no cli');
  assert.match(none.reason, /every agent strong enough is busy/);
  assert.equal(chooseAgent(s, s.tickets['D-1'], profiles, { launchableOnly: false, busy: { opus: 1 } }).agent.id, 'byhand');
  assert.equal(chooseAgent(s, s.tickets['D-2'], profiles, { exclude: ['codex'] }).agent.id, 'sonnet');
});

test('routing: after failures a ticket escalates, and a same-tier agent that failed it goes last', () => {
  const s1 = board(tickets, [done1, fail('D-3', 'flash')]);
  const r1 = chooseAgent(s1, s1.tickets['D-3'], profiles, { busy: { flash: 0 } });
  assert.equal(r1.agent.id, 'flash', 'one failure: still tier 1');

  const s2 = board(tickets, [done1, fail('D-3', 'flash'), fail('D-3', 'flash')]);
  const r2 = chooseAgent(s2, s2.tickets['D-3'], profiles);
  assert.equal(r2.agent.id, 'codex');
  assert.match(r2.reason, /needs tier 2 \(escalated from tier 1 after 2 failed attempts\)/);

  const s3 = board(tickets, [done1, fail('D-2', 'codex')]);
  const priced = profiles.map((p) => (p.id === 'codex' ? { ...p, cost: { inputPerMTok: 3, outputPerMTok: 15 } } : p));
  const r3 = chooseAgent(s3, s3.tickets['D-2'], priced);
  assert.equal(r3.agent.id, 'sonnet', 'same tier and price: the one that has not failed it');
  assert.match(r3.reason, /codex already failed it/);
});

test('routing: no agent strong enough is reported, not thrown', () => {
  const s = board(tickets);
  const r = chooseAgent(s, s.tickets['D-1'], [P.flash, P.codex]);
  assert.equal(r.agent, null);
  assert.match(r.reason, /needs tier 3, and no launchable agent is that strong/);
});


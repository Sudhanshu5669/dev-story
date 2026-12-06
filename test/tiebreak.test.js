import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce } from '../shared/reducer.js';
import { normalizeProfiles } from '../shared/agents.js';
import { scoreboard } from '../shared/scoreboard.js';
import { chooseAgent, expectedCostPerPass } from '../shared/routing.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const { profiles } = normalizeProfiles([
  { id: 'cheap', cli: 'codex', tier: 2, cost: { inputPerMTok: 1, outputPerMTok: 4 } },
  { id: 'pricey', cli: 'gemini', tier: 2, cost: { inputPerMTok: 2, outputPerMTok: 8 } },
  { id: 'strong', cli: 'claude', tier: 3, cost: { inputPerMTok: 5, outputPerMTok: 25 } },
]);

// History on 'feature' tickets: n attempts each, `passes` of them passed, each attempt using 100k in / 10k out.
function history(spec) {
  const events = [{ type: 'project.init', name: 'demo', prefix: 'H' }];
  let i = 0;
  for (const [agent, n, passes] of spec) {
    for (let k = 0; k < n; k++) {
      const id = `H-${++i}`;
      events.push({ type: 'ticket.created', ticket: { id, title: id, type: 'feature' } });
      events.push({ type: 'ticket.attempt', ticketId: id, agent, outcome: k < passes ? 'passed' : 'failed', usage: { inputTokens: 100_000, outputTokens: 10_000 } });
    }
  }
  events.push({ type: 'ticket.created', ticket: { id: 'NEW', title: 'next feature', type: 'feature', tier: 2 } });
  const s = reduce(events.map((e, j) => ({ ts: ts(j), ...e })));
  return { s, t: s.tickets.NEW, board: scoreboard(s, profiles) };
}

test('tie-break: below the history threshold the plain cheapest-fit rule applies', () => {
  const { s, t, board } = history([['cheap', 4, 1], ['pricey', 4, 4]]);
  const r = chooseAgent(s, t, profiles, { board });
  assert.equal(r.agent.id, 'cheap');
  assert.equal(r.scored, false);
  assert.match(r.reason, /cheaper than pricey/);
});

test('tie-break: with enough history, the better pass-rate-per-cost wins over list price', () => {
  // cheap: $0.14 per attempt, passes 1 of 5 -> $0.70 per pass. pricey: $0.28 per attempt, 5 of 5 -> $0.28 per pass.
  const { s, t, board } = history([['cheap', 5, 1], ['pricey', 5, 5]]);
  const r = chooseAgent(s, t, profiles, { board });
  assert.equal(r.agent.id, 'pricey');
  assert.equal(r.scored, true);
  assert.match(r.reason, /scoreboard decided: pricey passes 100% of feature tickets \(5 attempts\) at ~\$0\.28 per pass, vs cheap passes 20% of feature tickets \(5 attempts\) at ~\$0\.70 per pass/);
  assert.ok(Math.abs(expectedCostPerPass(board.agents.find((a) => a.agent === 'cheap'), 'feature').usd - 0.7) < 1e-9);
});

test('tie-break: when the cheap agent is also reliable, it keeps the ticket', () => {
  const { s, t, board } = history([['cheap', 5, 4], ['pricey', 5, 5]]);
  const r = chooseAgent(s, t, profiles, { board });
  assert.equal(r.agent.id, 'cheap', '$0.175 per pass beats $0.28');
  assert.equal(r.scored, true);
});

test('tie-break: the tier rule is never overridden by a great score', () => {
  // strong is perfect and cheap per pass would not matter: a tier-2 ticket goes to a tier-2 agent.
  const { s, t, board } = history([['cheap', 5, 1], ['pricey', 5, 1], ['strong', 9, 9]]);
  const r = chooseAgent(s, t, profiles, { board });
  assert.equal(r.agent.tier, 2);
  assert.notEqual(r.agent.id, 'strong');
});

test('tie-break: history on another ticket type does not count', () => {
  const { s, board } = history([['cheap', 5, 1], ['pricey', 5, 5]]);
  const docs = { ...s.tickets.NEW, type: 'docs' };
  assert.equal(chooseAgent(s, docs, profiles, { board }).agent.id, 'cheap');
});

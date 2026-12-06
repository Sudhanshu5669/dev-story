import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce } from '../shared/reducer.js';
import { normalizeProfiles } from '../shared/agents.js';
import { scoreboard, attemptCost, median, ticketSpend, combineBasis } from '../shared/scoreboard.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const ticket = (id, type) => ({ type: 'ticket.created', ticket: { id, title: id, type } });
const attempt = (ticketId, agent, outcome, usage = null, durationMs) => ({ type: 'ticket.attempt', ticketId, agent, outcome, usage, durationMs });
const state = (...events) => reduce([{ type: 'project.init', name: 'demo', prefix: 'D' }, ...events].map((e, i) => ({ ts: ts(i), ...e })));

const { profiles } = normalizeProfiles([
  { id: 'claude', cli: 'claude', tier: 3, cost: { inputPerMTok: 5, outputPerMTok: 25 } },
  { id: 'codex', cli: 'codex', tier: 2, cost: { inputPerMTok: 1, outputPerMTok: 8 } },
  { id: 'gemini', cli: 'gemini', tier: 2, cost: 'subscription' },
]);
const byId = (b) => Object.fromEntries(b.agents.map((a) => [a.agent, a]));

test('scoreboard: an empty board', () => {
  const b = scoreboard(state(), profiles);
  assert.deepEqual(b, { agents: [], totals: { attempts: 0, passed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }, empty: true });
});

test('cost: reported dollars win, then the price table, then subscription, else unknown', () => {
  const codex = profiles[1];
  assert.deepEqual(attemptCost(codex, { inputTokens: 1_000_000, outputTokens: 100_000, costUsd: 0.5 }), { usd: 0.5, basis: 'reported' });
  assert.deepEqual(attemptCost(codex, { inputTokens: 1_000_000, outputTokens: 100_000 }), { usd: 1 + 0.8, basis: 'estimated' });
  assert.deepEqual(attemptCost(profiles[2], { inputTokens: 5 }), { usd: 0, basis: 'subscription' });
  assert.deepEqual(attemptCost(null, { inputTokens: 5 }), { usd: null, basis: 'unknown' });
  assert.deepEqual(attemptCost(codex, null), { usd: null, basis: 'unknown' });
});

test('scoreboard: pass-rate, first-try and hand-off math', () => {
  const s = state(
    ticket('D-1', 'feature'), ticket('D-2', 'feature'), ticket('D-3', 'test'),
    // D-1: codex fails twice, claude finishes it (escalation)
    attempt('D-1', 'codex', 'failed'), attempt('D-1', 'codex', 'timeout'), attempt('D-1', 'claude', 'passed'),
    // D-2: codex passes first try
    attempt('D-2', 'codex', 'passed'),
    // D-3: codex passes, review rejects, codex passes again
    attempt('D-3', 'codex', 'passed'), attempt('D-3', 'codex', 'rejected'), attempt('D-3', 'codex', 'passed'),
  );
  const { codex, claude } = byId(scoreboard(s, profiles));
  assert.equal(codex.attempts, 6);
  assert.equal(codex.passed, 3);
  assert.equal(codex.passRate, 3 / 6);
  assert.deepEqual(codex.outcomes, { passed: 3, failed: 1, timeout: 1, rejected: 1, error: 0 });
  assert.equal(codex.tickets, 3);
  assert.equal(codex.firstTryPasses, 1, 'only D-2: D-1 failed first, D-3 was rejected');
  assert.equal(codex.firstTryRate, 1 / 3);
  assert.equal(codex.handedOff, 1, 'D-1 was finished by claude');
  assert.equal(codex.rejectionRate, 1 / 4);
  assert.deepEqual(codex.byType, { feature: { attempts: 3, passed: 1 }, test: { attempts: 3, passed: 2 } });
  assert.deepEqual([claude.firstTryRate, claude.handedOff, claude.tier], [1, 0, 3]);
});

test('scoreboard: cost from reported and estimated numbers, cost per pass, median time, sorting', () => {
  const s = state(
    ticket('D-1', 'feature'), ticket('D-2', 'feature'), ticket('D-3', 'docs'),
    attempt('D-1', 'claude', 'passed', { inputTokens: 40000, outputTokens: 2000, costUsd: 0.3 }, 60_000),
    attempt('D-2', 'codex', 'failed', { inputTokens: 100_000, outputTokens: 10_000 }, 30_000),
    attempt('D-2', 'codex', 'passed', { inputTokens: 100_000, outputTokens: 10_000 }, 50_000),
    attempt('D-3', 'codex', 'passed', { inputTokens: 100_000, outputTokens: 10_000 }, 70_000),
    attempt('D-3', 'gemini', 'error', { inputTokens: 9, outputTokens: 1 }),
    attempt('D-3', 'mystery', 'failed', { inputTokens: 9, outputTokens: 1 }),
  );
  const b = scoreboard(s, profiles);
  const { claude, codex, gemini, mystery } = byId(b);
  assert.deepEqual([claude.costUsd, claude.costBasis, claude.costPerPass, claude.medianMs], [0.3, 'reported', 0.3, 60_000]);
  const perAttempt = (100_000 * 1 + 10_000 * 8) / 1e6; // $0.18
  assert.ok(Math.abs(codex.costUsd - 3 * perAttempt) < 1e-9, 'the failed attempt costs money too');
  assert.equal(codex.costBasis, 'estimated');
  assert.ok(Math.abs(codex.costPerPass - (3 * perAttempt) / 2) < 1e-9);
  assert.equal(codex.medianMs, 50_000);
  assert.deepEqual([gemini.costUsd, gemini.costBasis], [0, 'subscription']);
  assert.deepEqual([mystery.costUsd, mystery.costBasis, mystery.costPerPass], [null, 'unknown', null]);
  assert.deepEqual(b.agents.map((a) => a.agent), ['codex', 'claude', 'gemini', 'mystery'], 'most passes first, then cheapest per pass');
  assert.equal(b.totals.attempts, 6);
  assert.equal(b.totals.passed, 3);
  assert.equal(median([3, 1, 2, 10]), 2.5);
});

// ---- ticketSpend: one ticket's agents and cost (DEV-27) ----

test('combineBasis: one, none, mixed, partial', () => {
  assert.equal(combineBasis([]), 'unknown');
  assert.equal(combineBasis(['estimated', 'estimated']), 'estimated');
  assert.equal(combineBasis(['reported', 'estimated']), 'mixed');
  assert.equal(combineBasis(['reported', 'unknown']), 'partial');
});

test('ticketSpend: an escalated ticket sums every attempt and names the finisher', () => {
  const s = state(
    ticket('D-1', 'feature'),
    attempt('D-1', 'codex', 'failed', { inputTokens: 1_000_000, outputTokens: 0 }), // ~$1 estimated
    attempt('D-1', 'claude', 'passed', { inputTokens: 10, outputTokens: 10, costUsd: 0.5 }), // $0.50 reported
    { type: 'ticket.status', ticketId: 'D-1', status: 'done' },
  );
  const r = ticketSpend(s.tickets['D-1'], profiles);
  assert.deepEqual(r.agents, ['codex', 'claude']);
  assert.equal(r.finisher, 'claude');
  assert.equal(r.holder, null);
  assert.equal(r.attempts, 2);
  assert.equal(r.costUsd, 1.5);
  assert.equal(r.basis, 'mixed');
  assert.deepEqual(r.perAgent.codex, { attempts: 1, costUsd: 1, basis: 'estimated' });
  assert.deepEqual(r.perAgent.claude, { attempts: 1, costUsd: 0.5, basis: 'reported' });
});

test('ticketSpend: subscription, unknown and partial prices', () => {
  const s = state(
    ticket('D-1', 'test'), ticket('D-2', 'test'), ticket('D-3', 'test'),
    attempt('D-1', 'gemini', 'passed', { inputTokens: 500, outputTokens: 50 }),
    attempt('D-2', 'someone', 'passed', { inputTokens: 500, outputTokens: 50 }), // no profile, no price
    attempt('D-3', 'someone', 'failed', { inputTokens: 500, outputTokens: 50 }),
    attempt('D-3', 'codex', 'passed', { inputTokens: 1_000_000, outputTokens: 0 }),
  );
  const sub = ticketSpend(s.tickets['D-1'], profiles);
  assert.equal(sub.basis, 'subscription');
  assert.equal(sub.costUsd, 0);
  const unknown = ticketSpend(s.tickets['D-2'], profiles);
  assert.equal(unknown.basis, 'unknown');
  assert.equal(unknown.costUsd, null);
  const partial = ticketSpend(s.tickets['D-3'], profiles);
  assert.equal(partial.basis, 'partial'); // $1 is a floor: one attempt has no price
  assert.equal(partial.costUsd, 1);
});

test('ticketSpend: an open ticket reports its holder, not a finisher; no attempts means no cost', () => {
  const s = state(
    ticket('D-1', 'feature'),
    { type: 'ticket.claimed', ticketId: 'D-1', agent: 'codex', instance: 'codex:1' },
  );
  const r = ticketSpend(s.tickets['D-1'], profiles);
  assert.equal(r.holder, 'codex');
  assert.equal(r.finisher, null);
  assert.deepEqual(r.agents, []);
  assert.equal(r.costUsd, null);
  assert.equal(r.basis, 'unknown');
});

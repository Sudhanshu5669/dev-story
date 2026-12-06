// Who should do which ticket. Pure rules over board state and agent profiles, shared by
// claim_next (an agent asks "what should I do?") and the runner (a ticket asks "who should do me?").
//
// The policy, from the research: route up front by tier (cheap, explainable), then escalate
// on failure (tests and reviews are a reliable failure signal). Risky tickets start high
// (their default tier is 3), so a cascade never starts a contract on the cheapest model.

import { MAX_TIER, ticketTier } from './agents.js';
import { buildOrder, isClaimable } from './reducer.js';

/** Every this many failed attempts, a ticket needs one tier stronger. */
export const ESCALATE_EVERY = 2;

/** The tier a ticket needs now: its planned tier, raised by its failures, capped at the top. */
export function effectiveTier(t, { every = ESCALATE_EVERY } = {}) {
  return Math.min(MAX_TIER, ticketTier(t) + Math.floor((t.failures || 0) / every));
}

/** Can an agent with this profile take this ticket? No profile means no gating (today's behaviour). */
export function canTake(profile, t, opts) {
  return !profile || profile.tier >= effectiveTier(t, opts);
}

/**
 * The next ticket for an agent asking for work: claimable, within its tier, the hardest it can
 * handle first (so strong agents take strong work and leave light work to cheap agents), then
 * build order. Null when nothing fits.
 */
export function pickTicket(s, profile, opts) {
  const order = buildOrder(s);
  const pos = new Map(order.map((id, i) => [id, i]));
  const fits = order.map((id) => s.tickets[id]).filter((t) => isClaimable(s, t) && canTake(profile, t, opts));
  if (!profile) return fits[0] || null;
  fits.sort((a, b) => effectiveTier(b, opts) - effectiveTier(a, opts) || pos.get(a.id) - pos.get(b.id));
  return fits[0] || null;
}

/** Rough price per million tokens, for ordering only. Subscriptions cost nothing extra per ticket; unknown prices sort last. */
export function priceRank(p) {
  if (p.cost === 'subscription') return 0;
  if (p.cost) return p.cost.inputPerMTok + p.cost.outputPerMTok;
  return Infinity;
}

export const MIN_HISTORY = 5;

/**
 * What one passed ticket of this type is expected to cost with this agent, from the scoreboard:
 * (its average measured cost per attempt) / (its pass rate on this ticket type).
 * null until it has `minAttempts` attempts on the type and a known cost, so new agents and
 * unpriced agents fall back to the plain price rule.
 */
export function expectedCostPerPass(row, type, { minAttempts = MIN_HISTORY } = {}) {
  const bt = row?.byType?.[type];
  if (!bt || bt.attempts < minAttempts) return null;
  if (row.costUsd == null || row.costBasis === 'unknown' || row.costBasis === 'partial') return null;
  const passRate = bt.passed / bt.attempts;
  const perAttempt = row.attempts ? row.costUsd / row.attempts : 0;
  return { usd: passRate ? perAttempt / passRate : Infinity, passRate, attempts: bt.attempts };
}

/**
 * The agent a ticket should go to: the weakest tier that is strong enough (cheapest fit), with
 * a free slot, then the lowest price, then whoever has failed this ticket least. When a
 * scoreboard is given and the agents tied on tier have enough history on this ticket type, the
 * one with the lowest expected cost per passed ticket wins instead of the lowest list price.
 * The tier rule is never overridden. Returns the profile and a sentence saying why, for
 * `devstory run --dry-run`.
 * @param {object} s board state
 * @param {object} t ticket
 * @param {object[]} profiles
 * @param {{ busy?: Record<string, number>, exclude?: string[], launchableOnly?: boolean, every?: number, board?: object, minAttempts?: number }} [opts]
 * @returns {{ agent: object | null, reason: string, scored?: boolean }}
 */
export function chooseAgent(s, t, profiles, { busy = {}, exclude = [], launchableOnly = true, every, board = null, minAttempts = MIN_HISTORY } = {}) {
  const need = effectiveTier(t, { every });
  const escalated = need > ticketTier(t) ? ` (escalated from tier ${ticketTier(t)} after ${t.failures} failed attempts)` : '';
  const pool = profiles.filter((p) => (!launchableOnly || p.cli) && !exclude.includes(p.id));
  const strong = pool.filter((p) => p.tier >= need);
  if (!strong.length) return { agent: null, reason: `needs tier ${need}${escalated}, and no ${launchableOnly ? 'launchable ' : ''}agent is that strong` };
  const free = strong.filter((p) => (busy[p.id] || 0) < p.parallel);
  if (!free.length) return { agent: null, reason: `needs tier ${need}${escalated}; every agent strong enough is busy` };
  const failedHere = (p) => (t.attempts || []).filter((a) => a.agent === p.id && a.outcome !== 'passed').length;
  const ranked = [...free].sort((a, b) => a.tier - b.tier || priceRank(a) - priceRank(b) || failedHere(a) - failedHere(b));
  const agent = ranked[0];
  const bits = [`needs tier ${need}${escalated}`];

  // Tie-breaker: among the agents on the chosen tier, evidence beats list price, but only when
  // the plain pick itself has enough history to compare (otherwise it's how it earns some).
  const type = t.type || 'other';
  const rowOf = (p) => board?.agents?.find((r) => r.agent === p.id);
  const peers = ranked.filter((p) => p.tier === agent.tier);
  const scored = peers.map((p) => ({ p, e: expectedCostPerPass(rowOf(p), type, { minAttempts }) })).filter((x) => x.e);
  if (scored.length > 1 && scored.some((x) => x.p === agent)) {
    scored.sort((a, b) => a.e.usd - b.e.usd || b.e.passRate - a.e.passRate);
    const [best, next] = scored;
    const describe = (x) => `${x.p.id} passes ${Math.round(x.e.passRate * 100)}% of ${type} tickets (${x.e.attempts} attempts) at ~$${x.e.usd === Infinity ? '∞' : x.e.usd.toFixed(2)} per pass`;
    bits.push(`${best.p.id} is on the cheapest tier that fits`, `scoreboard decided: ${describe(best)}, vs ${describe(next)}`);
    return { agent: best.p, reason: bits.join('; '), scored: true };
  }

  bits.push(`${agent.id} is the ${agent.tier === need ? 'cheapest tier that fits' : `weakest free agent strong enough (tier ${agent.tier})`}`);
  if (ranked.length > 1 && ranked[1].tier === agent.tier) {
    bits.push(priceRank(agent) < priceRank(ranked[1]) ? `cheaper than ${ranked[1].id}` : failedHere(agent) < failedHere(ranked[1]) ? `${ranked[1].id} already failed it` : `listed before ${ranked[1].id}`);
  }
  return { agent, reason: bits.join('; '), scored: false };
}

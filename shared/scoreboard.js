// The scoreboard: how each agent has actually done on this project, derived from the
// ticket.attempt events already in the log. Nothing new is stored; like every other view,
// it can be recomputed from the events at any time. Pure, so the server, CLI and browser share it.
//
// Per agent: attempts, passed, first-try pass rate, failures by outcome, rejections, tickets
// handed off to another agent, tokens, cost, cost per passed ticket, median duration, and the
// same counts per ticket type.

import { profileFor } from './agents.js';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function median(values) {
  const v = values.filter((x) => num(x) != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

/**
 * The cost of one attempt and where the number came from:
 *   reported      the CLI said how many dollars it spent (Claude)
 *   estimated     tokens × the profile's price per million tokens (Codex, Gemini)
 *   subscription  the profile is on a flat plan: no per-attempt cost
 *   unknown       no reported cost and no price for this agent
 */
export function attemptCost(profile, usage) {
  if (num(usage?.costUsd) != null) return { usd: usage.costUsd, basis: 'reported' };
  const price = profile?.cost;
  if (price === 'subscription') return { usd: 0, basis: 'subscription' };
  if (price && typeof price === 'object' && usage && (num(usage.inputTokens) != null || num(usage.outputTokens) != null)) {
    const usd = ((num(usage.inputTokens) ?? 0) * price.inputPerMTok + (num(usage.outputTokens) ?? 0) * price.outputPerMTok) / 1e6;
    return { usd, basis: 'estimated' };
  }
  return { usd: null, basis: 'unknown' };
}

/**
 * Several attempts' bases folded into one label:
 *   one basis        that basis
 *   none             unknown (nothing measurable happened)
 *   some unknown     partial: the total is a floor, some attempts have no price
 *   otherwise        mixed: e.g. part reported, part estimated
 */
export function combineBasis(bases) {
  const b = [...new Set(bases)];
  if (b.length === 0) return 'unknown';
  if (b.length === 1) return b[0];
  return b.includes('unknown') ? 'partial' : 'mixed';
}

/** Did this attempt use anything we can put a number on? Review verdicts recorded without usage don't. */
const measured = (usage) => num(usage?.costUsd) != null || (num(usage?.inputTokens) ?? 0) > 0 || (num(usage?.outputTokens) ?? 0) > 0;

/**
 * Who worked on one ticket and what it cost.
 * ticketSpend(ticket, profiles) -> {
 *   agents:   agent ids in the order they first tried it (shows the escalation trail)
 *   finisher: who finished it (last attempt passed), else null
 *   holder:   who holds it now (open tickets only), else null
 *   attempts, inputTokens, outputTokens,
 *   costUsd:  sum of known costs, or null when nothing has a price
 *   basis:    reported | estimated | subscription | mixed | partial | unknown
 *   perAgent: { [agent]: { attempts, costUsd, basis } }
 * }
 */
export function ticketSpend(t, profiles = []) {
  const attempts = [...(t?.attempts || [])].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const agents = [];
  const perAgent = {};
  const bases = [];
  let inputTokens = 0;
  let outputTokens = 0;
  let costUsd = 0;

  for (const a of attempts) {
    const id = a.agent || 'agent';
    if (!perAgent[id]) {
      agents.push(id);
      perAgent[id] = { attempts: 0, costUsd: 0, bases: [] };
    }
    const pa = perAgent[id];
    pa.attempts++;
    inputTokens += num(a.usage?.inputTokens) ?? 0;
    outputTokens += num(a.usage?.outputTokens) ?? 0;
    const c = attemptCost(profileFor(profiles, id), a.usage);
    if (c.usd != null) {
      costUsd += c.usd;
      pa.costUsd += c.usd;
    }
    if (measured(a.usage) || c.basis === 'subscription') {
      bases.push(c.basis);
      pa.bases.push(c.basis);
    }
  }

  const priced = (basis, usd) => (basis === 'unknown' ? null : usd);
  for (const id of agents) {
    const pa = perAgent[id];
    const basis = combineBasis(pa.bases);
    perAgent[id] = { attempts: pa.attempts, costUsd: priced(basis, pa.costUsd), basis };
  }
  const last = attempts[attempts.length - 1];
  const open = t && !['done', 'cancelled'].includes(t.status);
  const basis = combineBasis(bases);
  return {
    agents,
    finisher: last?.outcome === 'passed' && !open ? last.agent || 'agent' : null,
    holder: open && t.claimedBy ? t.claimedBy.agent : null,
    attempts: attempts.length,
    inputTokens,
    outputTokens,
    costUsd: priced(basis, costUsd),
    basis,
    perAgent,
  };
}

function blank(id, profile) {
  return {
    agent: id,
    tier: profile?.tier ?? null,
    vendor: profile?.vendor ?? null,
    attempts: 0,
    passed: 0,
    outcomes: { passed: 0, failed: 0, timeout: 0, rejected: 0, error: 0 },
    tickets: 0, // distinct tickets attempted
    firstTryPasses: 0, // tickets where this agent's first attempt passed and was never rejected
    handedOff: 0, // tickets this agent failed that another agent later finished
    inputTokens: 0,
    outputTokens: 0,
    costUsd: 0,
    costBasis: new Set(),
    durations: [],
    byType: {},
  };
}

/**
 * scoreboard(state, profiles) -> { agents: [...], totals, empty }
 * Agents are sorted by passed tickets, then by cheapest cost per pass.
 */
export function scoreboard(s, profiles = []) {
  const rows = new Map();
  const row = (id) => {
    if (!rows.has(id)) rows.set(id, blank(id, profileFor(profiles, id)));
    return rows.get(id);
  };

  for (const t of Object.values(s.tickets || {})) {
    const attempts = [...(t.attempts || [])].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
    if (!attempts.length) continue;
    const type = t.type || 'other';
    const perAgent = new Map(); // agent -> its outcomes on this ticket, in order

    for (const a of attempts) {
      const id = a.agent || 'agent';
      const r = row(id);
      r.attempts++;
      r.outcomes[a.outcome] = (r.outcomes[a.outcome] || 0) + 1;
      if (a.outcome === 'passed') r.passed++;
      const bt = (r.byType[type] ||= { attempts: 0, passed: 0 });
      bt.attempts++;
      if (a.outcome === 'passed') bt.passed++;

      r.inputTokens += num(a.usage?.inputTokens) ?? 0;
      r.outputTokens += num(a.usage?.outputTokens) ?? 0;
      const c = attemptCost(profileFor(profiles, id), a.usage);
      if (c.usd != null) r.costUsd += c.usd;
      // An attempt that used nothing measurable (e.g. a review verdict recorded without usage) says nothing about cost.
      if (measured(a.usage) || c.basis === 'subscription') r.costBasis.add(c.basis);
      if (num(a.durationMs) != null) r.durations.push(a.durationMs);

      if (!perAgent.has(id)) perAgent.set(id, []);
      perAgent.get(id).push(a.outcome);
    }

    // Who finished it: the last passed attempt, if it wasn't rejected afterwards.
    const last = attempts[attempts.length - 1];
    const finisher = last.outcome === 'passed' ? last.agent || 'agent' : null;
    for (const [id, outcomes] of perAgent) {
      const r = row(id);
      r.tickets++;
      if (outcomes[0] === 'passed' && !outcomes.includes('rejected')) r.firstTryPasses++;
      if (finisher && finisher !== id && outcomes.some((o) => o !== 'passed')) r.handedOff++;
    }
  }

  const agents = [...rows.values()].map((r) => {
    const costBasis = combineBasis(r.costBasis);
    const unpriced = costBasis === 'unknown';
    return {
      ...r,
      firstTryRate: r.tickets ? r.firstTryPasses / r.tickets : null,
      passRate: r.attempts ? r.passed / r.attempts : null,
      rejectionRate: r.passed + r.outcomes.rejected ? r.outcomes.rejected / (r.passed + r.outcomes.rejected) : null,
      costBasis,
      costUsd: unpriced ? null : r.costUsd,
      costPerPass: r.passed && !unpriced ? r.costUsd / r.passed : null,
      medianMs: median(r.durations),
      durations: undefined,
    };
  });
  agents.sort((a, b) => b.passed - a.passed || (a.costPerPass ?? Infinity) - (b.costPerPass ?? Infinity) || a.agent.localeCompare(b.agent));

  const totals = agents.reduce(
    (t, a) => ({
      attempts: t.attempts + a.attempts,
      passed: t.passed + a.passed,
      inputTokens: t.inputTokens + a.inputTokens,
      outputTokens: t.outputTokens + a.outputTokens,
      costUsd: t.costUsd + (a.costUsd ?? 0),
    }),
    { attempts: 0, passed: 0, inputTokens: 0, outputTokens: 0, costUsd: 0 }
  );
  return { agents, totals, empty: agents.length === 0 };
}

// ---- formatting, shared by `devstory scores` and the board so both print the same numbers ----

export const fmtTok = (n = 0) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n || 0));
export const fmtDur = (ms) => (ms == null ? '-' : ms >= 60000 ? `${Math.round(ms / 60000)} min` : `${Math.round(ms / 1000)} s`);
export const fmtPct = (r) => (r == null ? '-' : `${Math.round(r * 100)}%`);
export function fmtUsd(usd, basis = 'reported') {
  if (basis === 'subscription') return 'plan';
  if (usd == null) return '?';
  const v = usd < 0.01 && usd > 0 ? usd.toFixed(4) : usd.toFixed(2);
  return `${basis === 'estimated' ? '~' : ''}$${v}${basis === 'partial' ? '+?' : ''}`;
}

export const SCORE_COLUMNS = [
  ['Agent', (a) => a.agent],
  ['Tier', (a) => (a.tier == null ? '-' : String(a.tier))],
  ['Passed', (a) => `${a.passed}/${a.attempts}`],
  ['First try', (a) => fmtPct(a.firstTryRate)],
  ['Failed', (a) => String(a.outcomes.failed + a.outcomes.timeout + a.outcomes.error)],
  ['Rejected', (a) => String(a.outcomes.rejected)],
  ['Handed off', (a) => String(a.handedOff)],
  ['Tokens in/out', (a) => `${fmtTok(a.inputTokens)}/${fmtTok(a.outputTokens)}`],
  ['Cost', (a) => fmtUsd(a.costUsd, a.costBasis)],
  ['Per pass', (a) => (a.costBasis === 'subscription' ? 'plan' : fmtUsd(a.costPerPass, a.costBasis))],
  ['Median time', (a) => fmtDur(a.medianMs)],
];

export function formatScoreboard(board) {
  if (board.empty) return 'No attempts yet. Agents show up here once they finish or fail a ticket.';
  const rows = [SCORE_COLUMNS.map(([h]) => h), ...board.agents.map((a) => SCORE_COLUMNS.map(([, f]) => f(a)))];
  const widths = SCORE_COLUMNS.map((_, i) => Math.max(...rows.map((r) => r[i].length)));
  const line = (r) => r.map((c, i) => (i === 0 ? c.padEnd(widths[i]) : c.padStart(widths[i]))).join('  ').trimEnd();
  const t = board.totals;
  return [
    line(rows[0]),
    widths.map((w) => '-'.repeat(w)).join('  '),
    ...rows.slice(1).map(line),
    '',
    `${t.passed} passed of ${t.attempts} attempts · ${fmtTok(t.inputTokens)} in / ${fmtTok(t.outputTokens)} out · ${fmtUsd(t.costUsd)} known cost`,
    '~ estimated from the price table in agents.json · plan = subscription · ? = no price set',
  ].join('\n');
}

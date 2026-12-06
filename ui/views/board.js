// Board: the plan as lists. "Waiting" vs "Ready" is derived from dependencies; status reads as temperature.

import { buildOrder, columnOf, COLUMNS, CLOSED, fileStats } from '/shared/reducer.js';
import { TIER_LABEL, ticketTier } from '/shared/agents.js';
import { effectiveTier } from '/shared/routing.js';
import { levelOf } from '/shared/pacing.js';
import { ticketSpend, combineBasis, fmtUsd } from '/shared/scoreboard.js';
import { esc, flip, label, skillChip, statusIcon, ICON, LIST_LABEL, LIST_HINT } from '../lib.js';
import { orb, orbLabel } from '../orb.js';
import { orbSteps } from '../app.js';

const EMPTY = {
  backlog: 'Nothing waiting on other work',
  ready: 'Nothing ready yet',
  in_progress: 'Not building anything right now',
  blocked: 'Nothing blocked',
  done: 'Nothing finished yet',
};

export function renderBoard(el, { s, app }) {
  const multi = isMultiAgent(s);
  const order = buildOrder(s);
  if (!order.length) {
    el.innerHTML = `
      <div class="empty">
        <h1>No tickets yet</h1>
        <p>Ask your agent to build something that takes a few steps. It researches the design, asks how comfortable you are with each technology, then plans. Its tickets land here and move across the board as it builds.</p>
      </div>`;
    return;
  }

  const filter = s.planOrder.includes(app.planFilter) ? app.planFilter : 'all';
  // Who worked on what and what it cost, once per ticket per render: cards, filter and total all read it.
  const spend = new Map(order.map((id) => [id, ticketSpend(s.tickets[id], app.agents)]));
  const inPlan = order.map((id) => s.tickets[id]).filter((t) => t.status !== 'cancelled' && (filter === 'all' || t.planId === filter));
  const seen = agentsOn(inPlan, spend);
  const agent = app.agentFilter === UNASSIGNED || seen.includes(app.agentFilter) ? app.agentFilter : 'all';
  const lists = Object.fromEntries(COLUMNS.map((c) => [c, []]));
  for (const t of inPlan) {
    if (!matchesAgent(t, spend.get(t.id), agent)) continue;
    lists[columnOf(s, t)].push(t);
  }
  lists.done.sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));

  const planId = filter !== 'all' ? filter : s.planOrder[s.planOrder.length - 1];
  const plan = s.plans[planId];
  const chapter = s.planOrder.indexOf(planId) + 1;
  const steps = orbSteps(s, filter !== 'all' ? filter : null);
  const stack = plan?.stack || [];
  const first = !el.querySelector('.lists');

  const html = `
    <header class="board-bar">
      <div class="bar-text">
        <h1 title="${esc(plan?.goal || '')}">${esc(plan?.goal || s.project?.name || '')}</h1>
        <p class="bar-meta">Chapter ${chapter} · ${steps.length} steps · ${steps.filter((x) => x === 'done').length} done${costMeta(inPlan, spend)}${agent !== 'all' && agent !== UNASSIGNED ? agentCostMeta(inPlan, spend, agent) : ''}</p>
        ${stack.length ? `<div class="pacing"><span class="pacing-label">Your levels</span>${stack.map((n) => skillChip(n, levelOf(s, n))).join('')}</div>` : ''}
      </div>
      ${s.planOrder.length > 1 ? `
        <div class="plan-pills" role="group" aria-label="Show plan">
          <button class="pill ${filter === 'all' ? 'on' : ''}" data-plan="all">All</button>
          ${s.planOrder.map((pid) => `<button class="pill ${filter === pid ? 'on' : ''}" data-plan="${pid}" title="${esc(s.plans[pid].goal)}">${pid}</button>`).join('')}
        </div>` : ''}
      ${seen.length ? `
        <div class="plan-pills agent-pills" role="group" aria-label="Show agent">
          <button class="pill ${agent === 'all' ? 'on' : ''}" data-agent="all">All agents</button>
          ${seen.map((id) => `<button class="pill ${agent === id ? 'on' : ''}" data-agent="${esc(id)}" style="--hue:${agentHue(id)}"><i class="dot"></i>${esc(id)}</button>`).join('')}
          <button class="pill ${agent === UNASSIGNED ? 'on' : ''}" data-agent="${UNASSIGNED}" title="Open tickets no agent holds">Unassigned</button>
        </div>` : ''}
      <div class="bar-orb orb-wrap" title="${orbLabel(steps)}">${orb(steps, { size: 76, key: `board:${app.route.projectId}`, label: orbLabel(steps) })}</div>
    </header>
    <div class="lists">
      ${COLUMNS.map((c, i) => `
        <section class="list" aria-label="${LIST_LABEL[c]}" style="--i:${first ? i : 0};${first ? '' : 'animation:none'}">
          <header class="list-head" title="${LIST_HINT[c]}">
            ${statusIcon(c)}<h2>${LIST_LABEL[c]}</h2><span class="count">${lists[c].length}</span>
          </header>
          <div class="list-cards">
            ${lists[c].length ? lists[c].map((t) => card(s, t, c, app, multi, spend.get(t.id))).join('') : `<p class="list-empty">${EMPTY[c]}</p>`}
          </div>
        </section>`).join('')}
    </div>`;

  flip(el, '[data-key]', () => {
    el.innerHTML = html;
  });
}

/** Tier pills only matter once agents share the board: more than one agent has claimed work, or something has failed. */
export function isMultiAgent(s) {
  const agents = new Set();
  for (const t of Object.values(s.tickets)) {
    if (t.claimedBy) agents.add(t.claimedBy.agent);
    for (const a of t.attempts || []) {
      if (a.agent) agents.add(a.agent);
      if (a.outcome !== 'passed') return true;
    }
  }
  return agents.size > 1;
}

const UNASSIGNED = '~unassigned'; // can't collide with an agent id: ids are slugs without "~"

/** Agents that held, tried or finished a ticket in view, most involved first. */
function agentsOn(tickets, spend) {
  const count = new Map();
  for (const t of tickets) {
    const sp = spend.get(t.id);
    for (const id of new Set([...sp.agents, ...(sp.holder ? [sp.holder] : [])])) count.set(id, (count.get(id) || 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}

function matchesAgent(t, sp, agent) {
  if (agent === 'all') return true;
  if (agent === UNASSIGNED) return !CLOSED.has(t.status) && !sp.holder;
  return sp.holder === agent || sp.agents.includes(agent);
}

/** " · $1.20 spent" for the tickets in view, or nothing when no attempt has a price. */
function costMeta(tickets, spend) {
  let usd = 0;
  const bases = [];
  for (const t of tickets) {
    const sp = spend.get(t.id);
    if (sp.basis === 'unknown' && !sp.attempts) continue; // never tried: says nothing about cost
    bases.push(sp.basis);
    usd += sp.costUsd ?? 0;
  }
  const basis = combineBasis(bases);
  if (basis === 'unknown') return '';
  return ` · <span title="${esc(COST_TIP)}">${fmtUsd(usd, basis)} spent</span>`;
}

/** " · claude $0.84" when the board is filtered to one agent: that agent's share only. */
function agentCostMeta(tickets, spend, agent) {
  let usd = 0;
  const bases = [];
  for (const t of tickets) {
    const pa = spend.get(t.id).perAgent[agent];
    if (!pa) continue;
    bases.push(pa.basis);
    usd += pa.costUsd ?? 0;
  }
  const basis = combineBasis(bases);
  return basis === 'unknown' ? '' : ` · <b class="agent-cost" style="--hue:${agentHue(agent)}">${esc(agent)} ${fmtUsd(usd, basis)}</b>`;
}

const COST_TIP = 'Reported by the agent CLI, or ~estimated from tokens and the prices in agents.json. "plan" = subscription, "+?" = some attempts have no price.';

function card(s, t, col, app, multi, sp) {
  const f = fileStats(t.files);
  const total = t.acceptance.length;
  const checked = t.status === 'done' ? total : 0;
  const waitingOn = t.dependsOn.filter((d) => s.tickets[d] && !CLOSED.has(s.tickets[d].status));
  const badges = [
    col === 'backlog' && waitingOn.length ? `<span class="badge" title="Waiting for ${waitingOn.join(', ')}">${ICON.wait}${waitingOn.length}</span>` : '',
    total ? `<span class="badge ${checked === total ? 'complete' : ''}" title="Acceptance criteria">${ICON.check}${checked}/${total}</span>` : '',
    f.count ? `<span class="badge" title="${f.count} files changed">${ICON.file}${f.count}</span>` : '',
    t.notes.length ? `<span class="badge" title="${t.notes.length} notes">${ICON.note}${t.notes.length}</span>` : '',
    t.failures ? `<span class="badge failed" title="${t.failures} failed attempt${t.failures === 1 ? '' : 's'}">✕${t.failures}</span>` : '',
    multi && !CLOSED.has(t.status) ? tierMark(t) : '',
    sp.basis !== 'unknown' ? `<span class="badge cost" title="${esc(costTitle(sp))}">${fmtUsd(sp.costUsd, sp.basis)}</span>` : '',
  ].filter(Boolean);
  return `
    <article class="card c-${col} t-card-${esc(t.type)}${app.changed.has(t.id) ? ' fresh' : ''}" data-key="${t.id}" data-open="${t.id}" tabindex="0" role="button" aria-label="${esc(`${t.id}: ${t.title}`)}">
      <div class="card-top">${label(t.type)}${t.module ? `<span class="card-module">${esc(t.module)}</span>` : ''}</div>
      <h3>${esc(t.title)}</h3>
      <div class="badges">${badges.join('')}${whoMark(t, sp)}<span class="card-id">${t.id}</span></div>
    </article>`;
}

/** A tier pill: what strength of agent the ticket needs now, with an arrow when failures raised it. */
function tierMark(t) {
  const need = effectiveTier(t);
  const planned = ticketTier(t);
  const up = need > planned;
  const title = up ? `Needs a tier ${need} (${TIER_LABEL[need]}) agent: raised from tier ${planned} after ${t.failures} failed attempts` : `Needs a tier ${need} (${TIER_LABEL[need]}) agent`;
  return `<span class="tier tier-${need}${up ? ' up' : ''}" title="${esc(title)}">${up ? '↑' : ''}T${need}</span>`;
}

/**
 * Who has the card (open) or who finished it (done), led by small dots for agents that tried it
 * before, so an escalation reads left to right: codex · gemini → claude.
 */
function whoMark(t, sp) {
  const open = !CLOSED.has(t.status);
  const main = open ? (t.claimedBy ? { ...t.claimedBy, verb: 'Claimed by' } : null) : sp.finisher ? { agent: sp.finisher, verb: 'Finished by' } : null;
  const before = sp.agents.filter((id) => id !== main?.agent);
  if (!main && !before.length) return '';
  // Nobody holds it now: name who tried, so a ticket back in the pool still says where it's been.
  if (!main) return `<span class="who tried" title="${esc(`Tried by ${before.join(', ')}`)}">tried: ${before.map((id) => `<b style="--hue:${agentHue(id)}">${esc(id)}</b>`).join(', ')}</span>`;
  // Initials can collide (codex, claude), so the dots are told apart by colour and the tooltip names them.
  const trail = before.length
    ? `<span class="trail" title="${esc(`Before ${main.agent}: ${before.join(' → ')}`)}">${before.map((id) => `<i style="--hue:${agentHue(id)}"></i>`).join('')}<span class="arrow">→</span></span>`
    : '';
  return `<span class="who">${trail}${agentBadge(main, main.verb)}</span>`;
}

function costTitle(sp) {
  const parts = sp.agents.map((id) => `${id}: ${fmtUsd(sp.perAgent[id].costUsd, sp.perAgent[id].basis)} over ${sp.perAgent[id].attempts} attempt${sp.perAgent[id].attempts === 1 ? '' : 's'}`);
  return [...parts, sp.basis === 'estimated' || sp.basis === 'mixed' ? '~ estimated from tokens × agents.json prices' : ''].filter(Boolean).join('\n');
}

/** An agent as a small coloured badge, one colour per agent so you can follow it across the board. */
export function agentBadge(c, verb = 'Claimed by') {
  const who = c.instance ? `${c.agent} (session ${c.instance})` : c.agent;
  return `<span class="agent-badge" style="--hue:${agentHue(c.agent)}" title="${esc(`${verb} ${who}`)}"><i>${esc(c.agent.slice(0, 1).toUpperCase())}</i>${esc(c.agent)}</span>`;
}

export function agentHue(id = '') {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

// Card modal: everything about one ticket. The header's heat field takes the ticket's temperature.

import { columnOf, dependentsMap, fileStats } from '/shared/reducer.js';
import { levelOf, ticketLevel } from '/shared/pacing.js';
import { esc, inline, paras, clock, diff, span, label, paceNote, skillChip, statusIcon, ICON, LIST_LABEL, NOTE_LABEL } from '../lib.js';
import { TIER_LABEL, ticketTier } from '/shared/agents.js';
import { effectiveTier } from '/shared/routing.js';
import { fmtTok, fmtDur, fmtUsd, attemptCost, ticketSpend } from '/shared/scoreboard.js';
import { profileFor } from '/shared/agents.js';
import { agentBadge } from './board.js';

const HISTORY = {
  created: 'Created', started: 'Started', updated: 'Edited', done: 'Completed', amended: 'Record updated', blocked: 'Blocked', cancelled: 'Cancelled', todo: 'Reopened',
  claimed: 'Claimed', 'claim-lost': 'Claim lost', released: 'Released', 'attempt-passed': 'Attempt passed', 'attempt-failed': 'Attempt failed',
  'attempt-timeout': 'Attempt timed out', 'attempt-rejected': 'Rejected in review', 'attempt-error': 'Attempt errored',
};
const OUTCOME = { passed: 'Passed', failed: 'Failed', timeout: 'Timed out', rejected: 'Rejected in review', error: 'Errored' };

export function renderCard(el, { s, app }) {
  const t = s.tickets[app.selected];
  if (!t) {
    el.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="Ticket">
      <button class="modal-close" aria-label="Close">${ICON.close}</button>
      <div class="m-grid"><p class="muted">This ticket doesn’t exist yet at this point in the replay.</p></div></div>`;
    return;
  }
  const col = columnOf(s, t);
  const c = t.completion || {};
  const f = fileStats(t.files);
  const unlocks = dependentsMap(s).get(t.id) || [];
  const done = t.status === 'done';
  const total = t.acceptance.length;
  const seen = new Set();
  const concepts = [...(c.concepts || []).map((k) => k.name), ...t.concepts].filter((k) => !seen.has(k.toLowerCase()) && seen.add(k.toLowerCase()));
  const level = ticketLevel(s, t);
  const spend = ticketSpend(t, app.agents);

  el.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="m-title">
      <button class="modal-close" aria-label="Close">${ICON.close}</button>
      <header class="m-head">
        <p class="m-status">${statusIcon(t.status === 'cancelled' ? 'backlog' : col)}<span>${t.status === 'cancelled' ? 'Cancelled' : LIST_LABEL[col]}</span><span class="m-id">${t.id}</span>${t.module ? `<span>${esc(t.module)}</span>` : ''}</p>
        <h2 id="m-title">${esc(t.title)}</h2>
        <div class="m-sub">${label(t.type)}${level ? paceNote(level) : ''}</div>
      </header>

      <div class="m-grid">
        <div class="m-main">
          ${t.status === 'blocked' && t.statusReason ? `<div class="alert red"><b>Blocked:</b> ${inline(t.statusReason)}</div>` : ''}
          ${t.reason ? `<div class="alert blue"><b>Added during the build:</b> ${inline(t.reason)}</div>` : ''}

          ${t.description ? `<section><h3>Why this step</h3>${paras(t.description)}</section>` : ''}

          ${total ? `
            <section>
              <h3>Done when</h3>
              <div class="progress"><span>${done ? 100 : 0}%</span><div class="bar"><b style="width:${done ? 100 : 0}%"></b></div></div>
              <ul class="checklist">${t.acceptance.map((a) => `<li class="${done ? 'on' : ''}"><span class="cbox">${done ? ICON.tick : ''}</span>${inline(a)}</li>`).join('')}</ul>
            </section>` : ''}

          ${c.summary || c.narrative ? `<section><h3>What was built</h3>${c.summary ? `<p><b>${inline(c.summary)}</b></p>` : ''}${paras(c.narrative)}</section>` : t.approach ? `<section><h3>Plan</h3><p>${inline(t.approach)}</p></section>` : ''}

          ${t.notes.length ? `
            <section>
              <h3>Notes</h3>
              ${t.notes.map((n) => `
                <div class="note n-${n.kind}">
                  <span class="note-kind">${NOTE_LABEL[n.kind] || 'Note'}</span><span class="note-time">${clock(n.ts)}</span>
                  <p>${inline(n.text)}</p>
                  ${n.alternatives?.length ? `<p class="muted small">Ruled out: ${n.alternatives.map(inline).join('; ')}</p>` : ''}
                </div>`).join('')}
            </section>` : ''}

          ${t.attempts?.length ? `
            <section>
              <h3>Attempts</h3>
              <ol class="attempts">${t.attempts.map((a) => `
                <li class="o-${a.outcome}">
                  <span class="o-label">${OUTCOME[a.outcome] || a.outcome}</span>${a.agent ? agentBadge({ agent: a.agent, instance: a.instance }) : ''}<time>${clock(a.ts)}</time>
                  ${a.reason ? `<p>${inline(a.reason)}</p>` : ''}
                  ${usageLine(a, app.agents)}
                </li>`).join('')}</ol>
            </section>` : ''}

          <section>
            <h3>Activity</h3>
            <ol class="history">${t.history.map((h) => `<li><time>${clock(h.ts)}</time><span>${HISTORY[h.kind] || h.kind}${h.text ? ` — ${inline(h.text)}` : ''}</span></li>`).join('')}</ol>
            ${t.startedAt && t.completedAt ? `<p class="muted small">Took ${span(t.startedAt, t.completedAt)} from start to finish.</p>` : ''}
          </section>
        </div>

        <aside class="m-side">
          ${t.skills.length ? `<h4>Skills</h4><div class="skills-list">${t.skills.map((n) => skillChip(n, levelOf(s, n))).join('')}</div>` : ''}
          ${t.dependsOn.length ? `<h4>Needs</h4>${mini(s, t.dependsOn)}` : ''}
          ${unlocks.length ? `<h4>Unlocks</h4>${mini(s, unlocks)}` : ''}
          ${f.count ? `<h4>Files ${diff(f.added, f.removed)}</h4><ul class="files">${Object.values(t.files).map((x) => `<li title="${esc(x.path)}"><span>${esc(x.path.split('/').pop())}</span>${diff(x.added, x.removed)}</li>`).join('')}</ul>` : ''}
          ${concepts.length ? `<h4>Concepts</h4><div class="tags">${concepts.map((k) => `<span>${esc(k)}</span>`).join('')}</div>` : ''}
          ${c.verify ? `<h4>How to check it</h4><p class="small">${inline(c.verify)}</p>` : ''}
          <h4>Details</h4>
          <dl class="facts"><dt>Size</dt><dd>${t.estimate}</dd>${tierFacts(t)}${t.claimedBy && !['done', 'cancelled'].includes(t.status) ? `<dt>Held by</dt><dd>${agentBadge(t.claimedBy)}</dd>` : ''}${spendFacts(spend)}${t.planId ? `<dt>Plan</dt><dd>${t.planId}</dd>` : ''}${t.reopened ? `<dt>Reopened</dt><dd>${t.reopened}×</dd>` : ''}</dl>
        </aside>
      </div>
    </div>`;
}

function tierFacts(t) {
  const planned = ticketTier(t);
  const need = effectiveTier(t);
  const source = t.tier ? '' : ` <span class="muted">(default for ${esc(t.type)})</span>`;
  return `<dt>Tier</dt><dd>${planned} ${TIER_LABEL[planned]}${source}${need > planned ? `<br>now ${need} after ${t.failures} failures` : ''}</dd>`;
}

const BASIS_NOTE = {
  reported: 'reported by the CLI',
  estimated: 'estimated: tokens × the price in agents.json',
  subscription: 'subscription plan: no per-attempt cost',
};

function usageLine(a, profiles) {
  const bits = [];
  const u = a.usage || {};
  if (u.inputTokens || u.outputTokens) bits.push(`${fmtTok(u.inputTokens)} in · ${fmtTok(u.outputTokens)} out`);
  const c = attemptCost(profileFor(profiles, a.agent), a.usage);
  if (c.basis !== 'unknown') bits.push(`<span class="cost" title="${esc(BASIS_NOTE[c.basis])}">${fmtUsd(c.usd, c.basis)}</span>`);
  else if (u.inputTokens || u.outputTokens) bits.push(`<span title="No price for ${esc(a.agent || 'this agent')} in agents.json">cost ?</span>`);
  if (a.durationMs) bits.push(fmtDur(a.durationMs));
  return bits.length ? `<p class="muted small">${bits.join(' · ')}</p>` : '';
}

/** Details rows: who worked on it and the total, split per agent when more than one tried. */
function spendFacts(sp) {
  if (!sp.attempts) return '';
  let html = '';
  if (sp.finisher) html += `<dt>Finished by</dt><dd>${agentBadge({ agent: sp.finisher }, 'Finished by')}</dd>`;
  const others = sp.agents.filter((id) => id !== sp.finisher);
  if (others.length) html += `<dt>${sp.finisher ? 'Also tried' : 'Tried by'}</dt><dd>${others.map((id) => agentBadge({ agent: id }, 'Tried by')).join(' ')}</dd>`;
  if (sp.basis !== 'unknown') {
    const split = sp.agents.length > 1
      ? `<br><span class="muted small">${sp.agents.map((id) => `${esc(id)} ${fmtUsd(sp.perAgent[id].costUsd, sp.perAgent[id].basis)}`).join(' · ')}</span>`
      : '';
    html += `<dt>Cost</dt><dd>${fmtUsd(sp.costUsd, sp.basis)} over ${sp.attempts} attempt${sp.attempts === 1 ? '' : 's'}${split}</dd>`;
  }
  return html;
}


function mini(s, ids) {
  return `<ul class="mini">${ids.map((id) => {
    const x = s.tickets[id];
    if (!x) return '';
    const col = columnOf(s, x);
    return `<li><button data-open="${x.id}">${statusIcon(col)}<span>${esc(x.title)}</span></button></li>`;
  }).join('')}</ul>`;
}

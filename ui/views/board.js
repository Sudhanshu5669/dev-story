// Board: the plan as lists. "Waiting" vs "Ready" is derived from dependencies; status reads as temperature.

import { buildOrder, columnOf, COLUMNS, CLOSED, fileStats } from '/shared/reducer.js';
import { levelOf } from '/shared/pacing.js';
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
  const lists = Object.fromEntries(COLUMNS.map((c) => [c, []]));
  for (const id of order) {
    const t = s.tickets[id];
    if (t.status === 'cancelled' || (filter !== 'all' && t.planId !== filter)) continue;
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
        <p class="bar-meta">Chapter ${chapter} · ${steps.length} steps · ${steps.filter((x) => x === 'done').length} done</p>
        ${stack.length ? `<div class="pacing"><span class="pacing-label">Your levels</span>${stack.map((n) => skillChip(n, levelOf(s, n))).join('')}</div>` : ''}
      </div>
      ${s.planOrder.length > 1 ? `
        <div class="plan-pills" role="group" aria-label="Show plan">
          <button class="pill ${filter === 'all' ? 'on' : ''}" data-plan="all">All</button>
          ${s.planOrder.map((pid) => `<button class="pill ${filter === pid ? 'on' : ''}" data-plan="${pid}" title="${esc(s.plans[pid].goal)}">${pid}</button>`).join('')}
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
            ${lists[c].length ? lists[c].map((t) => card(s, t, c, app)).join('') : `<p class="list-empty">${EMPTY[c]}</p>`}
          </div>
        </section>`).join('')}
    </div>`;

  flip(el, '[data-key]', () => {
    el.innerHTML = html;
  });
}

function card(s, t, col, app) {
  const f = fileStats(t.files);
  const total = t.acceptance.length;
  const checked = t.status === 'done' ? total : 0;
  const waitingOn = t.dependsOn.filter((d) => s.tickets[d] && !CLOSED.has(s.tickets[d].status));
  const badges = [
    col === 'backlog' && waitingOn.length ? `<span class="badge" title="Waiting for ${waitingOn.join(', ')}">${ICON.wait}${waitingOn.length}</span>` : '',
    total ? `<span class="badge ${checked === total ? 'complete' : ''}" title="Acceptance criteria">${ICON.check}${checked}/${total}</span>` : '',
    f.count ? `<span class="badge" title="${f.count} files changed">${ICON.file}${f.count}</span>` : '',
    t.notes.length ? `<span class="badge" title="${t.notes.length} notes">${ICON.note}${t.notes.length}</span>` : '',
  ].filter(Boolean);
  return `
    <article class="card c-${col} t-card-${esc(t.type)}${app.changed.has(t.id) ? ' fresh' : ''}" data-key="${t.id}" data-open="${t.id}" tabindex="0" role="button" aria-label="${esc(`${t.id}: ${t.title}`)}">
      <div class="card-top">${label(t.type)}${t.module ? `<span class="card-module">${esc(t.module)}</span>` : ''}</div>
      <h3>${esc(t.title)}</h3>
      <div class="badges">${badges.join('')}<span class="card-id">${t.id}</span></div>
    </article>`;
}

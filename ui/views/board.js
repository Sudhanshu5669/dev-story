// Board: Trello-style lists. "Waiting" vs "Ready" is derived from dependencies.

import { buildOrder, columnOf, COLUMNS, CLOSED, fileStats } from '/shared/reducer.js';
import { esc, flip, label, ICON, LIST_LABEL, LIST_HINT } from '../lib.js';

export function renderBoard(el, { s, app }) {
  const order = buildOrder(s);
  if (!order.length) {
    el.innerHTML = `
      <div class="empty">
        <h1>No tickets yet</h1>
        <p>When your agent plans work in this project, its tickets show up here and move across the board as it builds.</p>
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

  const plan = filter !== 'all' ? s.plans[filter] : s.plans[s.planOrder[s.planOrder.length - 1]];
  const html = `
    <div class="board-bar">
      <h1 title="${esc(plan?.goal || '')}">${esc(plan?.goal || s.project?.name || '')}</h1>
      ${s.planOrder.length > 1 ? `
        <div class="plan-pills" role="group" aria-label="Show plan">
          <button class="pill ${filter === 'all' ? 'on' : ''}" data-plan="all">All</button>
          ${s.planOrder.map((pid) => `<button class="pill ${filter === pid ? 'on' : ''}" data-plan="${pid}" title="${esc(s.plans[pid].goal)}">${pid}</button>`).join('')}
        </div>` : ''}
    </div>
    <div class="lists">
      ${COLUMNS.map((c) => `
        <section class="list" aria-label="${LIST_LABEL[c]}">
          <header class="list-head" title="${LIST_HINT[c]}">
            <h2>${LIST_LABEL[c]}</h2><span class="count">${lists[c].length}</span>
          </header>
          <div class="list-cards">
            ${lists[c].map((t) => card(s, t, c, app)).join('')}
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
    col === 'in_progress' ? '<span class="badge working"><i class="dot"></i>Working</span>' : '',
    col === 'blocked' ? `<span class="badge blocked">${ICON.alert}Blocked</span>` : '',
    col === 'backlog' && waitingOn.length ? `<span class="badge" title="Waiting for ${waitingOn.join(', ')}">${ICON.wait}${waitingOn.length}</span>` : '',
    total ? `<span class="badge ${checked === total ? 'complete' : ''}" title="Acceptance criteria">${ICON.check}${checked}/${total}</span>` : '',
    f.count ? `<span class="badge" title="${f.count} files changed">${ICON.file}${f.count}</span>` : '',
    t.notes.length ? `<span class="badge" title="${t.notes.length} notes">${ICON.note}${t.notes.length}</span>` : '',
  ].filter(Boolean);
  return `
    <article class="card${app.changed.has(t.id) ? ' fresh' : ''}" data-key="${t.id}" data-open="${t.id}" tabindex="0" role="button" aria-label="${esc(`${t.id}: ${t.title}`)}">
      <div class="labels">${label(t.type)}</div>
      <h3>${esc(t.title)}</h3>
      <div class="badges">${badges.join('')}<span class="card-id">${t.id}</span></div>
    </article>`;
}

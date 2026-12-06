// Activity: everything that happened, newest first. Any entry can rewind the board to that moment.

import { esc, clock, dayLabel } from '../lib.js';

const KIND = {
  plan: 'Planned', created: 'Added', started: 'Started', done: 'Done', blocked: 'Blocked', cancelled: 'Cancelled',
  todo: 'Reopened', decision: 'Decision', problem: 'Problem', learning: 'Lesson', note: 'Note', session: 'Session',
  research: 'Research', profile: 'Levels', claimed: 'Claimed', released: 'Released', failed: 'Failed', timeout: 'Timed out',
  rejected: 'Rejected', error: 'Errored',
};

export function renderActivity(el, { s }) {
  const items = [...s.feed].reverse();
  if (!items.length) {
    el.innerHTML = `<div class="empty"><h1>No activity yet</h1><p>Research, plans, tickets, decisions and problems show up here as your agent works.</p></div>`;
    return;
  }
  let day = '';
  const rows = [];
  let i = 0;
  for (const f of items) {
    const d = dayLabel(f.ts);
    if (d !== day) rows.push(`<li class="day">${esc((day = d))}</li>`);
    rows.push(`
      <li class="act k-${f.kind}" style="--i:${i++}">
        <time>${clock(f.ts)}</time>
        <div class="act-body">
          <span class="act-kind">${KIND[f.kind] || f.kind}</span>
          <p>${f.ticketId ? `<button class="link" data-open="${f.ticketId}">${esc(f.text)}</button>` : esc(f.text)}</p>
        </div>
        <button class="act-jump" data-jump="${f.i}" title="Show the board as it was right after this">View board</button>
      </li>`);
  }
  el.innerHTML = `
    <header class="board-bar"><div class="bar-text"><h1>Activity</h1><p class="bar-meta">${items.length} entries, newest first. Open any entry’s board to see the project as it was at that moment.</p></div></header>
    <div class="sheet narrow"><ol class="acts">${rows.join('')}</ol></div>`;
}

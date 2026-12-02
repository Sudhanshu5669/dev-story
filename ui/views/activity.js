// Activity: everything that happened, newest first. Any entry can rewind the board to that moment.

import { esc, clock, dayLabel } from '../lib.js';

const KIND = {
  plan: 'Planned', created: 'Added', started: 'Started', done: 'Done', blocked: 'Blocked', cancelled: 'Cancelled',
  todo: 'Reopened', decision: 'Decision', problem: 'Problem', learning: 'Lesson', note: 'Note', session: 'Session',
};

export function renderActivity(el, { s }) {
  const items = [...s.feed].reverse();
  if (!items.length) {
    el.innerHTML = `<div class="empty"><h1>No activity yet</h1><p>Plans, tickets, decisions and problems show up here as your agent works.</p></div>`;
    return;
  }
  let day = '';
  const rows = [];
  for (const f of items) {
    const d = dayLabel(f.ts);
    if (d !== day) rows.push(`<li class="day">${esc((day = d))}</li>`);
    rows.push(`
      <li class="act k-${f.kind}">
        <span class="act-kind">${KIND[f.kind] || f.kind}</span>
        <p>${f.ticketId ? `<button class="link" data-open="${f.ticketId}">${esc(f.text)}</button>` : esc(f.text)}</p>
        <time>${clock(f.ts)}</time>
        <button class="act-jump" data-jump="${f.i}" title="Show the board as it was right after this">View board</button>
      </li>`);
  }
  el.innerHTML = `
    <div class="board-bar"><h1>Activity</h1></div>
    <div class="sheet narrow"><ol class="acts">${rows.join('')}</ol></div>`;
}

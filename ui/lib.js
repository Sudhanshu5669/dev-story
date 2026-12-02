// Small rendering helpers for the UI. Everything user- or agent-provided goes through esc().

import { icon } from './icons.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Escape, then allow `code` and **bold**. */
export function inline(text) {
  return esc(text)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

export function paras(text) {
  return String(text || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${inline(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

export function clock(ts) {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function dayLabel(ts) {
  const d = new Date(ts);
  if (d.toDateString() === new Date().toDateString()) return 'Today';
  if (d.toDateString() === new Date(Date.now() - 86_400_000).toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function ago(ts, now = Date.now()) {
  if (!ts) return '';
  const s = Math.max(0, Math.round((now - new Date(ts).getTime()) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function span(fromTs, toTs) {
  if (!fromTs || !toTs) return '';
  const m = Math.round((new Date(toTs) - new Date(fromTs)) / 60_000);
  if (m < 1) return 'under a minute';
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

export function plural(n, word, many = `${word}s`) {
  return `${n} ${n === 1 ? word : many}`;
}

export const LIST_LABEL = {
  backlog: 'Waiting',
  ready: 'Ready',
  in_progress: 'In progress',
  blocked: 'Blocked',
  done: 'Done',
};

export const LIST_HINT = {
  backlog: 'Waiting for other tickets to finish',
  ready: 'Everything it needs is done',
  in_progress: 'Being built right now',
  blocked: 'Stuck: open a card to see why',
  done: 'Finished',
};

export const NOTE_LABEL = { decision: 'Decision', problem: 'Problem', learning: 'Lesson', note: 'Note' };

export const label = (type) => `<span class="label t-${esc(type)}">${esc(type)}</span>`;

export function diff(added, removed) {
  return `<span class="diff"><span class="add">+${added || 0}</span> <span class="del">−${removed || 0}</span></span>`;
}

export const ICON = {
  check: icon('squareCheck'),
  tick: icon('check'),
  file: icon('fileCode'),
  note: icon('messageSquare'),
  wait: icon('hourglass'),
  alert: icon('circleAlert'),
  play: icon('play'),
  pause: icon('pause'),
  rewind: icon('skipBack'),
  close: icon('x'),
  replay: icon('history'),
  download: icon('download'),
  chevron: icon('chevronDown'),
  logo: icon('squareKanban'),
};

export function reducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Animate keyed elements from their old position to the new one after `mutate` re-renders them. */
export function flip(container, selector, mutate) {
  const before = new Map();
  container.querySelectorAll(selector).forEach((n) => before.set(n.dataset.key, n.getBoundingClientRect()));
  mutate();
  if (reducedMotion() || !before.size) return;
  container.querySelectorAll(selector).forEach((n) => {
    const b = before.get(n.dataset.key);
    if (!b) {
      n.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
      return;
    }
    const a = n.getBoundingClientRect();
    const dx = b.left - a.left;
    const dy = b.top - a.top;
    if (Math.abs(dx) + Math.abs(dy) < 1) return;
    n.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

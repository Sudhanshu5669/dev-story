// Small rendering helpers for the UI. Everything user- or agent-provided goes through esc().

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

const svg = (d) => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
export const ICON = {
  check: svg('<rect x="2.5" y="2.5" width="11" height="11" rx="2.5"/><path d="M5.5 8.2l1.8 1.8 3.4-3.6"/>'),
  file: svg('<path d="M4 1.75h4.75L12 5v9.25H4z"/><path d="M8.5 1.75V5.25H12"/>'),
  note: svg('<path d="M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z"/>'),
  link: svg('<path d="M6.5 9.5l3-3M5 7.5L3.8 8.7a2.3 2.3 0 003.3 3.3L8.3 10.8M11 8.5l1.2-1.2a2.3 2.3 0 00-3.3-3.3L7.7 5.2"/>'),
  play: svg('<path d="M5 3.5v9l7-4.5z" class="fill"/>'),
  pause: svg('<path d="M5 3.5h2v9H5zM9 3.5h2v9H9z" class="fill"/>'),
  rewind: svg('<path d="M3.5 3.5v9M12.5 3.5v9L6 8z" class="fill"/>'),
  close: svg('<path d="M4 4l8 8M12 4l-8 8"/>'),
  replay: svg('<path d="M3 8a5 5 0 105-5H5.5"/><path d="M6.5 1.2L4.8 3l1.7 1.8"/>'),
  download: svg('<path d="M8 2.5v8M4.8 7.5L8 10.7l3.2-3.2M3 13.5h10"/>'),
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

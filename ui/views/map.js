// Map: the dependency graph in build layers. Everything in a column only needs
// what is to its left, so reading left to right is reading the build order.

import { depths } from '/shared/graph.js';
import { buildOrder, columnOf } from '/shared/reducer.js';
import { esc, label, statusIcon, LIST_LABEL } from '../lib.js';
import { state } from '../app.js';

const W = 220, H = 82, GX = 92, GY = 16, PAD = 28;
const bound = new WeakSet();

export function renderMap(el, { s, app }) {
  const filter = s.planOrder.includes(app.planFilter) ? app.planFilter : 'all';
  const ids = buildOrder(s).filter((id) => s.tickets[id].status !== 'cancelled' && (filter === 'all' || s.tickets[id].planId === filter));
  if (!ids.length) {
    el.innerHTML = `<div class="empty"><h1>Nothing to map yet</h1><p>Once your agent plans some work, this shows which tickets depend on which.</p></div>`;
    return;
  }
  const idSet = new Set(ids);
  const depsOf = (id) => s.tickets[id].dependsOn.filter((d) => idSet.has(d));
  const depth = depths(ids, depsOf);
  const pos = new Map(ids.map((id, i) => [id, i]));

  const cols = [];
  for (const id of ids) (cols[depth.get(id)] ||= []).push(id);
  const row = new Map();
  cols.forEach((col, d) => {
    // order each column by where its dependencies sit, to keep lines short
    const key = (id) => {
      const ys = depsOf(id).map((x) => row.get(x)).filter((v) => v !== undefined);
      return d && ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : -1;
    };
    col.sort((a, b) => key(a) - key(b) || pos.get(a) - pos.get(b));
    col.forEach((id, r) => row.set(id, r));
  });

  const xy = (id) => ({ x: PAD + depth.get(id) * (W + GX), y: PAD + row.get(id) * (H + GY) });
  const width = PAD * 2 + cols.length * W + (cols.length - 1) * GX;
  const height = PAD * 2 + Math.max(...cols.map((c) => c.length)) * (H + GY) - GY;

  // Draw only direct links: if A needs B and B already needs C, the A→C line adds nothing but clutter.
  const anc = new Map();
  for (const id of ids) {
    const a = new Set();
    for (const d of depsOf(id)) {
      a.add(d);
      for (const x of anc.get(d) || []) a.add(x);
    }
    anc.set(id, a);
  }
  const links = [];
  for (const id of ids) {
    const ds = depsOf(id);
    for (const d of ds) if (!ds.some((e) => e !== d && anc.get(e)?.has(d))) links.push([d, id]);
  }

  // Spread each node's connection points along its edge so lines don't pile onto one spot.
  const port = (list, key) => {
    const at = new Map();
    const groups = new Map();
    for (const link of list) {
      const id = key(link);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(link);
    }
    for (const group of groups.values()) {
      const intervals = group.length - 1;
      const spacing = Math.min(10, (H - 24) / Math.max(1, intervals));
      group.forEach((link, i) => at.set(link, (i - intervals / 2) * spacing));
    }
    return at;
  };
  const byRow = (pick) => (a, b) => row.get(pick(a)) - row.get(pick(b));
  const outAt = port([...links].sort(byRow((l) => l[1])), (l) => l[0]);
  const inAt = port([...links].sort(byRow((l) => l[0])), (l) => l[1]);

  const edges = links.map((l) => {
    const [d, id] = l;
    const a = xy(d), b = xy(id);
    const x1 = a.x + W, y1 = a.y + H / 2 + outAt.get(l), x2 = b.x, y2 = b.y + H / 2 + inAt.get(l);
    const bend = Math.max(GX * 0.5, (x2 - x1) * 0.45);
    return `<path data-from="${d}" data-to="${id}" class="edge${s.tickets[d].status === 'done' ? ' met' : ''}" d="M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}"/>`;
  });

  el.innerHTML = `
    <header class="board-bar">
      <div class="bar-text">
        <h1>Dependencies</h1>
        <p class="bar-meta">${cols.length} build layers. Left to right is build order; hover or focus a ticket to trace what it needs and what it unlocks.</p>
      </div>
    </header>
    <div class="map-wrap">
      <div class="map-inner" style="width:${width}px;height:${height}px">
        <svg width="${width}" height="${height}" aria-hidden="true">${edges.join('')}</svg>
        ${ids.map((id) => {
          const t = s.tickets[id];
          const { x, y } = xy(id);
          const col = columnOf(s, t);
          return `<button class="node n-${col}" data-node="${id}" data-open="${id}" style="left:${x}px;top:${y}px;width:${W}px;height:${H}px;--d:${depth.get(id)}">
            <span class="node-top">${label(t.type)}${statusIcon(col)}</span>
            <span class="node-title">${esc(t.title)}</span>
          </button>`;
        }).join('')}
      </div>
    </div>
    <ul class="legend">${['backlog', 'ready', 'in_progress', 'blocked', 'done'].map((c) => `<li>${statusIcon(c)}${LIST_LABEL[c]}</li>`).join('')}</ul>`;

  if (bound.has(el)) return;
  bound.add(el);
  const trace = (id) => {
    const inner = el.querySelector('.map-inner');
    if (!inner) return;
    inner.classList.toggle('tracing', Boolean(id));
    el.querySelectorAll('.lit').forEach((n) => n.classList.remove('lit'));
    if (!id) return;
    const st = state();
    const lit = new Set([id]);
    const up = [id];
    while (up.length) for (const d of st.tickets[up.pop()]?.dependsOn || []) if (!lit.has(d)) lit.add(d), up.push(d);
    const down = [id];
    while (down.length) {
      const cur = down.pop();
      for (const t of Object.values(st.tickets)) if (t.dependsOn.includes(cur) && !lit.has(t.id)) lit.add(t.id), down.push(t.id);
    }
    el.querySelectorAll('.node').forEach((n) => lit.has(n.dataset.node) && n.classList.add('lit'));
    el.querySelectorAll('.edge').forEach((p) => lit.has(p.dataset.from) && lit.has(p.dataset.to) && p.classList.add('lit'));
  };
  el.addEventListener('mouseover', (e) => app.route.view === 'map' && trace(e.target.closest('.node')?.dataset.node));
  el.addEventListener('focusin', (e) => app.route.view === 'map' && e.target.matches('.node') && trace(e.target.dataset.node));
  el.addEventListener('mouseleave', () => trace(null));
}

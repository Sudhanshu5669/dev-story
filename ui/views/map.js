// Map: the dependency graph in build layers. Everything in a column only needs
// what is to its left, so reading left to right is reading the build order.

import { depths } from '/shared/graph.js';
import { buildOrder, columnOf } from '/shared/reducer.js';
import { esc, label, LIST_LABEL } from '../lib.js';
import { state } from '../app.js';

const W = 220, H = 76, GX = 64, GY = 12, PAD = 20;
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

  const edges = [];
  for (const id of ids) {
    const b = xy(id);
    for (const d of depsOf(id)) {
      const a = xy(d);
      const x1 = a.x + W, y1 = a.y + H / 2, x2 = b.x - 4, y2 = b.y + H / 2;
      const bend = Math.max(GX * 0.55, (x2 - x1) * 0.4);
      edges.push(`<path data-from="${d}" data-to="${id}" class="edge${s.tickets[d].status === 'done' ? ' met' : ''}" d="M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}"/>`);
    }
  }

  el.innerHTML = `
    <div class="board-bar">
      <h1>Dependencies</h1>
      <p class="bar-note">Left to right is build order. Hover a card to trace what it needs and what it unlocks.</p>
    </div>
    <div class="map-wrap">
      <div class="map-inner" style="width:${width}px;height:${height}px">
        <svg width="${width}" height="${height}" aria-hidden="true">${edges.join('')}</svg>
        ${ids.map((id) => {
          const t = s.tickets[id];
          const { x, y } = xy(id);
          const col = columnOf(s, t);
          return `<button class="node" data-node="${id}" data-open="${id}" style="left:${x}px;top:${y}px;width:${W}px;height:${H}px">
            <span class="node-top">${label(t.type)}<i class="st st-${col}" title="${LIST_LABEL[col]}"></i></span>
            <span class="node-title">${esc(t.title)}</span>
          </button>`;
        }).join('')}
      </div>
    </div>
    <ul class="legend">${['backlog', 'ready', 'in_progress', 'blocked', 'done'].map((c) => `<li><i class="st st-${c}"></i>${LIST_LABEL[c]}</li>`).join('')}</ul>`;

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

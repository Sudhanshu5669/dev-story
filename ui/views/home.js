// Home: every project the hub knows about. Each card has its own generated cover and build orb.

import { esc, ago } from '../lib.js';
import { orb, orbLabel } from '../orb.js';
import { cover } from '../art.js';

export function renderHome(el, { app }) {
  const list = app.projects;
  el.innerHTML = `
    <div class="home">
      <header class="home-head">
        <h1>Projects</h1>
        ${list.length ? `<p class="bar-meta">${list.length} ${list.length === 1 ? 'project' : 'projects'}, most recent first</p>` : ''}
      </header>
      ${list.length ? `<ul class="tiles">${list.map((p, i) => {
        const steps = p.steps || [];
        const total = p.progress.total - p.progress.cancelled;
        const pct = total ? Math.round((p.progress.done / total) * 100) : 0;
        const state = p.active ? `Building ${esc(p.active.id)}: ${esc(p.active.title)}` : total && p.progress.done === total ? 'Finished' : `Updated ${ago(p.lastTs)}`;
        return `
        <li style="--i:${i}">
          <a class="tile" href="/p/${p.id}" data-nav>
            <span class="tile-art">${cover(p.id, { width: 420, height: 240 })}<span class="tile-orb">${orb(steps, { size: 112, key: `home:${p.id}`, label: orbLabel(steps) })}</span></span>
            <span class="tile-body">
              <span class="tile-name">${esc(p.name)}</span>
              <span class="tile-goal">${esc(p.goal || 'No plan yet')}</span>
              <span class="tile-progress"><span class="tile-bar"><b style="width:${pct}%"></b></span><span>${p.progress.done}/${total}</span></span>
              <span class="tile-meta">${p.active ? '<i class="live-dot"></i>' : ''}${state}</span>
            </span>
          </a>
        </li>`;
      }).join('')}</ul>` : `
        <div class="empty">
          <h1>No projects yet</h1>
          <p>Connect devstory to your coding agent, then ask it to build something that takes a few steps:</p>
          <pre><code>devstory setup</code></pre>
          <p>Or load the sample project and watch it build itself:</p>
          <pre><code>devstory demo --live</code></pre>
        </div>`}
    </div>`;
}

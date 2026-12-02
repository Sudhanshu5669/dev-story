// Home: every project the hub knows about, as board tiles.

import { esc, ago } from '../lib.js';

const HUES = [214, 262, 190, 152, 330, 28];

export function renderHome(el, { app }) {
  const list = app.projects;
  el.innerHTML = `
    <div class="home">
      <h1>Your boards</h1>
      ${list.length ? `<ul class="tiles">${list.map((p) => {
        const hue = HUES[parseInt(p.id.slice(0, 4), 16) % HUES.length];
        return `
        <li>
          <a class="tile" href="/p/${p.id}" data-nav style="--h:${hue}">
            <span class="tile-name">${esc(p.name)}</span>
            <span class="tile-goal">${esc(p.goal || '')}</span>
            <span class="tile-foot">
              <span class="tile-bar"><b style="width:${p.progress.pct}%"></b></span>
              <span>${p.progress.done}/${p.progress.total - p.progress.cancelled} · ${ago(p.lastTs)}</span>
            </span>
          </a>
        </li>`;
      }).join('')}</ul>` : `
        <div class="empty left">
          <p>No boards yet. Start a coding session with devstory enabled and ask for something that takes a few steps, or load a sample:</p>
          <pre><code>node bin/devstory.js demo --live</code></pre>
        </div>`}
    </div>`;
}

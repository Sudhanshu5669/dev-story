// Home: every project the hub knows about.

import { esc, ago } from '../lib.js';

export function renderHome(el, { app }) {
  const list = app.projects;
  el.innerHTML = `
    <div class="home">
      <h1>Your boards</h1>
      ${list.length ? `<ul class="tiles">${list.map((p) => {
        const total = p.progress.total - p.progress.cancelled;
        return `
        <li>
          <a class="tile" href="/p/${p.id}" data-nav>
            <span class="tile-name">${esc(p.name)}</span>
            <span class="tile-goal">${esc(p.goal || 'No plan yet')}</span>
            <span class="tile-foot">
              <span class="tile-bar"><b style="width:${p.progress.pct}%"></b></span>
              <span>${p.progress.done}/${total} done</span>
            </span>
            <span class="tile-meta">${p.active ? `Working on ${esc(p.active.title)}` : `Updated ${ago(p.lastTs)}`}</span>
          </a>
        </li>`;
      }).join('')}</ul>` : `
        <div class="empty left">
          <h1>No boards yet</h1>
          <p>Start a coding session with devstory enabled and ask for something that takes a few steps, or load the sample project:</p>
          <pre><code>node bin/devstory.js demo --live</code></pre>
        </div>`}
    </div>`;
}

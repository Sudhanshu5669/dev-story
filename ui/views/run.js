// Run panel: start `devstory run` from the board. The hub does the work (server/run-manager.js);
// this panel collects the options, shows the dry-run preview, and streams the runner's output.
//
// Every request that can start agents carries X-Devstory-Token, a secret the hub hands only to
// its own pages (/api/session). See server/guard.js for why.

import { esc, ICON } from '../lib.js';

export const RUN_IDLE = { state: 'idle', lines: [], options: null, result: null, error: null, startedAt: null, finishedAt: null };

let token = null;
async function getToken() {
  token ||= fetch('/api/session')
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`the hub refused the session (${r.status})`))))
    .then((d) => d.token)
    .catch((e) => {
      token = null; // try again next time
      throw e;
    });
  return token;
}

/** POST to a run endpoint; resolves to the JSON body, or throws with the hub's error text. */
export async function runRequest(projectId, action, body = {}) {
  const res = await fetch(`/api/projects/${projectId}/run/${action}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-devstory-token': await getToken() },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { error: text };
  }
  if (res.status === 403) token = null; // the hub restarted with a new token: fetch it again next time
  if (!res.ok) throw new Error(data.error || `${action} failed (${res.status})`);
  return data;
}

const since = (iso) => {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`;
};

/** A line's kind, from the runner's own markers: ▶ started, ✓ merged, ✕ failed, ■ blocked. */
const lineClass = (l) => (/^✓/.test(l) ? 'ok' : /^(✕|■)/.test(l) ? 'bad' : /^▶/.test(l) ? 'go' : /^(Finished|Stopped)/.test(l) ? 'end' : '');
export const logLine = (l) => `<span class="${lineClass(l)}">${esc(l)}</span>\n`;

export function renderRun(el, { app }) {
  const r = app.run;
  const f = app.runForm;
  const busy = r.state !== 'idle';
  const label = r.state === 'running' ? `Running · ${since(r.startedAt)}` : r.state === 'stopping' ? 'Stopping…' : r.finishedAt ? summary(r) : 'Idle';
  el.innerHTML = `
    <div class="run-panel" role="dialog" aria-label="Run agents">
      <header class="run-head">
        <h2>Run agents</h2>
        <span class="run-state s-${r.state}">${esc(label)}</span>
        <button class="modal-close run-close" data-run="close" aria-label="Close">${ICON.close}</button>
      </header>
      <p class="muted small">Hands every ready ticket to the cheapest agent strong enough for it, each in its own git worktree, and merges what passes. Same as <code>devstory run</code>. Every attempt spends real money or quota: preview first.</p>

      <form class="run-form" ${busy ? 'inert' : ''}>
        <label><span>Agents at once</span><input type="number" name="maxParallel" min="1" max="8" step="1" value="${esc(f.maxParallel)}"></label>
        <label><span>Minutes per attempt</span><input type="number" name="timeoutMinutes" min="1" max="240" step="1" placeholder="default" value="${esc(f.timeoutMinutes)}"></label>
        <label class="check"><input type="checkbox" name="review" ${f.review ? 'checked' : ''}><span>Review each ticket by an agent from another vendor before merging</span></label>
      </form>

      <div class="run-actions">
        ${busy
          ? `<button class="btn danger" data-run="stop" ${r.state === 'stopping' || app.runBusy ? 'disabled' : ''}>${r.state === 'stopping' ? 'Stopping…' : 'Stop'}</button>`
          : `<button class="btn-sub" data-run="preview" ${app.runBusy ? 'disabled' : ''}>Preview</button>
             <button class="btn" data-run="start" ${app.runBusy ? 'disabled' : ''}>Start run</button>`}
      </div>

      ${app.runError ? `<div class="alert red" role="alert">${esc(app.runError)}</div>` : ''}
      ${r.error ? `<div class="alert red">The run stopped with an error: ${esc(r.error)}</div>` : ''}

      ${app.runPreview && !busy ? `
        <section class="run-section">
          <h3>Who would get what</h3>
          <pre class="run-log">${app.runPreview.map(logLine).join('')}</pre>
        </section>` : ''}

      ${r.lines.length ? `
        <section class="run-section">
          <h3>${busy ? 'Output' : 'Last run'}</h3>
          <pre class="run-log live">${r.lines.map(logLine).join('')}</pre>
        </section>` : ''}
    </div>`;
  const log = el.querySelector('.run-log.live');
  if (log) log.scrollTop = log.scrollHeight;
}

function summary(r) {
  const x = r.result;
  if (!x) return r.error ? 'Failed' : 'Idle';
  return `${x.cancelled ? 'Stopped' : 'Finished'}: ${x.merged} merged${x.blockedTickets?.length ? `, ${x.blockedTickets.length} blocked` : ''}`;
}

// devstory UI: routing, live data (SSE), replay, and view dispatch.
// The browser folds the same event log with the same reducer as the server,
// so replaying history is just folding fewer events.

import { reduce, progress, activeTicket, buildOrder, columnOf } from '/shared/reducer.js';
import { esc, clock, ICON, reducedMotion } from './lib.js';
import { orb, orbLabel } from './orb.js';
import { renderBoard, isMultiAgent } from './views/board.js';
import { renderStory } from './views/story.js';
import { renderMap } from './views/map.js';
import { renderActivity } from './views/activity.js';
import { renderScores } from './views/scores.js';
import { renderCard } from './views/card.js';
import { renderHome } from './views/home.js';
import { renderRun, runRequest, logLine, RUN_IDLE } from './views/run.js';

const VIEWS = ['board', 'story', 'map', 'activity', 'scores'];
const VIEW_LABEL = { board: 'Board', story: 'Story', map: 'Map', activity: 'Activity', scores: 'Scores' };

export const app = {
  route: { projectId: undefined, view: '' },
  projects: [],
  agents: [], // profiles from ~/.devstory/agents.json, for scoreboard tiers and prices
  events: [],
  missing: false,
  replay: false, // replay bar open
  cursor: null, // null = live; otherwise number of events folded
  playing: null,
  conn: 'connecting',
  selected: null,
  planFilter: 'all',
  agentFilter: 'all', // board: show one agent's tickets
  run: { ...RUN_IDLE }, // the project's `devstory run`, as the hub reports it
  runOpen: false, // run panel showing
  runForm: { maxParallel: 1, timeoutMinutes: '', review: false },
  runPreview: null, // dry-run lines
  runError: null,
  runBusy: false, // a request is in flight
  practice: false,
  revealed: new Set(),
  hints: new Map(),
  changed: new Map(), // ticketId -> when it last changed (brief highlight)
  _state: null,
  _key: '',
};

export function state() {
  const n = app.cursor ?? app.events.length;
  const key = `${app.route.projectId}:${app.events.length}:${n}`;
  if (key !== app._key) {
    app._state = reduce(app.events, n);
    app._key = key;
  }
  return app._state;
}

const $ = (sel) => document.querySelector(sel);
const els = { top: $('#top'), main: $('#main'), replay: $('#replay'), overlay: $('#overlay'), run: $('#runpanel') };

// ---------- routing ----------

function parseRoute() {
  const m = location.pathname.match(/^\/p\/([a-f0-9]{10})(?:\/(\w+))?/);
  if (!m) return { projectId: null, view: 'home' };
  const view = m[2] === 'timeline' ? 'activity' : m[2];
  return { projectId: m[1], view: VIEWS.includes(view) ? view : 'board' };
}

export function navigate(path) {
  if (path === location.pathname) return;
  history.pushState(null, '', path);
  transition(onRoute);
}

/** Cross-fade between views (and slide the tab underline) where the browser supports view transitions. */
function transition(update) {
  if (!document.startViewTransition || reducedMotion()) return update();
  document.startViewTransition(update);
}

/** The board column of every step in build order: what the build orb draws. */
export function orbSteps(s, planId = null) {
  return buildOrder(s)
    .map((id) => s.tickets[id])
    .filter((t) => t.status !== 'cancelled' && (!planId || t.planId === planId))
    .map((t) => columnOf(s, t));
}

async function onRoute() {
  const r = parseRoute();
  const projectChanged = r.projectId !== app.route.projectId;
  const viewChanged = r.view !== app.route.view;
  app.route = r;
  if (projectChanged) await openProject(r.projectId);
  render();
  if (viewChanged) window.scrollTo(0, 0);
}

// ---------- data ----------

let source = null;

async function loadProjects() {
  try {
    app.projects = await (await fetch('/api/projects')).json();
  } catch {
    app.projects = [];
  }
}

/** Agent profiles (tiers, prices) for the scoreboard. Loaded once; the view re-renders when they arrive. */
let agentsRequest = null;
function loadAgents() {
  agentsRequest ||= fetch('/api/agents')
    .then((r) => r.json())
    .then((d) => {
      app.agents = d.profiles || [];
      if (['scores', 'board'].includes(app.route.view)) renderMain(); // prices change the cost figures
    })
    .catch(() => {});
  return agentsRequest;
}

async function openProject(id) {
  source?.close();
  source = null;
  stopPlaying();
  Object.assign(app, { events: [], cursor: null, replay: false, selected: null, planFilter: 'all', agentFilter: 'all', missing: false, _key: '', run: { ...RUN_IDLE }, runPreview: null, runError: null, runBusy: false });
  app.revealed.clear();
  app.hints.clear();
  if (!id) return loadProjects();
  loadProjects().then(renderTop);
  loadAgents();
  const res = await fetch(`/api/projects/${id}/events`).catch(() => null);
  if (!res || !res.ok) {
    app.missing = true;
    return;
  }
  app.events = (await res.json()).events;
  connect(id);
}

function connect(id) {
  source = new EventSource(`/api/projects/${id}/stream?from=${app.events.length}`);
  source.onopen = () => setConn('live');
  source.onerror = () => setConn('offline');
  source.addEventListener('append', (e) => {
    if (app.route.projectId !== id) return;
    const { from, events } = JSON.parse(e.data);
    if (from > app.events.length) return openProject(id).then(render); // missed something: reload
    const fresh = events.slice(app.events.length - from); // a reconnect may resend what we have
    if (!fresh.length) return;
    app.events.push(...fresh);
    markChanged(fresh);
    if (app.cursor === null) render();
    else renderReplay();
  });
  source.addEventListener('reset', () => openProject(id).then(render));
  source.addEventListener('run', (e) => {
    if (app.route.projectId !== id) return;
    onRunEvent(JSON.parse(e.data));
  });
}

// ---------- run panel ----------

/** snapshot (on connect): whole state + buffered output · state: running/stopping/idle · line: one output line */
function onRunEvent(ev) {
  if (ev.kind === 'line') {
    app.run.lines.push(ev.line);
    if (app.run.lines.length > 500) app.run.lines.shift();
    // Append in place rather than re-render: keeps the scroll position and costs nothing per line.
    const log = els.run.querySelector('.run-log.live');
    if (!app.runOpen) return;
    if (!log) return renderRunPanel();
    const stick = log.scrollTop + log.clientHeight >= log.scrollHeight - 8;
    log.insertAdjacentHTML('beforeend', logLine(ev.line));
    if (stick) log.scrollTop = log.scrollHeight;
    return;
  }
  const { kind, ...rest } = ev;
  app.run = { ...app.run, ...rest, lines: kind === 'snapshot' ? rest.lines : rest.state === 'running' && app.run.state === 'idle' ? [] : app.run.lines };
  if (kind !== 'snapshot' && rest.state === 'running') app.runPreview = null;
  renderTop();
  renderRunPanel();
}

async function runAction(action) {
  if (action === 'toggle' || action === 'close') {
    app.runOpen = action === 'toggle' ? !app.runOpen : false;
    return renderRunPanel();
  }
  const id = app.route.projectId;
  app.runBusy = true;
  app.runError = null;
  renderRunPanel();
  try {
    const res = await runRequest(id, action, action === 'stop' ? {} : app.runForm);
    if (action === 'preview') app.runPreview = res.lines;
    else onRunEvent({ kind: 'state', ...res, lines: undefined }); // the SSE event may arrive after the reply
  } catch (err) {
    app.runError = err.message;
  } finally {
    app.runBusy = false;
    renderRunPanel();
  }
}

function renderRunPanel() {
  const open = app.runOpen && Boolean(app.route.projectId) && !app.missing;
  els.run.hidden = !open;
  document.body.classList.toggle('run-open', open);
  if (open) renderRun(els.run, { app });
  else els.run.innerHTML = '';
}

els.run.addEventListener('input', (e) => {
  const f = e.target;
  if (!f.name || !(f.name in app.runForm)) return;
  app.runForm[f.name] = f.type === 'checkbox' ? f.checked : f.value;
});

// Keep "Running · 3 min" honest without re-rendering on every tick.
setInterval(() => {
  if (app.runOpen && app.run.state === 'running') {
    const el = els.run.querySelector('.run-state');
    const mins = Math.floor((Date.now() - Date.parse(app.run.startedAt)) / 60000);
    if (el) el.textContent = `Running · ${mins ? `${mins} min` : `${Math.round((Date.now() - Date.parse(app.run.startedAt)) / 1000)} s`}`;
  }
}, 5000);

function setConn(c) {
  if (app.conn === c) return;
  app.conn = c;
  renderTop();
}

function markChanged(events) {
  const s = state();
  for (const ev of events) {
    const id = ev.ticketId || ev.ticket?.id || (ev.type === 'file.touched' ? activeTicket(s)?.id : null);
    if (id) app.changed.set(id, Date.now());
  }
  setTimeout(() => {
    for (const [id, t] of app.changed) if (Date.now() - t > 1800) app.changed.delete(id);
  }, 2000);
}

// ---------- actions ----------

export const actions = {
  open(id) {
    app.selected = id;
    renderModal();
    els.overlay.querySelector('.modal-close')?.focus();
  },
  close() {
    app.selected = null;
    renderModal();
  },
  jump(i) {
    stopPlaying();
    app.replay = true;
    app.cursor = Math.min(i + 1, app.events.length);
    navigate(`/p/${app.route.projectId}`);
    render();
  },
  rerender: () => render(),
};

const ctx = () => ({ s: state(), app, actions, live: app.cursor === null });

document.addEventListener('click', (e) => {
  const nav = e.target.closest('a[data-nav]');
  if (nav && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) {
    e.preventDefault();
    els.top.querySelector('details[open]')?.removeAttribute('open');
    return navigate(nav.getAttribute('href'));
  }
  const open = e.target.closest('[data-open]');
  if (open) return actions.open(open.dataset.open);
  const jump = e.target.closest('[data-jump]');
  if (jump) return actions.jump(Number(jump.dataset.jump));
  const plan = e.target.closest('[data-plan]');
  if (plan) {
    app.planFilter = plan.dataset.plan;
    return renderMain();
  }
  const who = e.target.closest('[data-agent]');
  if (who) {
    app.agentFilter = who.dataset.agent;
    return renderMain();
  }
  const ra = e.target.closest('[data-run]');
  if (ra && !ra.disabled) {
    e.preventDefault();
    return runAction(ra.dataset.run);
  }
  const rp = e.target.closest('[data-replay]');
  if (rp) return replay(rp.dataset.replay);
  if (e.target.closest('.modal-close') || e.target === els.overlay) return actions.close();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && app.selected) actions.close();
  else if (e.key === 'Escape' && app.runOpen) runAction('close');
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-open][tabindex]')) {
    e.preventDefault();
    actions.open(e.target.dataset.open);
  }
});

// ---------- replay ----------

function replay(cmd) {
  if (cmd === 'open') {
    app.replay = true;
    return replay('play');
  }
  if (cmd === 'exit') {
    stopPlaying();
    app.replay = false;
    app.cursor = null;
  } else if (cmd === 'start') {
    stopPlaying();
    app.cursor = Math.min(2, app.events.length);
  } else if (cmd === 'play') {
    if (app.playing) {
      stopPlaying();
      return renderReplay();
    }
    if (app.cursor === null || app.cursor >= app.events.length) app.cursor = Math.min(2, app.events.length);
    app.playing = setInterval(() => {
      app.cursor = (app.cursor ?? 0) + 1;
      if (app.cursor >= app.events.length) {
        app.cursor = app.events.length;
        stopPlaying();
      }
      render();
    }, 260);
  }
  render();
}

function stopPlaying() {
  if (app.playing) clearInterval(app.playing);
  app.playing = null;
}

els.replay.addEventListener('input', (e) => {
  if (!e.target.matches('input[type=range]')) return;
  stopPlaying();
  app.cursor = Number(e.target.value);
  renderTop();
  renderMain();
  renderReplayLabel();
  if (app.selected) renderModal();
});

// ---------- rendering ----------

function render() {
  renderTop();
  renderMain();
  renderReplay();
  renderRunPanel();
  if (app.selected) renderModal();
}

function renderTop() {
  const { projectId, view } = app.route;
  const s = projectId && !app.missing ? state() : null;
  const p = s ? progress(s) : null;
  const name = s?.project?.name || app.projects.find((x) => x.id === projectId)?.name || '';
  const others = app.projects.filter((x) => x.id !== projectId);
  document.title = name ? `${name} · devstory` : 'devstory';
  const steps = s ? orbSteps(s) : [];
  els.top.innerHTML = `
    <a class="logo" href="/" data-nav aria-label="devstory: all boards">${orb(steps.length ? steps : ['done', 'done', 'in_progress', 'ready', 'backlog', 'backlog'], { size: 26 })}<span>devstory</span></a>
    ${projectId ? `<span class="crumb" aria-hidden="true">/</span>
      <details class="switch">
        <summary><span>${esc(name || 'Unknown project')}</span>${ICON.chevron}</summary>
        <div class="menu">
          ${others.map((o) => `<a href="/p/${o.id}" data-nav><b>${esc(o.name)}</b><span>${esc(o.goal || o.root)}</span></a>`).join('')}
          <a href="/" data-nav class="menu-all">All boards</a>
        </div>
      </details>
      <nav class="tabs" aria-label="Views">
        ${VIEWS.filter((v) => v !== 'scores' || v === view || (s && isMultiAgent(s))).map((v) => `<a href="/p/${projectId}${v === 'board' ? '' : `/${v}`}" data-nav ${v === view ? 'aria-current="page"' : ''}>${VIEW_LABEL[v]}</a>`).join('')}
      </nav>
      <div class="top-right">
        ${p && p.total ? `<span class="done-count" title="${orbLabel(steps)}">${p.done} of ${p.total - p.cancelled} done</span>` : ''}
        <button class="top-btn run-btn${app.run.state !== 'idle' ? ' running' : ''}" data-run="toggle" aria-expanded="${app.runOpen}" title="${app.run.state !== 'idle' ? 'Agents are working: open the run' : 'Run agents on the ready tickets'}">${ICON.play}${app.run.state === 'running' ? 'Running' : app.run.state === 'stopping' ? 'Stopping' : 'Run'}</button>
        ${app.events.length > 2 && !app.replay ? `<button class="top-btn" data-replay="open">${ICON.replay}Replay</button>` : ''}
        <span class="status ${app.cursor !== null ? 'paused' : app.conn}">${app.cursor !== null ? 'Replaying' : app.conn === 'live' ? 'Live' : app.conn === 'offline' ? 'Offline' : 'Connecting'}</span>
      </div>` : ''}`;
}

function renderMain() {
  const { projectId, view } = app.route;
  document.body.dataset.view = projectId ? view : 'home';
  if (!projectId) return renderHome(els.main, { app });
  if (app.missing) {
    els.main.innerHTML = `
      <div class="empty">
        <h1>Board not found</h1>
        <p>The hub only knows projects that a devstory session has registered. Open a coding session in the project, or run <code>devstory ui</code> inside it.</p>
        <p><a href="/" data-nav>See all boards</a></p>
      </div>`;
    return;
  }
  const c = ctx();
  if (view === 'story') renderStory(els.main, c);
  else if (view === 'map') renderMap(els.main, c);
  else if (view === 'activity') renderActivity(els.main, c);
  else if (view === 'scores') renderScores(els.main, c);
  else renderBoard(els.main, c);
}

function renderModal() {
  const open = Boolean(app.selected);
  document.body.classList.toggle('modal-open', open);
  els.overlay.hidden = !open;
  if (open) renderCard(els.overlay, ctx());
  else els.overlay.innerHTML = '';
}

function renderReplay() {
  els.replay.hidden = !app.replay || !app.route.projectId;
  document.body.classList.toggle('replaying', !els.replay.hidden);
  if (els.replay.hidden) return;
  const total = app.events.length;
  els.replay.innerHTML = `
    <button class="icon-btn" data-replay="start" aria-label="Back to the start" title="Back to the start">${ICON.rewind}</button>
    <button class="icon-btn" data-replay="play" aria-label="${app.playing ? 'Pause' : 'Play'}" title="${app.playing ? 'Pause' : 'Play'}">${app.playing ? ICON.pause : ICON.play}</button>
    <input type="range" min="2" max="${total}" value="${app.cursor ?? total}" aria-label="Point in the build">
    <span class="replay-when"></span>
    <button class="btn-sub" data-replay="exit">Back to live</button>`;
  renderReplayLabel();
}

function renderReplayLabel() {
  const el = els.replay.querySelector('.replay-when');
  if (!el) return;
  const n = app.cursor ?? app.events.length;
  el.textContent = `${clock(app.events[n - 1]?.ts)} · ${n}/${app.events.length}`;
  const range = els.replay.querySelector('input[type=range]');
  if (range && document.activeElement !== range) range.value = String(n);
}

window.addEventListener('popstate', onRoute);
onRoute();

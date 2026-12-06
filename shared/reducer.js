// The event log is the source of truth. This reducer folds events into board state.
// It is shared by the MCP server, the hooks, the hub and the browser, so the same
// replay logic powers the live board, the story and the time-travel slider.

import { TYPE_RANK, topoOrder } from './graph.js';
import { normLevel, skillKey } from './pacing.js';

export const CLOSED = new Set(['done', 'cancelled']);
export const COLUMNS = ['backlog', 'ready', 'in_progress', 'blocked', 'done'];
export const ATTEMPT_OUTCOMES = ['passed', 'failed', 'timeout', 'rejected', 'error'];
const OUTCOME_VERB = { failed: 'failed', timeout: 'timed out', rejected: 'was rejected in review', error: 'errored' };
const FEED_LIMIT = 2000;
const UPDATABLE = ['title', 'description', 'acceptance', 'module', 'type', 'estimate', 'tier', 'concepts', 'skills', 'dependsOn'];

export function emptyState() {
  return {
    project: null, // { name, root, prefix, createdAt }
    plans: {},
    planOrder: [],
    tickets: {},
    ticketOrder: [],
    inProgress: [], // ticket ids, most recently started last ("the active ticket")
    untracked: { files: {}, edits: 0 }, // edits made while no ticket was active
    learner: { skills: {} }, // skillKey -> { name, level, note, ts }
    research: {}, // id -> research record
    researchOrder: [],
    pendingResearch: [], // research recorded before the plan it informs
    sessions: 0,
    seq: 0,
    planSeq: 0,
    events: 0,
    firstTs: null,
    lastTs: null,
    feed: [], // newest last: { ts, kind, ticketId, text }
  };
}

export function reduce(events, upto = events.length) {
  const s = emptyState();
  for (let i = 0; i < upto && i < events.length; i++) applyEvent(s, events[i]);
  return s;
}

export function applyEvent(s, ev) {
  if (!ev || typeof ev !== 'object') return s;
  s.events++;
  if (!s.firstTs) s.firstTs = ev.ts;
  s.lastTs = ev.ts;
  const t = ev.ticketId ? s.tickets[ev.ticketId] : null;

  switch (ev.type) {
    case 'project.init':
      s.project = { name: ev.name, root: ev.root, prefix: ev.prefix || 'T', createdAt: ev.ts };
      break;

    case 'plan.created': {
      const p = ev.plan || {};
      s.plans[p.id] = {
        id: p.id,
        goal: p.goal || '',
        summary: p.summary || '',
        architecture: normalizeArchitecture(p.architecture),
        stack: p.stack || [],
        researchSkipped: p.researchSkipped || '',
        research: s.pendingResearch.splice(0),
        createdAt: ev.ts,
        ticketIds: [],
        notes: [],
      };
      s.planOrder.push(p.id);
      s.planSeq = Math.max(s.planSeq, Number(String(p.id).replace(/\D/g, '')) || s.planSeq + 1);
      pushFeed(s, ev, 'plan', null, `Planned “${p.goal}”`);
      break;
    }

    case 'ticket.created': {
      const x = ev.ticket || {};
      if (!x.id || s.tickets[x.id]) break;
      const tk = {
        id: x.id,
        key: x.key || x.id,
        planId: x.planId || null,
        title: x.title || x.id,
        type: x.type || 'feature',
        module: x.module || '',
        description: x.description || '',
        acceptance: x.acceptance || [],
        dependsOn: x.dependsOn || [],
        concepts: x.concepts || [],
        skills: x.skills || [],
        estimate: x.estimate || 'M',
        tier: x.tier ?? null, // difficulty 1-3 set by the planner; null means the default for its type
        reason: x.reason || '',
        status: 'todo',
        createdAt: ev.ts,
        startedAt: null,
        completedAt: null,
        approach: '',
        statusReason: '',
        reopened: 0,
        claimedBy: null, // { agent, instance, ts }: the agent session that holds this ticket
        attempts: [], // { ts, agent, instance, outcome, reason, usage, durationMs }
        failures: 0, // attempts that did not pass; escalation reads this
        notes: [],
        files: {},
        completion: null,
        history: [{ ts: ev.ts, kind: 'created', text: x.reason || '' }],
      };
      s.tickets[tk.id] = tk;
      s.ticketOrder.push(tk.id);
      const n = Number(String(tk.id).split('-').pop());
      if (Number.isFinite(n) && n > s.seq) s.seq = n;
      if (tk.planId && s.plans[tk.planId]) s.plans[tk.planId].ticketIds.push(tk.id);
      if (x.reason) pushFeed(s, ev, 'created', tk.id, `Added ${tk.id} “${tk.title}” — ${x.reason}`);
      break;
    }

    case 'ticket.updated': {
      if (!t) break;
      const changed = [];
      for (const k of UPDATABLE) {
        if (ev.changes && ev.changes[k] !== undefined) {
          t[k] = ev.changes[k];
          changed.push(k);
        }
      }
      if (changed.length) t.history.push({ ts: ev.ts, kind: 'updated', text: `Changed ${changed.join(', ')}` });
      break;
    }

    case 'ticket.started': {
      if (!t) break;
      t.status = 'in_progress';
      t.startedAt = t.startedAt || ev.ts;
      if (ev.approach) t.approach = ev.approach;
      // Whoever starts an unclaimed ticket holds it, so their edits and notes find their way back to it.
      if (ev.instance && !t.claimedBy) t.claimedBy = { agent: ev.agent || ev.instance, instance: ev.instance, ts: ev.ts };
      s.inProgress = s.inProgress.filter((id) => id !== t.id).concat(t.id);
      t.history.push({ ts: ev.ts, kind: 'started', text: ev.approach || '' });
      pushFeed(s, ev, 'started', t.id, `Started ${t.id} “${t.title}”`);
      break;
    }

    case 'ticket.status': {
      if (!t) break;
      const prev = t.status;
      t.status = ev.status;
      t.statusReason = ev.reason || '';
      if (ev.status === 'in_progress') s.inProgress = s.inProgress.filter((id) => id !== t.id).concat(t.id);
      else s.inProgress = s.inProgress.filter((id) => id !== t.id);
      if (ev.status === 'todo' && prev === 'done') {
        t.completedAt = null;
        t.reopened++;
      }
      if (ev.status === 'cancelled' || ev.status === 'todo') t.claimedBy = null; // back in the pool, or gone
      t.history.push({ ts: ev.ts, kind: ev.status, text: ev.reason || '' });
      const verb = { blocked: 'Blocked', cancelled: 'Cancelled', todo: prev === 'done' ? 'Reopened' : 'Moved back' }[ev.status] || 'Updated';
      pushFeed(s, ev, ev.status, t.id, `${verb} ${t.id}${ev.reason ? ` — ${ev.reason}` : ''}`);
      break;
    }

    case 'ticket.note': {
      const note = { ts: ev.ts, kind: ev.kind || 'note', text: ev.text || '', alternatives: ev.alternatives || [] };
      if (t) t.notes.push(note);
      else if (ev.planId && s.plans[ev.planId]) s.plans[ev.planId].notes.push(note);
      const label = { decision: 'Decision', problem: 'Problem', learning: 'Learned', note: 'Note' }[note.kind] || 'Note';
      pushFeed(s, ev, note.kind, t ? t.id : null, `${label}${t ? ` on ${t.id}` : ''}: ${note.text}`);
      break;
    }

    case 'ticket.completed': {
      if (!t) break;
      const wasDone = t.status === 'done';
      t.status = 'done';
      t.statusReason = '';
      t.startedAt = t.startedAt || ev.ts;
      if (!wasDone) t.completedAt = ev.ts;
      t.completion = mergeCompletion(t.completion, ev.completion || {});
      for (const f of t.completion.files || []) {
        if (!t.files[f]) t.files[f] = { path: f, added: 0, removed: 0, touches: 0, snippet: '', lang: langOf(f), declared: true };
      }
      s.inProgress = s.inProgress.filter((id) => id !== t.id);
      t.claimedBy = null;
      t.history.push({ ts: ev.ts, kind: wasDone ? 'amended' : 'done', text: ev.completion?.summary || '' });
      if (!wasDone) pushFeed(s, ev, 'done', t.id, `Completed ${t.id} “${t.title}”`);
      break;
    }

    // Several agents may append a claim for the same ticket at nearly the same moment.
    // The log has one order, so the rule is simple and every reader agrees: the first
    // claim wins, and later claims by other sessions are recorded as lost.
    case 'ticket.claimed': {
      if (!t || CLOSED.has(t.status) || !ev.instance) break;
      const who = { agent: ev.agent || ev.instance, instance: ev.instance };
      if (t.claimedBy) {
        if (t.claimedBy.instance !== who.instance) {
          t.history.push({ ts: ev.ts, kind: 'claim-lost', text: `${who.agent} lost the claim to ${t.claimedBy.agent}` });
        }
        break; // re-claiming your own ticket changes nothing
      }
      t.claimedBy = { ...who, ts: ev.ts };
      t.history.push({ ts: ev.ts, kind: 'claimed', text: who.agent });
      pushFeed(s, ev, 'claimed', t.id, `${who.agent} claimed ${t.id} “${t.title}”`);
      break;
    }

    case 'ticket.released': {
      if (!t || !t.claimedBy) break;
      // Only the holder can release, unless the event has no instance (a forced release by the user or launcher).
      if (ev.instance && ev.instance !== t.claimedBy.instance) break;
      const holder = t.claimedBy.agent;
      t.claimedBy = null;
      t.history.push({ ts: ev.ts, kind: 'released', text: ev.reason || '' });
      pushFeed(s, ev, 'released', t.id, `${holder} released ${t.id}${ev.reason ? ` — ${ev.reason}` : ''}`);
      break;
    }

    // One agent's try at a ticket. The runner records one per launched job; agents opened by hand
    // record a failure when they give up (report_attempt) and a pass when they complete the ticket.
    case 'ticket.attempt': {
      if (!t) break;
      const outcome = ATTEMPT_OUTCOMES.includes(ev.outcome) ? ev.outcome : 'error';
      const attempt = {
        ts: ev.ts,
        agent: ev.agent || ev.instance || '',
        instance: ev.instance || '',
        outcome,
        reason: ev.reason || '',
        usage: ev.usage || null, // { inputTokens, outputTokens, costUsd }
        durationMs: Number.isFinite(ev.durationMs) ? ev.durationMs : null,
      };
      t.attempts.push(attempt);
      const label = attempt.agent || 'An agent';
      if (outcome === 'passed') {
        t.history.push({ ts: ev.ts, kind: 'attempt-passed', text: label });
        break;
      }
      // A failed try puts the ticket back in the pool, and a rejected review reopens a finished one.
      t.failures++;
      t.claimedBy = null;
      s.inProgress = s.inProgress.filter((id) => id !== t.id);
      if (t.status === 'done') {
        t.completedAt = null;
        t.reopened++;
      }
      if (t.status === 'in_progress' || t.status === 'done') t.status = 'todo';
      t.history.push({ ts: ev.ts, kind: `attempt-${outcome}`, text: `${label}${attempt.reason ? `: ${attempt.reason}` : ''}` });
      pushFeed(s, ev, outcome, t.id, `${label}'s attempt at ${t.id} ${OUTCOME_VERB[outcome]}${attempt.reason ? ` — ${attempt.reason}` : ''}`);
      break;
    }

    case 'file.touched': {
      // Most specific first: the ticket the launcher assigned, then the editing agent's own
      // ticket, then (single-agent boards, older logs) whatever was started last.
      const target = t || activeTicketFor(s, ev) || activeTicket(s);
      const bucket = target ? target.files : s.untracked.files;
      if (!target) s.untracked.edits++;
      const f = bucket[ev.path] || (bucket[ev.path] = { path: ev.path, added: 0, removed: 0, touches: 0, snippet: '', lang: langOf(ev.path) });
      f.added += ev.added || 0;
      f.removed += ev.removed || 0;
      f.touches++;
      if (ev.created) f.created = true;
      // keep the most substantial version of the code: a full write teaches more than a 3-line tweak
      if (ev.snippet && ev.snippet.length >= (f.snippet || '').length) f.snippet = ev.snippet;
      f.lastTs = ev.ts;
      break;
    }

    case 'research.recorded': {
      const r = ev.research || {};
      if (!r.id || s.research[r.id]) break;
      s.research[r.id] = {
        id: r.id,
        useCase: r.useCase || '',
        questions: r.questions || [],
        findings: r.findings || [],
        options: r.options || [],
        recommendation: r.recommendation || '',
        stack: r.stack || [],
        ts: ev.ts,
      };
      s.researchOrder.push(r.id);
      const plan = ev.planId && s.plans[ev.planId];
      if (plan) plan.research.push(r.id);
      else s.pendingResearch.push(r.id);
      pushFeed(s, ev, 'research', null, `Researched ${r.useCase ? `“${truncate(r.useCase, 90)}”` : 'the design'} (${(r.findings || []).length} findings)`);
      break;
    }

    case 'learner.profile': {
      const rated = [];
      for (const x of ev.skills || []) {
        const level = normLevel(x?.level);
        const key = skillKey(x?.name);
        if (!key || !level) continue;
        s.learner.skills[key] = { name: String(x.name).trim(), level, note: x.note || '', ts: ev.ts };
        rated.push(`${String(x.name).trim()} (${level})`);
      }
      if (rated.length) pushFeed(s, ev, 'profile', null, `Learner levels: ${rated.join(', ')}`);
      break;
    }

    case 'session.started':
      s.sessions++;
      pushFeed(s, ev, 'session', null, `Session ${s.sessions} started${ev.source && ev.source !== 'startup' ? ` (${ev.source})` : ''}`);
      break;

    default:
      break;
  }
  return s;
}

function pushFeed(s, ev, kind, ticketId, text) {
  s.feed.push({ ts: ev.ts, kind, ticketId, text, i: s.events - 1 }); // i: index of the event in the log
  if (s.feed.length > FEED_LIMIT) s.feed.splice(0, s.feed.length - FEED_LIMIT);
}

function truncate(t, n) {
  t = String(t);
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
}

function normalizeArchitecture(a) {
  a = a || {};
  return {
    style: a.style || '',
    modules: (a.modules || []).map((m) => ({
      name: m.name || '',
      responsibility: m.responsibility || '',
      dependsOn: m.depends_on || m.dependsOn || [],
    })),
    decisions: (a.decisions || []).map((d) => ({
      title: d.title || '',
      choice: d.choice || '',
      alternatives: d.alternatives || [],
      why: d.why || '',
    })),
  };
}

function mergeCompletion(prev, next) {
  if (!prev) return { concepts: [], highlights: [], files: [], followups: [], ...next };
  const out = { ...prev };
  for (const [k, v] of Object.entries(next)) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && k !== 'walkthrough') out[k] = dedupe([...(prev[k] || []), ...v]);
    else out[k] = v;
  }
  return out;
}

function dedupe(arr) {
  const seen = new Set();
  return arr.filter((x) => {
    const key = typeof x === 'string' ? x : JSON.stringify(x);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const LANGS = {
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'jsx', ts: 'typescript', tsx: 'tsx',
  py: 'python', rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', cs: 'csharp', php: 'php',
  swift: 'swift', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', sql: 'sql', sh: 'bash', ps1: 'powershell',
  json: 'json', yml: 'yaml', yaml: 'yaml', toml: 'toml', md: 'markdown', html: 'html', css: 'css',
  scss: 'scss', vue: 'vue', svelte: 'svelte', dart: 'dart', lua: 'lua', ex: 'elixir', prisma: 'prisma',
};
export function langOf(file = '') {
  const ext = String(file).split('.').pop().toLowerCase();
  return LANGS[ext] || '';
}

// ---------- derived views ----------

export function activeTicket(s) {
  const id = s.inProgress[s.inProgress.length - 1];
  return id ? s.tickets[id] : null;
}

/**
 * The in-progress ticket held by this agent: same session (instance) first, then same agent id.
 * Most recently started wins within each. Null when the agent holds nothing in progress.
 * @param {{ agent?: string, instance?: string }} who
 */
export function activeTicketFor(s, who = {}) {
  const held = s.inProgress.map((id) => s.tickets[id]).filter((x) => x?.claimedBy).reverse();
  if (who.instance) {
    const mine = held.find((x) => x.claimedBy.instance === who.instance);
    if (mine) return mine;
  }
  if (who.agent) return held.find((x) => x.claimedBy.agent === who.agent) || null;
  return null;
}

export function depsDone(s, t) {
  return t.dependsOn.every((d) => !s.tickets[d] || CLOSED.has(s.tickets[d].status));
}

export function isReady(s, t) {
  return t.status === 'todo' && depsDone(s, t);
}

/** Ready and not held by any agent: what claim_next and the runner may hand out. */
export function isClaimable(s, t) {
  return isReady(s, t) && !t.claimedBy;
}

/** Which board column a ticket sits in. "ready" vs "backlog" is derived from dependencies. */
export function columnOf(s, t) {
  if (t.status === 'todo') return depsDone(s, t) ? 'ready' : 'backlog';
  if (t.status === 'cancelled') return 'done';
  return t.status;
}

export function dependentsMap(s) {
  const m = new Map();
  for (const id of s.ticketOrder) m.set(id, []);
  for (const id of s.ticketOrder) for (const d of s.tickets[id].dependsOn) if (m.has(d)) m.get(d).push(id);
  return m;
}

export function rankOf(t) {
  return TYPE_RANK[t?.type] ?? 3;
}

/** The order a developer would naturally build these tickets in: dependencies first, foundations before features. */
export function buildOrder(s, ids = s.ticketOrder) {
  return topoOrder(ids, (id) => s.tickets[id]?.dependsOn, (id) => rankOf(s.tickets[id]));
}

/** The next ticket to pick up: in-progress first, otherwise the first ready ticket in build order. */
export function nextUp(s) {
  const active = activeTicket(s);
  if (active) return active;
  for (const id of buildOrder(s)) {
    const t = s.tickets[id];
    if (isReady(s, t)) return t;
  }
  return null;
}

export function progress(s, ids = s.ticketOrder) {
  const p = { total: 0, done: 0, cancelled: 0, inProgress: 0, blocked: 0, ready: 0, backlog: 0, pct: 0 };
  for (const id of ids) {
    const t = s.tickets[id];
    if (!t) continue;
    p.total++;
    if (t.status === 'done') p.done++;
    else if (t.status === 'cancelled') p.cancelled++;
    else if (t.status === 'in_progress') p.inProgress++;
    else if (t.status === 'blocked') p.blocked++;
    else if (depsDone(s, t)) p.ready++;
    else p.backlog++;
  }
  const denom = p.total - p.cancelled;
  p.pct = denom ? Math.round((p.done / denom) * 100) : 0;
  return p;
}

export function fileStats(files) {
  let added = 0, removed = 0;
  const list = Object.values(files || {});
  for (const f of list) {
    added += f.added || 0;
    removed += f.removed || 0;
  }
  return { count: list.length, added, removed };
}

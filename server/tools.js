// The MCP tools the agent uses to plan, track and narrate its work.

import fs from 'node:fs';
import path from 'node:path';
import { TICKET_TYPES, findCycle } from '../shared/graph.js';
import {
  CLOSED, activeTicket, buildOrder, dependentsMap, fileStats, isReady, nextUp, progress,
} from '../shared/reducer.js';
import { lintPlan } from './lint.js';
import { openBrowser } from './hub-client.js';
import { PKG_ROOT } from './paths.js';

export const PLAYBOOK_DIR = path.join(PKG_ROOT, 'skills', 'devstory', 'playbooks');

// ---------- small helpers ----------

const str = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const strs = (v) => arr(v).map(str).filter(Boolean);
const slug = (v) => str(v).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
const bullets = (items, prefix = '  - ') => items.map((x) => prefix + x).join('\n');
const line = (t) => `${t.id} [${t.type}] ${t.title}${t.module ? ` · ${t.module}` : ''}`;
const ok = (parts) => ({ content: [{ type: 'text', text: [].concat(parts).filter(Boolean).join('\n\n') }] });
const fail = (text) => ({ content: [{ type: 'text', text }], isError: true });

const TYPE_ALIASES = {
  impl: 'implementation', implement: 'implementation', tests: 'test', testing: 'test',
  setup: 'foundation', config: 'foundation', scaffold: 'foundation', scaffolding: 'foundation', base: 'foundation',
  contract: 'interface', abstraction: 'interface', api: 'feature', ui: 'feature', bug: 'fix', bugfix: 'fix',
  doc: 'docs', documentation: 'docs', wiring: 'integration', glue: 'integration', research: 'spike',
  ops: 'infra', deploy: 'infra', ci: 'infra',
};
const normType = (v) => {
  const t = slug(v).replace(/-/g, '');
  return TICKET_TYPES.includes(t) ? t : TYPE_ALIASES[t] || 'feature';
};
const normEstimate = (v) => {
  const e = str(v).toUpperCase()[0];
  return ['S', 'M', 'L'].includes(e) ? e : 'M';
};

export function findTicket(s, ref) {
  const r = str(ref);
  if (!r) return null;
  const up = r.toUpperCase();
  if (s.tickets[up]) return s.tickets[up];
  const key = slug(r);
  return Object.values(s.tickets).find((t) => t.id.toUpperCase() === up || t.key === key) || null;
}

function notFound(s, ref) {
  const open = buildOrder(s).map((id) => s.tickets[id]).filter((t) => !CLOSED.has(t.status)).slice(0, 8);
  return `No ticket "${ref}".${open.length ? ` Open tickets:\n${bullets(open.map(line))}` : ''}`;
}

/** Validate and number a batch of tickets. `depends_on` may use keys from the batch or existing ids/keys. */
export function normalizeTickets(raws, s) {
  const errors = [];
  const out = [];
  const keyToId = new Map();
  let seq = s.seq;
  const prefix = s.project?.prefix || 'T';
  arr(raws).forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return errors.push(`tickets[${i}] must be an object.`);
    const title = str(raw.title);
    if (!title) return errors.push(`tickets[${i}] needs a title.`);
    const key = slug(raw.key || title) || `t${i + 1}`;
    if (keyToId.has(key)) return errors.push(`Duplicate key "${key}" (tickets[${i}]). Keys must be unique within one call.`);
    const id = `${prefix}-${++seq}`;
    keyToId.set(key, id);
    out.push({
      id, key, title,
      type: normType(raw.type),
      module: str(raw.module),
      description: str(raw.description),
      acceptance: strs(raw.acceptance),
      concepts: strs(raw.concepts),
      estimate: normEstimate(raw.estimate),
      dependsOn: [],
      _deps: strs(raw.depends_on ?? raw.dependsOn),
    });
  });
  for (const t of out) {
    for (const ref of t._deps) {
      const id = keyToId.get(slug(ref)) || findTicket(s, ref)?.id;
      if (!id) errors.push(`${t.id} “${t.title}” depends on unknown "${ref}". Use a key from this call or an existing ticket id.`);
      else if (id === t.id) errors.push(`${t.id} depends on itself.`);
      else if (!t.dependsOn.includes(id)) t.dependsOn.push(id);
    }
    delete t._deps;
  }
  return { tickets: out, errors };
}

function cleanArchitecture(a) {
  a = a && typeof a === 'object' ? a : {};
  return {
    style: str(a.style),
    modules: arr(a.modules)
      .filter((m) => m && str(m.name))
      .map((m) => ({ name: str(m.name), responsibility: str(m.responsibility), depends_on: strs(m.depends_on ?? m.dependsOn) })),
    decisions: arr(a.decisions)
      .filter((d) => d && str(d.title))
      .map((d) => ({ title: str(d.title), choice: str(d.choice), alternatives: strs(d.alternatives), why: str(d.why) })),
  };
}

function lintBlock(l) {
  const parts = [];
  if (l.warnings.length) parts.push(`Design warnings (fix with update_ticket / add_tickets where you agree):\n${bullets(l.warnings)}`);
  if (l.hints.length) parts.push(`Hints:\n${bullets(l.hints)}`);
  return parts.join('\n\n');
}

// ---------- playbooks ----------

function readFrontMatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  const meta = {};
  if (m) for (const l of m[1].split(/\r?\n/)) {
    const kv = l.match(/^(\w+):\s*(.*)$/);
    if (kv) meta[kv[1]] = kv[2].trim();
  }
  return { meta, body: m ? text.slice(m[0].length) : text };
}

export function listPlaybooks() {
  try {
    return fs.readdirSync(PLAYBOOK_DIR)
      .filter((f) => f.endsWith('.md'))
      .map((f) => {
        const { meta } = readFrontMatter(fs.readFileSync(path.join(PLAYBOOK_DIR, f), 'utf8'));
        return { name: f.replace(/\.md$/, ''), title: meta.title || f, useWhen: meta.use_when || '' };
      });
  } catch {
    return [];
  }
}

// ---------- tool definitions ----------

const TICKET_SCHEMA = {
  type: 'object',
  required: ['title'],
  properties: {
    key: { type: 'string', description: 'Short unique slug that depends_on can reference within this call, e.g. "tts-base".' },
    title: { type: 'string', description: 'Imperative and specific, e.g. "Define abstract TTSProvider interface".' },
    type: { type: 'string', enum: TICKET_TYPES, description: 'foundation/infra: config, scaffolding, schema. interface: contracts, base classes, types. implementation/feature: concrete behaviour. integration: wiring pieces together. test, docs, refactor, fix, spike, chore.' },
    module: { type: 'string', description: 'Module this ticket belongs to (one of architecture.modules).' },
    description: { type: 'string', description: 'What this piece is for and why it comes at this point in the build.' },
    acceptance: { type: 'array', items: { type: 'string' }, description: '1-4 checkable outcomes that define done.' },
    depends_on: { type: 'array', items: { type: 'string' }, description: 'Keys from this call, or existing ticket ids, that must be finished first.' },
    concepts: { type: 'array', items: { type: 'string' }, description: 'Engineering concepts a learner meets here, e.g. "abstract base class", "repository pattern", "migrations".' },
    estimate: { type: 'string', enum: ['S', 'M', 'L'], description: 'S ≈ <50 changed lines, M ≈ <200. L means: split it.' },
  },
};

export function createTools(ctx) {
  const { store, hub } = ctx;
  const playbooks = listPlaybooks();

  async function boardUrl({ open = false } = {}) {
    const url = await hub.url();
    if (url && open && ctx.autoOpen && !ctx.opened.has(store.id)) {
      ctx.opened.add(store.id);
      openBrowser(url);
    }
    return url;
  }

  function afterWrite() {
    const s = store.state();
    store.writeStory(s);
    return s;
  }

  return [
    {
      name: 'get_playbook',
      description:
        'Get a proven decomposition for a kind of system (typical modules, build order, example tickets, concepts, pitfalls). ' +
        'Read the closest one before calling plan. Call without archetype to list them.',
      inputSchema: {
        type: 'object',
        properties: {
          archetype: {
            type: 'string',
            description: `One of: ${playbooks.map((p) => p.name).join(', ') || 'general'}. Omit to list all with when-to-use notes.`,
          },
        },
      },
      handler: async ({ archetype } = {}) => {
        const name = slug(archetype);
        const hit = playbooks.find((p) => p.name === name);
        if (!hit) {
          return ok([
            name ? `No playbook "${archetype}".` : '',
            `Playbooks (pick the closest; combine if the system has several shapes):\n${bullets(playbooks.map((p) => `${p.name}: ${p.title}${p.useWhen ? ` (use when: ${p.useWhen})` : ''}`))}`,
          ]);
        }
        const { body } = readFrontMatter(fs.readFileSync(path.join(PLAYBOOK_DIR, `${hit.name}.md`), 'utf8'));
        return ok(body.trim());
      },
    },

    {
      name: 'plan',
      description:
        'Break the current request into tickets BEFORE writing code. Use it for any task needing more than ~2 steps; skip it for questions and one-line fixes. ' +
        'Design first: name modules with one responsibility each, define contracts (interfaces, base classes, schemas) before implementations, ' +
        'and order work so each ticket builds on finished ones (foundation → interface → implementation → integration → test). ' +
        'Keep tickets small (S/M) and independently verifiable. The server reviews the design (dependency cycles, oversized tickets, module coupling, missing tests) ' +
        'and returns ticket ids, the build order, warnings to address, and the live board URL to share with the user.',
      inputSchema: {
        type: 'object',
        required: ['goal', 'tickets'],
        properties: {
          goal: { type: 'string', description: "The user's request in one sentence." },
          summary: { type: 'string', description: 'The shape of the solution in 2-4 sentences: the main pieces and how data/control flows between them.' },
          architecture: {
            type: 'object',
            properties: {
              style: { type: 'string', description: 'e.g. "layered: routes → services → repositories → db", "ports & adapters", "pipeline of stages".' },
              modules: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['name', 'responsibility'],
                  properties: {
                    name: { type: 'string' },
                    responsibility: { type: 'string', description: 'One sentence. If it needs "and", it may be two modules.' },
                    depends_on: { type: 'array', items: { type: 'string' }, description: 'Module names this one uses.' },
                  },
                },
              },
              decisions: {
                type: 'array',
                description: 'Up-front design decisions worth explaining to a learner.',
                items: {
                  type: 'object',
                  required: ['title', 'choice'],
                  properties: {
                    title: { type: 'string' },
                    choice: { type: 'string' },
                    alternatives: { type: 'array', items: { type: 'string' } },
                    why: { type: 'string' },
                  },
                },
              },
            },
          },
          tickets: { type: 'array', minItems: 1, items: TICKET_SCHEMA },
        },
      },
      handler: async ({ goal, summary, architecture, tickets } = {}) => {
        const s = store.state();
        const errors = [];
        if (!str(goal)) errors.push('goal is required.');
        if (!arr(tickets).length) errors.push('tickets must contain at least one ticket.');
        const norm = normalizeTickets(tickets, s);
        errors.push(...norm.errors);
        const arch = cleanArchitecture(architecture);
        const lint = lintPlan({ state: s, tickets: norm.tickets, modules: arch.modules, isPlan: true });
        errors.push(...lint.errors);
        if (errors.length) return fail(`Plan rejected; nothing was saved. Fix these and call plan again:\n${bullets(errors)}`);

        store.init();
        const planId = `P${s.planSeq + 1}`;
        store.append(
          { type: 'plan.created', plan: { id: planId, goal: str(goal), summary: str(summary), architecture: arch } },
          ...norm.tickets.map((t) => ({ type: 'ticket.created', ticket: { ...t, planId } }))
        );
        const s2 = afterWrite();
        const url = await boardUrl({ open: true });
        const order = buildOrder(s2, s2.plans[planId].ticketIds).map((id) => s2.tickets[id]);
        const next = order.find((t) => isReady(s2, t));
        return ok([
          `Plan ${planId} saved: ${order.length} tickets for “${str(goal)}”.`,
          url
            ? `Live board: ${url}. Tell the user they can watch progress there.`
            : `Board unavailable (${hub.lastError || 'hub disabled'}). Tickets are still tracked in .devstory/events.jsonl.`,
          `Build order:\n${order.map((t, i) => `  ${String(i + 1).padStart(2)}. ${line(t)}${t.dependsOn.length ? `  ← ${t.dependsOn.join(', ')}` : ''}`).join('\n')}`,
          lintBlock(lint),
          next ? `Next: start_ticket ${next.id} (${next.title}).` : '',
        ]);
      },
    },

    {
      name: 'add_tickets',
      description:
        'Add work discovered mid-flight (a missing piece, a bug, a needed refactor, a follow-up). Always give the reason; it becomes part of the story. ' +
        'Same ticket fields as plan; depends_on may reference existing ticket ids.',
      inputSchema: {
        type: 'object',
        required: ['tickets', 'reason'],
        properties: {
          reason: { type: 'string', description: 'Why this work appeared, e.g. "API returns paginated results; the client must follow cursors".' },
          plan_id: { type: 'string', description: 'Plan to add to (default: the plan of the active ticket, else the latest plan).' },
          tickets: { type: 'array', minItems: 1, items: TICKET_SCHEMA },
        },
      },
      handler: async ({ tickets, reason, plan_id } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        const s = store.state();
        if (!s.planOrder.length) return fail('No plan yet. Call plan first.');
        const planId = (plan_id && s.plans[str(plan_id).toUpperCase()]?.id) || activeTicket(s)?.planId || s.planOrder[s.planOrder.length - 1];
        const norm = normalizeTickets(tickets, s);
        const lint = lintPlan({ state: s, tickets: norm.tickets, isPlan: false });
        const errors = [...norm.errors, ...lint.errors];
        if (!str(reason)) errors.push('reason is required.');
        if (errors.length) return fail(`Nothing added. Fix these:\n${bullets(errors)}`);
        store.append(...norm.tickets.map((t) => ({ type: 'ticket.created', ticket: { ...t, planId, reason: str(reason) } })));
        const s2 = afterWrite();
        const next = nextUp(s2);
        return ok([
          `Added to ${planId}:\n${bullets(norm.tickets.map((t) => `${line(s2.tickets[t.id])}${t.dependsOn.length ? `  ← ${t.dependsOn.join(', ')}` : ''}`))}`,
          lintBlock(lint),
          next ? `Next: ${next.status === 'in_progress' ? `continue ${next.id}` : `start_ticket ${next.id}`} (${next.title}).` : '',
        ]);
      },
    },

    {
      name: 'start_ticket',
      description:
        'Mark a ticket in progress right before working on it. Work one ticket at a time, in build order. ' +
        'File edits made while it is active are attributed to it automatically where the client supports hooks.',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Ticket id (e.g. "VB-3") or key.' },
          approach: { type: 'string', description: '1-2 sentences on how you will build it.' },
        },
      },
      handler: async ({ id, approach } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        const s = store.state();
        const t = findTicket(s, id);
        if (!t) return fail(notFound(s, id));
        if (t.status === 'done') return fail(`${t.id} is already done. To rework it, call update_ticket with status "todo" and a reason (it is marked reopened), or add a new ticket.`);
        if (t.status === 'cancelled') return fail(`${t.id} was cancelled. Reopen it with update_ticket status "todo" first.`);
        const warn = [];
        const unmet = t.dependsOn.map((d) => s.tickets[d]).filter((d) => d && !CLOSED.has(d.status));
        if (unmet.length) warn.push(`Its dependencies are not done yet: ${unmet.map((d) => `${d.id} ${d.title}`).join('; ')}. Fine if intentional, but the story reads best when foundations come first.`);
        const others = s.inProgress.filter((x) => x !== t.id);
        if (others.length) warn.push(`Also in progress: ${others.join(', ')}. Edits are now attributed to ${t.id}. Prefer finishing one ticket before starting the next.`);
        store.append({ type: 'ticket.started', ticketId: t.id, approach: str(approach) });
        return ok([
          `▶ ${line(t)} is in progress.`,
          t.description ? `Why: ${t.description}` : '',
          t.acceptance.length ? `Done when:\n${bullets(t.acceptance)}` : '',
          warn.length ? bullets(warn, '! ') : '',
          'Use log for decisions and problems worth teaching, then complete_ticket.',
        ]);
      },
    },

    {
      name: 'log',
      description:
        'Record something a learner should know, while you work: a design decision and what you rejected, a problem you hit and how you solved it, or an insight. ' +
        '1-3 sentences. These become the behind-the-scenes parts of the build story.',
      inputSchema: {
        type: 'object',
        required: ['kind', 'text'],
        properties: {
          kind: { type: 'string', enum: ['decision', 'problem', 'learning', 'note'] },
          text: { type: 'string' },
          alternatives: { type: 'array', items: { type: 'string' }, description: 'For decisions: options you considered and rejected.' },
          ticket_id: { type: 'string', description: 'Defaults to the ticket in progress.' },
        },
      },
      handler: async ({ kind, text, alternatives, ticket_id } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        if (!str(text)) return fail('text is required.');
        const s = store.state();
        const t = ticket_id ? findTicket(s, ticket_id) : activeTicket(s);
        if (ticket_id && !t) return fail(notFound(s, ticket_id));
        const k = ['decision', 'problem', 'learning', 'note'].includes(kind) ? kind : 'note';
        store.append({
          type: 'ticket.note',
          ticketId: t?.id,
          planId: t ? undefined : s.planOrder[s.planOrder.length - 1],
          kind: k,
          text: str(text),
          alternatives: strs(alternatives),
        });
        return ok(`Logged ${k} on ${t ? t.id : 'the plan'}.`);
      },
    },

    {
      name: 'complete_ticket',
      description:
        "Close a ticket once its acceptance criteria are met. This is the chapter of the build story for this step, so write for a learner: " +
        'explain, like a senior developer pairing with a junior, what you built, why it comes at this point, and how it connects to the previous steps. ' +
        'Teach each key term from first principles: define it in everyday words, explain what makes it work and when it helps, then work through a tiny example. ' +
        'Trace a concrete input through the real code, describe the expected verification result, and give a small exercise with a success condition. ' +
        'Calling it again on a done ticket amends the record.',
      inputSchema: {
        type: 'object',
        required: ['id', 'summary', 'narrative'],
        properties: {
          id: { type: 'string' },
          summary: { type: 'string', description: 'One sentence: what now exists that did not before.' },
          narrative: { type: 'string', description: 'Start with the problem in everyday words and why it matters now. Introduce prerequisites and define unfamiliar terms or expand acronyms at first use. Explain the choice and its main trade-off. Use blank lines between paragraphs.' },
          concepts: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'explanation'],
              properties: {
                name: { type: 'string' },
                explanation: { type: 'string', description: 'Plain-language definition that assumes no prior knowledge of the term.' },
                theory: { type: 'string', description: 'Explain how the idea works and why it helps from first principles. Include when it applies or a meaningful limitation.' },
                example: { type: 'string', description: 'Walk through a small example with concrete inputs, what happens, and the result. Define any new terms.' },
              },
            },
          },
          walkthrough: { type: 'array', description: 'An ordered trace of one real input through this step’s code. Name the actual symbols, show intermediate values and the final output, and explain a meaningful failure or edge case.', items: { type: 'string' } },
          highlights: {
            type: 'array',
            description: 'The 1-3 most instructive places in the code.',
            items: {
              type: 'object',
              required: ['file', 'explanation'],
              properties: { file: { type: 'string' }, symbol: { type: 'string' }, explanation: { type: 'string' } },
            },
          },
          verify: { type: 'string', description: 'Exact command or manual steps, with the result the learner should see and what it proves.' },
          exercise: {
            type: 'object',
            description: 'A practice task so the reader can rebuild this step themselves.',
            properties: {
              task: { type: 'string' },
              success: { type: 'string', description: 'Observable result or check that tells the learner their solution works.' },
              hints: { type: 'array', items: { type: 'string' } },
            },
          },
          files: { type: 'array', items: { type: 'string' }, description: 'Files created/changed (only needed when the client has no edit hooks).' },
          followups: { type: 'array', items: { type: 'string' }, description: 'Ideas for later. Use add_tickets for anything that must happen now.' },
        },
      },
      handler: async (args = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        const s = store.state();
        const t = findTicket(s, args.id) || (!args.id ? activeTicket(s) : null);
        if (!t) return fail(notFound(s, args.id));
        if (t.status === 'cancelled') return fail(`${t.id} is cancelled. Reopen it with update_ticket status "todo" first.`);
        const amending = t.status === 'done';
        const exercise = args.exercise && str(args.exercise.task)
          ? { task: str(args.exercise.task), success: str(args.exercise.success), hints: strs(args.exercise.hints) }
          : undefined;
        const completion = {
          summary: str(args.summary),
          narrative: str(args.narrative),
          concepts: arr(args.concepts)
            .map((c) => ({
              name: str(typeof c === 'string' ? c : c?.name),
              explanation: str(c?.explanation),
              theory: str(c?.theory),
              example: str(c?.example),
            }))
            .filter((c) => c.name),
          walkthrough: args.walkthrough == null ? undefined : strs(args.walkthrough),
          highlights: arr(args.highlights)
            .map((h) => (typeof h === 'string' ? { file: relPath(store.root, h), explanation: '' } : { file: relPath(store.root, h?.file), symbol: str(h?.symbol), explanation: str(h?.explanation) }))
            .filter((h) => h.file),
          verify: str(args.verify),
          exercise,
          files: strs(args.files).map((f) => relPath(store.root, f)),
          followups: strs(args.followups),
        };
        const events = [];
        if (t.status !== 'in_progress' && !amending) events.push({ type: 'ticket.started', ticketId: t.id, implicit: true });
        events.push({ type: 'ticket.completed', ticketId: t.id, completion });
        store.append(...events);
        const s2 = afterWrite();
        const t2 = s2.tickets[t.id];
        const tips = [];
        const lesson = t2.completion;
        if ((lesson.narrative || '').length < 160) tips.push('The narrative is thin. Learners get the most from why this piece exists, why it comes now, and how it connects to earlier steps. Call complete_ticket again to amend.');
        if (!lesson.concepts.some((c) => c.explanation && c.theory && c.example)) tips.push('Teach a key concept with a plain-language definition, the theory behind it, and a worked example. Amend with complete_ticket if needed.');
        if (!lesson.walkthrough?.length) tips.push('Add a walkthrough that traces a concrete input through the actual code to an observable result.');
        if (!lesson.highlights.length) tips.push('No highlights. Point at the 1-3 most instructive files or symbols.');
        if (!lesson.exercise?.success) tips.push('Give the learner a practice task and a way to tell when their solution works.');
        if (amending) return ok([`Amended the record for ${t.id}.`, tips.length ? `Story tips:\n${bullets(tips)}` : '']);
        const fst = fileStats(t2.files);
        const unlocked = (dependentsMap(s2).get(t.id) || []).map((i) => s2.tickets[i]).filter((x) => isReady(s2, x));
        const planIds = s2.plans[t2.planId]?.ticketIds || s2.ticketOrder;
        const prog = progress(s2, planIds);
        const next = nextUp(s2);
        const planDone = prog.done + prog.cancelled === prog.total;
        const url = planDone ? await hub.url('story') : null;
        return ok([
          `✓ ${t.id} done: ${t.title}${fst.count ? ` (${fst.count} file${fst.count === 1 ? '' : 's'}, +${fst.added}/−${fst.removed})` : ''}.`,
          unlocked.length ? `Unlocked:\n${bullets(unlocked.map(line))}` : '',
          `Progress on ${t2.planId}: ${prog.done}/${prog.total - prog.cancelled} (${prog.pct}%).`,
          planDone
            ? `All tickets in ${t2.planId} are done. The build story is in .devstory/STORY.md${url ? ` and at ${url}` : ''}. Point the user to it.`
            : next
              ? `Next: ${next.status === 'in_progress' ? `continue ${next.id}` : `start_ticket ${next.id}`} (${next.title}).`
              : 'Nothing is ready. Check blocked tickets with status.',
          completion.followups.length ? `Follow-ups recorded: ${completion.followups.join('; ')}. Use add_tickets for any that belong in this task.` : '',
          tips.length ? `Story tips:\n${bullets(tips)}` : '',
        ]);
      },
    },

    {
      name: 'update_ticket',
      description:
        'Edit a ticket (re-scope, change dependencies), block it, cancel it, or reopen it with status "todo". Status changes need a reason, which appears in the story.',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string' },
          status: { type: 'string', enum: ['todo', 'blocked', 'cancelled'] },
          reason: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          acceptance: { type: 'array', items: { type: 'string' } },
          module: { type: 'string' },
          type: { type: 'string', enum: TICKET_TYPES },
          estimate: { type: 'string', enum: ['S', 'M', 'L'] },
          concepts: { type: 'array', items: { type: 'string' } },
          depends_on: { type: 'array', items: { type: 'string' } },
        },
      },
      handler: async (args = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        const s = store.state();
        const t = findTicket(s, args.id);
        if (!t) return fail(notFound(s, args.id));
        const changes = {};
        for (const k of ['title', 'description', 'module']) if (args[k] !== undefined) changes[k] = str(args[k]);
        for (const k of ['acceptance', 'concepts']) if (args[k] !== undefined) changes[k] = strs(args[k]);
        if (args.type !== undefined) changes.type = normType(args.type);
        if (args.estimate !== undefined) changes.estimate = normEstimate(args.estimate);
        if (args.depends_on !== undefined) {
          const deps = [];
          for (const ref of strs(args.depends_on)) {
            const d = findTicket(s, ref);
            if (!d) return fail(`Unknown dependency "${ref}".`);
            if (d.id === t.id) return fail(`${t.id} cannot depend on itself.`);
            if (!deps.includes(d.id)) deps.push(d.id);
          }
          const cycle = findCycle(s.ticketOrder, (id) => (id === t.id ? deps : s.tickets[id].dependsOn));
          if (cycle) return fail(`That would create a dependency cycle: ${cycle.join(' → ')}.`);
          changes.dependsOn = deps;
        }
        const events = [];
        if (Object.keys(changes).length) events.push({ type: 'ticket.updated', ticketId: t.id, changes });
        if (args.status !== undefined) {
          const st = str(args.status);
          if (!['todo', 'blocked', 'cancelled'].includes(st)) return fail('status must be todo, blocked or cancelled. Use start_ticket / complete_ticket for the others.');
          if (!str(args.reason)) return fail('A reason is required when changing status; it becomes part of the story.');
          events.push({ type: 'ticket.status', ticketId: t.id, status: st, reason: str(args.reason) });
        }
        if (!events.length) return fail('Nothing to update.');
        store.append(...events);
        const s2 = afterWrite();
        const t2 = s2.tickets[t.id];
        return ok(`Updated ${line(t2)} (status: ${t2.status}${Object.keys(changes).length ? `; changed ${Object.keys(changes).join(', ')}` : ''}).`);
      },
    },

    {
      name: 'status',
      description:
        "Show the board: what's in progress, ready (in build order), blocked, and done, plus the board URL. " +
        'Call it when resuming work, after context compaction, or when unsure what to do next. Pass ticket_id for one ticket in full.',
      inputSchema: {
        type: 'object',
        properties: { ticket_id: { type: 'string', description: 'Show this ticket in full (description, acceptance, notes, files).' } },
      },
      handler: async ({ ticket_id } = {}) => {
        if (!store.exists()) {
          return ok(`No devstory plan for ${store.root} yet. For multi-step work: get_playbook (optional), then plan, then start_ticket.`);
        }
        const s = store.state();
        if (ticket_id) {
          const t = findTicket(s, ticket_id);
          if (!t) return fail(notFound(s, ticket_id));
          return ok(ticketDetail(s, t));
        }
        return ok(overview(s, await hub.url()));
      },
    },

    {
      name: 'open_board',
      description: "Open the live devstory board (tickets, build story, dependency map, activity) in the user's browser and return its URL.",
      inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['board', 'story', 'map', 'activity'] } } },
      handler: async ({ view } = {}) => {
        if (view === 'timeline') view = 'activity';
        const url = store.exists() ? await hub.url(view === 'board' ? '' : view || '') : null;
        const port = hub.port || (await hub.ensure());
        if (!port) return fail(`Board unavailable: ${hub.lastError || 'hub disabled'}.`);
        const target = url || `http://127.0.0.1:${port}/`;
        openBrowser(target);
        return ok(`Opened ${target}${store.exists() ? '' : ' (no plan for this project yet; it will appear once you call plan)'}.`);
      },
    },
  ];
}

// ---------- text views ----------

function relPath(root, p) {
  let f = str(p);
  if (!f) return '';
  if (path.isAbsolute(f)) {
    const rel = path.relative(root, f);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) f = rel;
  }
  return f.replace(/\\/g, '/');
}

function overview(s, url) {
  const out = [];
  out.push(`${s.project?.name || 'Project'}${url ? `, board: ${url}` : ''}`);
  const openPlans = s.planOrder.filter((pid) => s.plans[pid].ticketIds.some((id) => !CLOSED.has(s.tickets[id].status)));
  const plans = openPlans.length ? openPlans : s.planOrder.slice(-1);
  for (const pid of plans) {
    const p = progress(s, s.plans[pid].ticketIds);
    out.push(`${pid} “${s.plans[pid].goal}”: ${p.done}/${p.total - p.cancelled} done, ${p.inProgress} in progress, ${p.ready} ready, ${p.blocked} blocked, ${p.backlog} waiting on dependencies.`);
  }
  const order = buildOrder(s).map((id) => s.tickets[id]);
  const inProg = s.inProgress.map((id) => s.tickets[id]);
  if (inProg.length) out.push(`In progress:\n${bullets(inProg.map((t) => `${line(t)}${t.approach ? ` (approach: ${t.approach})` : ''}`))}`);
  const ready = order.filter((t) => isReady(s, t));
  if (ready.length) out.push(`Ready, in build order:\n${bullets(ready.slice(0, 6).map(line))}${ready.length > 6 ? `\n  … and ${ready.length - 6} more` : ''}`);
  const blocked = order.filter((t) => t.status === 'blocked');
  if (blocked.length) out.push(`Blocked:\n${bullets(blocked.map((t) => `${line(t)}: ${t.statusReason || 'no reason given'}`))}`);
  const done = Object.values(s.tickets).filter((t) => t.status === 'done').sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
  if (done.length) out.push(`Recently done:\n${bullets(done.slice(0, 3).map(line))}`);
  const untracked = Object.keys(s.untracked.files);
  if (untracked.length) {
    out.push(`! ${s.untracked.edits} edit(s) happened with no ticket in progress (${untracked.slice(0, 5).join(', ')}${untracked.length > 5 ? ', …' : ''}). Start a ticket before editing so the story stays complete.`);
  }
  const next = nextUp(s);
  if (next) out.push(`Next: ${next.status === 'in_progress' ? `continue ${next.id}` : `start_ticket ${next.id}`} (${next.title}).`);
  else if (!order.some((t) => !CLOSED.has(t.status))) out.push('All tickets are closed. For new work, call plan again; it becomes the next chapter.');
  return out.join('\n\n');
}

function ticketDetail(s, t) {
  const out = [`${line(t)} (status: ${t.status}${t.statusReason ? `: ${t.statusReason}` : ''}, estimate ${t.estimate}, plan ${t.planId})`];
  if (t.description) out.push(`Why: ${t.description}`);
  if (t.acceptance.length) out.push(`Done when:\n${bullets(t.acceptance)}`);
  if (t.dependsOn.length) out.push(`Depends on:\n${bullets(t.dependsOn.map((d) => `${line(s.tickets[d])} (${s.tickets[d].status})`))}`);
  const dependents = (dependentsMap(s).get(t.id) || []).map((d) => s.tickets[d]);
  if (dependents.length) out.push(`Unlocks:\n${bullets(dependents.map(line))}`);
  if (t.approach) out.push(`Approach: ${t.approach}`);
  if (t.notes.length) out.push(`Notes:\n${bullets(t.notes.map((n) => `[${n.kind}] ${n.text}`))}`);
  const files = Object.values(t.files);
  if (files.length) out.push(`Files:\n${bullets(files.map((f) => `${f.path} (+${f.added}/−${f.removed})`))}`);
  if (t.completion?.summary) out.push(`Completed: ${t.completion.summary}`);
  return out.join('\n\n');
}

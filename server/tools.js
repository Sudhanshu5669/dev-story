// The MCP tools the agent uses to plan, track and narrate its work.

import path from 'node:path';
import { TICKET_TYPES, findCycle } from '../shared/graph.js';
import {
  CLOSED, activeTicket, activeTicketFor, buildOrder, isClaimable, dependentsMap, fileStats, isReady, nextUp, progress,
} from '../shared/reducer.js';
import {
  DEPTH, LEVELS, LEVEL_LABEL, PRIMER_BRIEF, levelOf, normLevel, profileList, skillKey, ticketLevel, unrated,
} from '../shared/pacing.js';
import { lintPlan } from './lint.js';
import { TIERS, TIER_LABEL, normTier, ticketTier, profileFor } from '../shared/agents.js';
import { canTake, effectiveTier, pickTicket } from '../shared/routing.js';
import { loadProfiles } from './agent-profiles.js';
import { agentFromEnv } from './identity.js';

// True when `devstory run` launched this session for this ticket. The runner records that attempt
// itself (with tokens, cost and time), so the agent's own tools must not record a second one.
const launchedFor = (t) => Boolean(t) && agentFromEnv().ticketId === t.id;
import { openBrowser } from './hub-client.js';
import { readRemembered, remember } from './learner.js';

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
  lesson: 'primer', tutorial: 'primer', intro: 'primer', learn: 'primer', learning: 'primer', basics: 'primer',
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
      skills: uniqSkills(strs(raw.skills)),
      estimate: normEstimate(raw.estimate),
      tier: normTier(raw.tier), // null: use the default for the ticket's type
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

/** Drop repeated skill names (case-insensitive), keeping the first spelling. */
function uniqSkills(names) {
  const seen = new Set();
  return names.filter((n) => {
    const k = skillKey(n);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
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

// ---------- tool definitions ----------

const TIER_DESCRIPTION =
  'How hard and risky the ticket is, which decides how strong an agent it goes to: 1 light (tests, docs, chores), 2 standard (implementations, fixes), ' +
  '3 strong (contracts, foundations, integration, debugging: mistakes there spread). Omit to use the default for the ticket type.';

const TICKET_SCHEMA = {
  type: 'object',
  required: ['title'],
  properties: {
    key: { type: 'string', description: 'Short unique slug that depends_on can reference within this call, e.g. "tts-base".' },
    title: { type: 'string', description: 'Imperative and specific, e.g. "Define abstract TTSProvider interface".' },
    type: { type: 'string', enum: TICKET_TYPES, description: 'primer: a lesson on a skill the learner is new to, before the project first uses it. foundation/infra: config, scaffolding, schema. interface: contracts, base classes, types. implementation/feature: concrete behaviour. integration: wiring pieces together. test, docs, refactor, fix, spike, chore.' },
    module: { type: 'string', description: 'Module this ticket belongs to (one of architecture.modules).' },
    description: { type: 'string', description: 'What this piece is for and why it comes at this point in the build.' },
    acceptance: { type: 'array', items: { type: 'string' }, description: '1-4 checkable outcomes that define done.' },
    depends_on: { type: 'array', items: { type: 'string' }, description: 'Keys from this call, or existing ticket ids, that must be finished first.' },
    concepts: { type: 'array', items: { type: 'string' }, description: 'Engineering concepts a learner meets here, e.g. "abstract base class", "repository pattern", "migrations".' },
    skills: { type: 'array', items: { type: 'string' }, description: 'Technologies and skills from the stack this ticket exercises, e.g. ["PostgreSQL", "SQL"]. The lesson is paced by the learner\'s level in them.' },
    estimate: { type: 'string', enum: ['S', 'M', 'L'], description: 'S ≈ <50 changed lines, M ≈ <200. L means: split it.' },
    tier: { type: 'integer', enum: TIERS, description: TIER_DESCRIPTION },
  },
};

const RESEARCH_DESCRIPTION =
  'Research how this specific kind of system is built well, BEFORE planning. Don\'t plan from generic patterns you remember: look it up for this exact use case, ' +
  'with whatever research tools you have (web search, documentation fetchers, the existing codebase). Find out: the core entities and flows; ' +
  "the load, latency, consistency and cost constraints that matter at THIS project's scale; how mature systems of the same kind are architected and why; " +
  'the failure modes they guard against; security and privacy concerns; and which libraries or services are the current, maintained choices. ' +
  'Prefer primary sources: official docs, engineering write-ups from teams running similar systems, well-known open-source projects of the same shape, standards. ' +
  'Choose the simplest design that meets the real requirements and say what would change at a larger scale. ' +
  'Record what you learned here; it opens the build story. Call it again with plan_id to add findings during the build.';

const LEARNER_DESCRIPTION =
  'Record how comfortable the user is with each technology or skill the project will use: beginner, intermediate or advanced. ' +
  'Ask the user BEFORE planning, in one short message that lists the stack; never guess their level. ' +
  'Lessons are paced by these answers: beginners get primer lessons and first-principles explanations, intermediates get the why and the idioms, ' +
  'advanced learners get trade-offs and edge cases. Call with no arguments to see current levels and levels remembered from earlier projects (confirm those with the user).';

const rateList = (names, remembered) =>
  bullets(names.map((n) => {
    const r = remembered[skillKey(n)];
    return r ? `${n} (last time: ${r.level}; confirm)` : n;
  }));

export function createTools(ctx) {
  const { store, hub } = ctx;

  async function boardUrl({ open = false } = {}) {
    const url = await hub.url();
    if (url && open && ctx.autoOpen && !ctx.opened.has(store.id)) {
      ctx.opened.add(store.id);
      openBrowser(url);
    }
    return url;
  }

  const me = () => ({ agent: ctx.agent?.id, instance: ctx.agent?.instance });

  /** The caller's agent profile from ~/.devstory/agents.json, read fresh so edits apply without a restart. Null: no gating. */
  function myProfile() {
    return profileFor(loadProfiles().profiles, ctx.agent?.id);
  }

  function startWarnings(s, t) {
    const warn = [];
    const unmet = t.dependsOn.map((d) => s.tickets[d]).filter((d) => d && !CLOSED.has(d.status));
    if (unmet.length) warn.push(`Its dependencies are not done yet: ${unmet.map((d) => `${d.id} ${d.title}`).join('; ')}. Fine if intentional, but the story reads best when foundations come first.`);
    // Only your own other tickets matter here; another agent's work is theirs.
    const others = s.inProgress.filter((x) => x !== t.id && (!s.tickets[x].claimedBy || s.tickets[x].claimedBy.agent === me().agent));
    if (others.length) warn.push(`You also have in progress: ${others.join(', ')}. Edits are now attributed to ${t.id}. Prefer finishing one ticket before starting the next.`);
    const profile = myProfile();
    if (profile && !canTake(profile, t)) warn.push(`${t.id} needs a tier ${effectiveTier(t)} agent and you are tier ${profile.tier}. If it gets hard, report_attempt so a stronger agent takes over.`);
    return warn;
  }

  function startBrief(s, t, warn, header = '') {
    return ok([
      header,
      `▶ ${line(t)} is in progress.`,
      t.description ? `Why: ${t.description}` : '',
      t.acceptance.length ? `Done when:\n${bullets(t.acceptance)}` : '',
      warn.length ? bullets(warn, '! ') : '',
      t.type === 'primer' ? PRIMER_BRIEF : '',
      paceBrief(s, t),
      'Use log for decisions and problems worth teaching, then complete_ticket (or report_attempt if you cannot finish it).',
    ]);
  }

  function pickTicketExcept(s, profile, tried) {
    const t = pickTicket(s, profile);
    return t && !tried.has(t.id) ? t : null;
  }

  /** The caller's own in-progress ticket; on a board nobody has claimed, the last one started. */
  function myTicket(s) {
    return activeTicketFor(s, { agent: ctx.agent?.id, instance: ctx.agent?.instance }) || activeTicket(s);
  }

  function afterWrite() {
    const s = store.state();
    store.writeStory(s);
    return s;
  }

  return [
    {
      name: 'research',
      description: RESEARCH_DESCRIPTION,
      inputSchema: {
        type: 'object',
        required: ['use_case', 'findings', 'recommendation'],
        properties: {
          use_case: { type: 'string', description: 'What is being built, for whom, and the constraints that shape the design: expected scale, latency, budget, deployment, team.' },
          questions: { type: 'array', items: { type: 'string' }, description: 'The design questions you set out to answer.' },
          findings: {
            type: 'array',
            minItems: 1,
            items: {
              type: 'object',
              required: ['topic', 'insight'],
              properties: {
                topic: { type: 'string' },
                insight: { type: 'string', description: 'What you learned and what it means for this project.' },
                source: { type: 'string', description: 'URL, document or repository it came from; "codebase: <path>" for existing code; "first principles" when you could not look it up.' },
              },
            },
          },
          options: {
            type: 'array',
            description: 'Architectures, patterns or technologies you weighed for this use case.',
            items: {
              type: 'object',
              required: ['name', 'verdict'],
              properties: {
                name: { type: 'string' },
                verdict: { type: 'string', enum: ['chosen', 'rejected', 'later'] },
                why: { type: 'string' },
              },
            },
          },
          recommendation: { type: 'string', description: 'The design you will build and why it fits this use case better than the alternatives.' },
          stack: { type: 'array', items: { type: 'string' }, description: 'Languages, frameworks, services and core skills the build will use, e.g. "TypeScript", "PostgreSQL", "WebSockets". You ask the learner their level in each.' },
          plan_id: { type: 'string', description: 'Attach to an existing plan (research done mid-build). Omit before planning: it attaches to the next plan.' },
        },
      },
      handler: async (args = {}) => {
        const s = store.state();
        const findings = arr(args.findings)
          .map((f) => (typeof f === 'string' ? { topic: '', insight: str(f), source: '' } : { topic: str(f?.topic), insight: str(f?.insight), source: str(f?.source) }))
          .filter((f) => f.insight);
        const errors = [];
        if (!str(args.use_case)) errors.push('use_case is required: what is being built, for whom, and its constraints.');
        if (!findings.length) errors.push('findings needs at least one entry with an insight.');
        if (!str(args.recommendation)) errors.push('recommendation is required: the design you will build and why.');
        let planId;
        if (args.plan_id) {
          planId = s.plans[str(args.plan_id).toUpperCase()]?.id;
          if (!planId) errors.push(`No plan "${args.plan_id}". Omit plan_id to attach this research to the next plan.`);
        }
        if (errors.length) return fail(`Research not recorded. Fix these:\n${bullets(errors)}`);
        const stack = uniqSkills(strs(args.stack));
        const id = `R${s.researchOrder.length + 1}`;
        store.init();
        store.append({
          type: 'research.recorded',
          planId,
          research: {
            id,
            useCase: str(args.use_case),
            questions: strs(args.questions),
            findings,
            options: arr(args.options)
              .filter((o) => o && str(o.name))
              .map((o) => ({ name: str(o.name), verdict: ['chosen', 'rejected', 'later'].includes(str(o.verdict)) ? str(o.verdict) : 'rejected', why: str(o.why) })),
            recommendation: str(args.recommendation),
            stack,
          },
        });
        const s2 = afterWrite();
        const unsourced = findings.filter((f) => !f.source).length;
        const missing = unrated(s2, stack);
        const remembered = readRemembered();
        return ok([
          `Recorded research ${id}: ${findings.length} finding${findings.length === 1 ? '' : 's'}${planId ? ` on ${planId}` : ', attached to the next plan'}.`,
          unsourced ? `${unsourced} finding${unsourced === 1 ? ' has' : 's have'} no source. Cite where each idea came from so the learner can read further (call research again to add them).` : '',
          !stack.length ? 'No stack listed. Name the technologies and skills the build will use so lessons can be paced to the learner.' : '',
          missing.length
            ? `Next: ask the user, in one short message, whether they are a beginner, intermediate or advanced in each of these, then call learner_profile with the answers:\n${rateList(missing, remembered)}\nDon't start planning until they answer; the plan and every lesson are paced by it.`
            : planId ? '' : 'The learner has rated this whole stack. Next: plan.',
        ]);
      },
    },

    {
      name: 'learner_profile',
      description: LEARNER_DESCRIPTION,
      inputSchema: {
        type: 'object',
        properties: {
          skills: {
            type: 'array',
            items: {
              type: 'object',
              required: ['name', 'level'],
              properties: {
                name: { type: 'string', description: 'A technology or skill, e.g. "React", "SQL", "Docker", "async Python".' },
                level: { type: 'string', enum: LEVELS },
                note: { type: 'string', description: 'Anything the user added, e.g. "used it at work, never set it up myself".' },
              },
            },
          },
        },
      },
      handler: async ({ skills } = {}) => {
        const s = store.exists() ? store.state() : null;
        const current = s ? profileList(s) : [];
        const remembered = readRemembered();
        const stackSeen = s ? uniqSkills([...s.pendingResearch, ...s.researchOrder.slice(-1)].flatMap((rid) => s.research[rid]?.stack || [])) : [];
        if (!arr(skills).length) {
          const known = new Set(current.map((x) => skillKey(x.name)));
          const fromBefore = Object.values(remembered).filter((x) => !known.has(skillKey(x.name)));
          const todo = s ? unrated(s, stackSeen) : [];
          return ok([
            current.length ? `Levels for this project:\n${bullets(current.map((x) => `${x.name}: ${x.level}${x.note ? ` (${x.note})` : ''}`))}` : 'No levels recorded for this project yet.',
            fromBefore.length ? `Remembered from earlier projects (confirm with the user before relying on them):\n${bullets(fromBefore.map((x) => `${x.name}: ${x.level}`))}` : '',
            todo.length ? `Still to ask about (from the research stack):\n${rateList(todo, remembered)}` : '',
          ]);
        }
        const rows = [];
        const errors = [];
        arr(skills).forEach((x, i) => {
          const name = str(x?.name);
          const level = normLevel(x?.level);
          if (!name) return errors.push(`skills[${i}] needs a name.`);
          if (!level) return errors.push(`${name}: level must be beginner, intermediate or advanced (got "${str(x?.level)}").`);
          rows.push({ name, level, note: str(x?.note) });
        });
        if (errors.length) return fail(`Nothing recorded. Fix these:\n${bullets(errors)}`);
        store.init();
        store.append({ type: 'learner.profile', skills: rows });
        remember(rows);
        const s2 = afterWrite();
        const still = unrated(s2, stackSeen);
        const byLevel = LEVELS.map((lv) => [lv, rows.filter((r) => r.level === lv).map((r) => r.name)]).filter(([, n]) => n.length);
        return ok([
          `Recorded: ${rows.map((r) => `${r.name} (${r.level})`).join(', ')}.`,
          `How lessons will be paced:\n${bullets(byLevel.map(([lv, names]) => `${names.join(', ')}: ${DEPTH[lv].pace.toLowerCase()}`))}`,
          byLevel.some(([lv]) => lv === 'beginner')
            ? 'Plan a primer ticket (type "primer") for each beginner skill, before the first ticket that uses it, and keep the tickets that use it small.'
            : '',
          still.length ? `Still unrated from the research stack: ${still.join(', ')}. Ask about those too.` : 'Next: plan. Tag each ticket with the skills it exercises.',
        ]);
      },
    },

    {
      name: 'plan',
      description:
        'Break the current request into tickets BEFORE writing code. Use it for any task needing more than ~2 steps; skip it for questions and one-line fixes. ' +
        'Call research first (how this kind of system is built well) and learner_profile (the user\'s level in each technology) first; the plan is rejected until every skill in the stack has a level. ' +
        'Add a primer ticket for each skill the learner is a beginner in, before the tickets that use it. ' +
        'Design first: name modules with one responsibility each, define contracts (interfaces, base classes, schemas) before implementations, ' +
        'and order work so each ticket builds on finished ones (foundation → interface → implementation → integration → test). ' +
        'Keep tickets small (S/M) and independently verifiable. The server reviews the design (dependency cycles, oversized tickets, module coupling, missing tests) ' +
        'and returns ticket ids, the build order, warnings to address, and the live board URL to share with the user.',
      inputSchema: {
        type: 'object',
        required: ['goal', 'tickets'],
        properties: {
          goal: { type: 'string', description: "The user's request in one sentence." },
          stack: { type: 'array', items: { type: 'string' }, description: 'Technologies and skills the build uses. Each needs a learner level (learner_profile).' },
          research_skipped: { type: 'string', description: 'Only for a small change inside an existing, already-researched design: why no new research was needed.' },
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
      handler: async ({ goal, summary, architecture, tickets, stack, research_skipped } = {}) => {
        const s = store.state();
        const errors = [];
        if (!str(goal)) errors.push('goal is required.');
        if (!arr(tickets).length) errors.push('tickets must contain at least one ticket.');
        const norm = normalizeTickets(tickets, s);
        errors.push(...norm.errors);
        const arch = cleanArchitecture(architecture);
        const skills = uniqSkills([...strs(stack), ...norm.tickets.flatMap((t) => t.skills)]);
        if (!s.pendingResearch.length && !str(research_skipped)) {
          errors.push(
            'No research recorded for this plan. Research how this kind of system is built well for this specific use case and record it with research. ' +
              'Only for a small change inside an already-researched design, pass research_skipped with the reason instead.'
          );
        }
        const missing = unrated(s, skills);
        if (missing.length) {
          errors.push(`The learner hasn't rated ${missing.join(', ')}. Ask the user whether they are a beginner, intermediate or advanced in each, then call learner_profile.`);
        }
        const lint = lintPlan({ state: s, tickets: norm.tickets, modules: arch.modules, isPlan: true });
        errors.push(...lint.errors);
        if (errors.length) return fail(`Plan rejected; nothing was saved. Fix these and call plan again:\n${bullets(errors)}`);
        if (!skills.length) lint.warnings.push('No stack and no ticket skills, so lessons cannot be paced. List the technologies in stack and tag tickets with skills (update_ticket).');

        store.init();
        const planId = `P${s.planSeq + 1}`;
        store.append(
          { type: 'plan.created', plan: { id: planId, goal: str(goal), summary: str(summary), architecture: arch, stack: skills, researchSkipped: str(research_skipped) } },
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
          skills.length ? `Pacing: ${skills.map((n) => `${n} ${levelOf(s2, n) || '?'}`).join(', ')}.` : '',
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
        'File edits made while it is active are attributed to it automatically where the client supports hooks. ' +
        'When several agents share the board, starting a ticket claims it for you; prefer claim_next, which also picks a ticket that fits you.',
      inputSchema: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Ticket id (e.g. "VB-3") or key.' },
          approach: { type: 'string', description: '1-2 sentences on how you will build it.' },
          force: { type: 'boolean', description: 'Take the ticket over even though another agent holds it (e.g. its session crashed). Recorded in the history.' },
        },
      },
      handler: async ({ id, approach, force } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        const s = store.state();
        const t = findTicket(s, id);
        if (!t) return fail(notFound(s, id));
        if (t.status === 'done') return fail(`${t.id} is already done. To rework it, call update_ticket with status "todo" and a reason (it is marked reopened), or add a new ticket.`);
        if (t.status === 'cancelled') return fail(`${t.id} was cancelled. Reopen it with update_ticket status "todo" first.`);
        const events = [];
        const warn = [];
        const c = t.claimedBy;
        if (c && c.instance !== me().instance) {
          if (c.agent === me().agent) {
            events.push({ type: 'ticket.released', ticketId: t.id, reason: `taken over by a new ${c.agent} session` });
            warn.push(`${t.id} was held by an earlier ${c.agent} session (${c.instance}); you have taken it over.`);
          } else if (force) {
            events.push({ type: 'ticket.released', ticketId: t.id, reason: `taken over by ${me().agent}` });
            warn.push(`${t.id} was held by ${c.agent}; you have taken it over. Tell the user, in case that agent is still working on it.`);
          } else {
            return fail(`${t.id} is held by ${c.agent} (session ${c.instance}). Call claim_next for other work, or start_ticket with force: true if that agent has stopped.`);
          }
        }
        warn.push(...startWarnings(s, t));
        events.push({ type: 'ticket.started', ticketId: t.id, approach: str(approach), ...me() });
        store.append(...events);
        return startBrief(s, t, warn);
      },
    },

    {
      name: 'claim_next',
      description:
        'Take your next ticket when several agents share the board. Picks the ready ticket that best fits you (the hardest one within your tier, ' +
        'from ~/.devstory/agents.json; with no profile, simply the next in build order), claims it so no other agent takes it, starts it, ' +
        'and returns what start_ticket returns. Pass id to claim a specific ticket instead.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Claim this ticket instead of letting devstory pick.' },
          approach: { type: 'string', description: '1-2 sentences on how you will build it.' },
        },
      },
      handler: async ({ id, approach } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        const profile = myProfile();
        let s = store.state();
        const mine = activeTicketFor(s, me());
        if (mine && mine.claimedBy?.instance === me().instance) {
          return fail(`You are already working on ${line(mine)}. Finish it with complete_ticket, give up with report_attempt, or hand it back with release_ticket first.`);
        }
        if (id) {
          const t = findTicket(s, id);
          if (!t) return fail(notFound(s, id));
          if (!isClaimable(s, t)) return fail(`${t.id} can't be claimed: ${whyNotClaimable(s, t)}.`);
          if (!canTake(profile, t)) return fail(`${t.id} needs a tier ${effectiveTier(t)} agent and your profile "${profile.id}" is tier ${profile.tier}. Leave it for a stronger agent, or call claim_next without id.`);
        }
        // Optimistic claim: append, then re-read to see whether we won. Another agent may have
        // claimed the same ticket a moment earlier; then try the next one.
        const tried = new Set();
        for (let round = 0; round < 5; round++) {
          const t = id ? findTicket(s, id) : pickTicketExcept(s, profile, tried);
          if (!t) break;
          tried.add(t.id);
          store.append({ type: 'ticket.claimed', ticketId: t.id, ...me() });
          s = store.state();
          const won = s.tickets[t.id].claimedBy?.instance === me().instance;
          if (!won) {
            if (id) return fail(`${t.id} was claimed by ${s.tickets[t.id].claimedBy?.agent} a moment before you. Call claim_next without id for other work.`);
            continue;
          }
          const t2 = s.tickets[t.id];
          const warn = startWarnings(s, t2);
          store.append({ type: 'ticket.started', ticketId: t.id, approach: str(approach), ...me() });
          return startBrief(s, t2, warn, `Claimed for ${me().agent}${profile ? ` (tier ${profile.tier})` : ''}; ticket needs tier ${effectiveTier(t2)}.`);
        }
        return ok(nothingToClaim(s, profile));
      },
    },

    {
      name: 'release_ticket',
      description:
        'Hand a ticket you hold back to the pool without counting it as a failure (e.g. you were interrupted or it belongs to another agent). ' +
        'To give up because it is not working, use report_attempt instead so the ticket can escalate to a stronger agent.',
      inputSchema: {
        type: 'object',
        required: ['reason'],
        properties: {
          id: { type: 'string', description: 'Defaults to the ticket you are working on.' },
          reason: { type: 'string' },
          force: { type: 'boolean', description: 'Release a ticket held by another agent (e.g. its session crashed).' },
        },
      },
      handler: async ({ id, reason, force } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        if (!str(reason)) return fail('reason is required; it goes in the ticket history.');
        const s = store.state();
        const t = id ? findTicket(s, id) : activeTicketFor(s, me());
        if (!t) return fail(id ? notFound(s, id) : 'You hold no ticket. Pass id.');
        const c = t.claimedBy;
        if (!c) return fail(`${t.id} isn't held by anyone.`);
        const mineNow = c.instance === me().instance;
        if (!mineNow && !force) return fail(`${t.id} is held by ${c.agent} (session ${c.instance}). Pass force: true only if that agent has stopped.`);
        const events = [{ type: 'ticket.released', ticketId: t.id, reason: str(reason), ...(mineNow ? { instance: me().instance } : {}) }];
        if (t.status === 'in_progress') events.push({ type: 'ticket.status', ticketId: t.id, status: 'todo', reason: `released: ${str(reason)}` });
        store.append(...events);
        afterWrite();
        return ok(`Released ${t.id}; it is back in the pool.`);
      },
    },

    {
      name: 'report_attempt',
      description:
        "Give up on a ticket you can't finish: tests keep failing, you are stuck, or the task is beyond you. Records a failed attempt and puts the ticket back in the pool. " +
        'After repeated failures the ticket needs a stronger agent, so be honest: a false "done" costs more than a reported failure.',
      inputSchema: {
        type: 'object',
        required: ['reason'],
        properties: {
          id: { type: 'string', description: 'Defaults to the ticket you are working on.' },
          outcome: { type: 'string', enum: ['failed', 'timeout', 'error'], description: 'Default failed.' },
          reason: { type: 'string', description: 'What went wrong, specifically enough that the next agent can avoid it.' },
        },
      },
      handler: async ({ id, outcome, reason } = {}) => {
        if (!store.exists()) return fail('No plan yet. Call plan first.');
        if (!str(reason)) return fail('reason is required: the next agent learns from it.');
        const s = store.state();
        const t = id ? findTicket(s, id) : activeTicketFor(s, me());
        if (!t) return fail(id ? notFound(s, id) : 'You hold no ticket. Pass id.');
        if (CLOSED.has(t.status)) return fail(`${t.id} is ${t.status}.`);
        const oc = ['failed', 'timeout', 'error'].includes(outcome) ? outcome : 'failed';
        if (launchedFor(t)) {
          store.append({ type: 'ticket.note', kind: 'problem', ticketId: t.id, text: `Attempt ${oc}: ${str(reason)}` });
          return ok([
            `Noted. devstory run launched you for ${t.id}, so it records this attempt when you finish.`,
            `End your final message with: DEVSTORY_RESULT: failed ${str(reason)}`,
          ]);
        }
        store.append({ type: 'ticket.attempt', ticketId: t.id, outcome: oc, reason: str(reason), ...me() });
        const s2 = afterWrite();
        const t2 = s2.tickets[t.id];
        const need = effectiveTier(t2);
        return ok([
          `Recorded: ${t.id} ${oc} (${t2.failures} failed attempt${t2.failures === 1 ? '' : 's'} so far). It is back in the pool and now needs a tier ${need} agent.`,
          'Call claim_next for something else.',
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
        const t = ticket_id ? findTicket(s, ticket_id) : myTicket(s);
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
        const t = findTicket(s, args.id) || (!args.id ? myTicket(s) : null);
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
        if (t.status !== 'in_progress' && !amending) events.push({ type: 'ticket.started', ticketId: t.id, implicit: true, ...me() });
        if (!amending && !launchedFor(t)) events.push({ type: 'ticket.attempt', ticketId: t.id, outcome: 'passed', ...me() });
        events.push({ type: 'ticket.completed', ticketId: t.id, completion });
        store.append(...events);
        const s2 = afterWrite();
        const t2 = s2.tickets[t.id];
        const tips = storyTips(t2.completion, ticketLevel(s2, t2));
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
          tier: { type: 'integer', enum: TIERS, description: TIER_DESCRIPTION },
          concepts: { type: 'array', items: { type: 'string' } },
          skills: { type: 'array', items: { type: 'string' } },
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
        if (args.skills !== undefined) changes.skills = uniqSkills(strs(args.skills));
        if (args.type !== undefined) changes.type = normType(args.type);
        if (args.estimate !== undefined) changes.estimate = normEstimate(args.estimate);
        if (args.tier !== undefined) {
          if (!normTier(args.tier)) return fail(`tier must be 1 (light), 2 (standard) or 3 (strong), got ${JSON.stringify(args.tier)}.`);
          changes.tier = normTier(args.tier);
        }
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
          return ok(`No devstory plan for ${store.root} yet. For multi-step work: research the design, ask the learner's level in each technology (learner_profile), then plan, then start_ticket.`);
        }
        const s = store.state();
        if (ticket_id) {
          const t = findTicket(s, ticket_id);
          if (!t) return fail(notFound(s, ticket_id));
          return ok(ticketDetail(s, t));
        }
        return ok([overview(s, await hub.url()), agentLine(ctx.agent)]);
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

// ---------- pacing ----------

function paceBrief(s, t) {
  const lv = ticketLevel(s, t);
  if (!lv) return t.skills.length ? `Pace: the learner hasn't rated ${t.skills.join(', ')}. Ask them, then call learner_profile.` : '';
  const at = t.skills.filter((n) => levelOf(s, n) === lv);
  return `Pace: ${LEVEL_LABEL[lv].toLowerCase()} in ${at.join(', ')}. ${DEPTH[lv].brief}`;
}

/** What a finished lesson is still missing, judged against the learner's level. */
function storyTips(lesson, level) {
  const tips = [];
  const amend = 'Call complete_ticket again to amend.';
  if (level === 'advanced') {
    if ((lesson.narrative || '').length < 100) tips.push(`The narrative is thin. Even for an advanced learner, say what you chose, what you rejected and the edge cases that shaped it. ${amend}`);
    if (!lesson.highlights.length) tips.push('No highlights. Point at the 1-3 most instructive files or symbols.');
    if (!lesson.exercise?.success) tips.push('Give a stretch exercise (an extension, an edge case or a design question) with a way to check the answer.');
    return tips;
  }
  if ((lesson.narrative || '').length < 160) tips.push(`The narrative is thin. Learners get the most from why this piece exists, why it comes now, and how it connects to earlier steps. ${amend}`);
  if (level === 'intermediate') {
    if (!lesson.concepts.some((c) => c.explanation && c.theory)) tips.push(`Explain the key idea and the theory of why it works. ${amend}`);
  } else if (!lesson.concepts.some((c) => c.explanation && c.theory && c.example)) {
    tips.push(`Teach a key concept with a plain-language definition, the theory behind it, and a worked example. ${amend}`);
  }
  if (!lesson.walkthrough?.length) tips.push('Add a walkthrough that traces a concrete input through the actual code to an observable result.');
  if (!lesson.highlights.length) tips.push('No highlights. Point at the 1-3 most instructive files or symbols.');
  if (!lesson.exercise?.success) tips.push('Give the learner a practice task and a way to tell when their solution works.');
  if (level === 'beginner' && lesson.exercise?.task && !lesson.exercise.hints?.length) tips.push('Add hints to the exercise; a beginner needs a way forward when stuck.');
  return tips;
}

// ---------- text views ----------

function whyNotClaimable(s, t) {
  if (t.claimedBy) return `it is held by ${t.claimedBy.agent} (session ${t.claimedBy.instance})`;
  if (t.status !== 'todo') return `it is ${t.status.replace('_', ' ')}`;
  const open = t.dependsOn.map((d) => s.tickets[d]).filter((d) => d && !CLOSED.has(d.status));
  return `it is waiting on ${open.map((d) => d.id).join(', ')}`;
}

function nothingToClaim(s, profile) {
  const ready = buildOrder(s).map((id) => s.tickets[id]).filter((t) => isClaimable(s, t));
  const tooHard = profile ? ready.filter((t) => !canTake(profile, t)) : [];
  const held = Object.values(s.tickets).filter((t) => t.claimedBy && !CLOSED.has(t.status));
  const out = ['Nothing for you to claim right now.'];
  if (tooHard.length) out.push(`${tooHard.length} ready ticket(s) need a stronger agent than your tier ${profile.tier}: ${tooHard.slice(0, 5).map((t) => `${t.id} (tier ${effectiveTier(t)})`).join(', ')}.`);
  if (held.length) out.push(`Held by other agents: ${held.slice(0, 8).map((t) => `${t.id} (${t.claimedBy.agent})`).join(', ')}.`);
  const waiting = buildOrder(s).map((id) => s.tickets[id]).filter((t) => t.status === 'todo' && !isReady(s, t));
  if (waiting.length) out.push(`${waiting.length} ticket(s) are waiting on dependencies; try again when the work above finishes.`);
  if (!tooHard.length && !held.length && !waiting.length) out.push('Every ticket is done or blocked. Call status for the full picture.');
  return out.join('\n');
}

function agentLine(agent) {
  if (!agent) return '';
  return `You are agent "${agent.id}"${agent.client ? ` (${agent.client})` : ''}, session ${agent.instance}.`;
}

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
  const levels = profileList(s);
  if (levels.length) out.push(`Learner: ${levels.map((x) => `${x.name} ${x.level}`).join(', ')}. Pace every lesson to these levels.`);
  if (s.pendingResearch.length) out.push(`Research recorded for the next plan: ${s.pendingResearch.join(', ')}.`);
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
  const tier = ticketTier(t);
  const tierText = `tier ${tier} (${TIER_LABEL[tier]}${t.tier ? '' : `, default for ${t.type}`})`;
  const out = [`${line(t)} (status: ${t.status}${t.statusReason ? `: ${t.statusReason}` : ''}, estimate ${t.estimate}, ${tierText}, plan ${t.planId})`];
  const pace = paceBrief(s, t);
  if (pace) out.push(pace);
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

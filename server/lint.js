// Design review for a plan before it is accepted. Errors reject the plan; warnings and
// hints are returned to the agent so it can improve the breakdown.

import { findCycle, reaches } from '../shared/graph.js';
import { levelOf, skillKey } from '../shared/pacing.js';
import { MAX_TIER, defaultTier } from '../shared/agents.js';

/**
 * @param {object} p
 * @param {object} p.state   current board state
 * @param {object[]} p.tickets  normalized new tickets ({ id, title, type, module, dependsOn, acceptance, estimate, skills })
 * @param {object[]} [p.modules] architecture.modules from the plan
 * @param {boolean} [p.isPlan] whole new plan (vs. a few added tickets)
 */
export function lintPlan({ state, tickets, modules = [], isPlan = true }) {
  const errors = [];
  const warnings = [];
  const hints = [];
  const all = { ...state.tickets };
  for (const t of tickets) all[t.id] = t;
  const depsOf = (id) => all[id]?.dependsOn || [];
  const ids = Object.keys(all);

  const cycle = findCycle(ids, depsOf);
  if (cycle) {
    errors.push(
      `Dependency cycle: ${cycle.map((id) => `${id} “${all[id]?.title}”`).join(' → ')}. ` +
        'Work must flow one way. Usually the fix is a separate interface/types ticket that both sides depend on.'
    );
  }

  for (const t of tickets) {
    const label = `${t.id} “${t.title}”`;
    if (!t.acceptance.length) warnings.push(`${label} has no acceptance criteria. Add 1–4 checkable outcomes so "done" is unambiguous.`);
    if (t.acceptance.length > 6) warnings.push(`${label} has ${t.acceptance.length} acceptance criteria. It is probably several tickets in disguise.`);
    if (t.estimate === 'L') warnings.push(`${label} is estimated L. Split it into S/M tickets that each own one responsibility.`);
    if ((t.title.match(/\band\b|&|\+/gi) || []).length >= 2) warnings.push(`${label} joins several concerns in its title. One ticket, one responsibility.`);
    if (t.tier && t.tier < MAX_TIER && defaultTier(t.type) === MAX_TIER) {
      warnings.push(`${label} is ${t.type} work set to tier ${t.tier}. Mistakes in ${t.type} work spread to every ticket built on it, so give it tier 3 unless it is truly trivial.`);
    }
    if (!t.module) hints.push(`${label} has no module. Tag tickets with the module they belong to so the architecture map stays readable.`);
  }

  // Contracts before implementations: an implementation ticket should build on its module's interface ticket.
  const byModule = new Map();
  for (const id of ids) {
    const t = all[id];
    if (!t.module || t.status === 'cancelled') continue;
    if (!byModule.has(t.module)) byModule.set(t.module, []);
    byModule.get(t.module).push(t);
  }
  for (const t of tickets) {
    if (t.type !== 'implementation' || !t.module) continue;
    for (const iface of (byModule.get(t.module) || []).filter((x) => x.type === 'interface' && x.id !== t.id)) {
      if (!reaches(t.id, iface.id, depsOf)) {
        warnings.push(`${t.id} implements part of “${t.module}” but doesn't depend on its interface ticket ${iface.id}. Define the contract first, then implement against it.`);
      }
    }
  }

  // Module-level coupling: ticket dependencies across modules should form a DAG.
  const medges = new Map();
  for (const id of ids) {
    const t = all[id];
    if (!t.module) continue;
    for (const d of t.dependsOn) {
      const dm = all[d]?.module;
      if (!dm || dm === t.module) continue;
      if (!medges.has(t.module)) medges.set(t.module, new Set());
      medges.get(t.module).add(dm);
    }
  }
  const mcycle = findCycle([...medges.keys()], (m) => [...(medges.get(m) || [])]);
  if (mcycle) {
    warnings.push(
      `Modules depend on each other in a loop (${mcycle.join(' → ')}). Make dependencies point one way: ` +
        'extract the shared piece into its own module, or invert one side with an interface.'
    );
  }

  const declared = new Set(modules.map((m) => m?.name).filter(Boolean));
  if (declared.size) {
    const unknown = [...new Set(tickets.map((t) => t.module).filter((m) => m && !declared.has(m)))];
    const known = new Set(Object.values(state.plans).flatMap((p) => p.architecture.modules.map((m) => m.name)));
    const reallyUnknown = unknown.filter((m) => !known.has(m));
    if (reallyUnknown.length) hints.push(`Modules used by tickets but missing from architecture.modules: ${reallyUnknown.join(', ')}.`);
  } else if (isPlan && tickets.length >= 4) {
    hints.push('No architecture.modules given. Listing modules and their responsibilities makes the design (and the story) much clearer.');
  }

  // Pacing: a skill the learner is new to gets taught (a primer ticket) before the project leans on it.
  const missingPrimer = new Set();
  const bigBeginner = [];
  for (const t of tickets) {
    if (t.type === 'primer') continue;
    const beginnerSkills = (t.skills || []).filter((sk) => levelOf(state, sk) === 'beginner');
    for (const sk of beginnerSkills) {
      const primers = ids.filter((id) => {
        const x = all[id];
        return x.type === 'primer' && x.status !== 'cancelled' && (x.skills || []).some((y) => skillKey(y) === skillKey(sk));
      });
      if (!primers.length) missingPrimer.add(sk);
      else if (!primers.some((pid) => reaches(t.id, pid, depsOf))) {
        warnings.push(`${t.id} “${t.title}” uses ${sk}, which the learner is new to, but doesn't depend on its primer ${primers[0]}. Make it depend on the primer so the lesson comes first.`);
      }
    }
    if (beginnerSkills.length && t.estimate !== 'S') bigBeginner.push(t.id);
  }
  if (missingPrimer.size) {
    const names = [...missingPrimer];
    warnings.push(
      `The learner is a beginner in ${names.join(', ')}, but no primer ticket teaches ${names.length === 1 ? 'it' : 'them'}. ` +
        `Add a ticket with type "primer" and skills [${names.map((n) => `"${n}"`).join(', ')}] (setup, core mental model, the commands this project needs), and make the first tickets that use it depend on it.`
    );
  }
  if (bigBeginner.length) {
    hints.push(`${bigBeginner.join(', ')} ${bigBeginner.length === 1 ? 'uses a skill' : 'use skills'} the learner is new to and ${bigBeginner.length === 1 ? 'is' : 'are'} not size S. Smaller steps make better lessons for a beginner.`);
  }

  if (isPlan) {
    const hasTests = tickets.some((t) => t.type === 'test') || Object.values(state.tickets).some((t) => t.type === 'test');
    if (tickets.length >= 4 && !hasTests) warnings.push('No test ticket. Add at least one ticket that proves the core behaviour works.');
    if (tickets.length === 1) hints.push('Only one ticket. If the task has several parts, split it so the story shows how they fit together.');
    if (tickets.length > 30) hints.push(`${tickets.length} tickets is a lot for one plan. Consider splitting the request into several plans (chapters).`);
    const roots = tickets.filter((t) => !t.dependsOn.length);
    if (tickets.length >= 6 && roots.length / tickets.length > 0.7) {
      hints.push('Most tickets have no dependencies. Is there a shared foundation (config, types, schema, base class) they all build on? Making that explicit gives the work a real build order.');
    }
  }

  return { errors, warnings, hints };
}

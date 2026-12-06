// `devstory run`: the orchestrator. Hands ready tickets to agents, runs them in their own
// worktrees, merges what passes, and lets failures escalate to stronger agents.
//
//   loop:
//     ready = unclaimed tickets whose dependencies are done, in build order
//     for each, while there are free slots: chooseAgent (tier, price, scoreboard) -> claim ->
//       worktree -> runAgent -> passed? merge + complete : record the failed attempt + discard
//     wait for any running agent to finish, then look again
//   stop when nothing is ready and nothing is running
//
// Escalation needs no code here: a failed attempt raises the ticket's effective tier in the
// reducer (every 2 failures), so the next chooseAgent picks a stronger agent.

import { Store } from './store.js';
import { adapterFor as registryAdapterFor, ticketPrompt, resultLine } from './adapters/index.js';
import { runAgent } from './launch.js';
import { createWorktree, mergeWorktree, removeWorktree, pruneWorktrees, integrationBranch, branchFor, git } from './worktrees.js';
import { buildOrder, isClaimable } from '../shared/reducer.js';
import { chooseAgent } from '../shared/routing.js';
import { scoreboard, attemptCost, fmtUsd, fmtDur } from '../shared/scoreboard.js';

export const DEFAULT_MAX_ATTEMPTS = 6; // two tries on each tier, from light to strong
const NO_CODE_TYPES = new Set(['primer', 'spike']); // may legitimately finish without changing files

/**
 * @param {object} o
 * @param {string} o.root               main checkout (holds .devstory)
 * @param {object[]} o.profiles          normalized agent profiles
 * @param {number} [o.maxParallel]       agents running at once
 * @param {boolean} [o.dryRun]           print assignments only
 * @param {number} [o.timeoutMs]         per attempt; default: the adapter's, else launch.js's
 * @param {number} [o.maxAttempts]       failed attempts before a ticket is blocked for a human
 * @param {AbortSignal} [o.signal]       cancel everything (Ctrl-C)
 * @param {(line: string) => void} [o.out]
 * @param {Function} [o.launch]          runAgent, replaceable in tests
 * @param {Function} [o.adapterFor]      profile -> adapter, replaceable in tests
 * @param {Function} [o.review]          optional cross-vendor review before merging (DEV-21)
 */
export async function runBoard({
  root, profiles, maxParallel = 2, dryRun = false, timeoutMs, maxAttempts = DEFAULT_MAX_ATTEMPTS, signal,
  out = console.log, launch = runAgent, adapterFor = registryAdapterFor, review = null,
}) {
  const store = new Store(root);
  if (!store.exists()) throw new Error(`no devstory log under ${root}`);
  if (!profiles.some((p) => p.cli)) throw new Error('No launchable agents: add agents with a "cli" to ~/.devstory/agents.json (devstory agents init).');

  const runId = `run-${process.pid}`;
  const running = new Map(); // ticketId -> promise
  const busy = {}; // profile id -> agents running
  const said = new Map(); // ticketId -> last "can't assign" reason printed, to avoid repeating it
  const stats = { started: 0, merged: 0, failed: 0, blocked: 0 };
  let n = 0;

  if (dryRun) return dryRunReport(store.state(), profiles, out);

  const base = integrationBranch(root);
  const pruned = pruneWorktrees(root);
  if (pruned.removed.length) out(`Cleaned up worktrees left by an earlier run: ${pruned.removed.join(', ')}.`);
  for (const k of pruned.kept) out(`Kept ${branchFor(k.ticketId)}: it holds work that was never merged. The next attempt on ${k.ticketId} continues from it.`);

  const block = (id, reason) => {
    store.append({ type: 'ticket.status', ticketId: id, status: 'blocked', reason }, { type: 'ticket.released', ticketId: id, reason: 'blocked by devstory run' });
    stats.blocked++;
    out(`■ ${id} blocked: ${reason}`);
  };

  async function work(t, agent, instance) {
    const id = t.id;
    const adapter = adapterFor(agent);
    if (!adapter) {
      store.append({ type: 'ticket.attempt', ticketId: id, agent: agent.id, instance, outcome: 'error', reason: `no adapter for cli "${agent.cli}"` });
      return out(`✕ ${id}: ${agent.id} has cli "${agent.cli}", which devstory can't launch.`);
    }
    let wt;
    try {
      wt = createWorktree(root, id, { base });
    } catch (e) {
      return block(id, `couldn't create a worktree: ${e.message}`);
    }
    if (wt.resumed) out(`  ${id}: continuing from the unmerged work on ${wt.branch}`);

    const s0 = store.state();
    const before = s0.tickets[id].attempts.length;
    const planGoal = s0.plans[t.planId]?.goal || '';
    const res = await launch({ adapter, job: { ticket: t, prompt: ticketPrompt(t, { planGoal }), cwd: wt.path, profile: agent }, root, timeoutMs, signal });

    const s1 = store.state();
    const t1 = s1.tickets[id];
    if (res.cancelled) {
      store.append({ type: 'ticket.released', ticketId: id, reason: 'devstory run was cancelled' }, ...(t1.status === 'in_progress' ? [{ type: 'ticket.status', ticketId: id, status: 'todo', reason: 'run cancelled' }] : []));
      return out(`… ${id}: cancelled; its worktree is kept for the next run`);
    }
    const selfFailed = t1.attempts.slice(before).some((a) => a.agent === agent.id && a.outcome !== 'passed');
    const verdict = resultLine(res.summary);
    const passed = res.ok && !selfFailed && (verdict ? verdict.passed : t1.status === 'done');
    const spent = attemptCost(agent, res.usage);
    const cost = fmtUsd(spent.usd, spent.basis);
    const attempt = { type: 'ticket.attempt', ticketId: id, agent: agent.id, instance, usage: res.usage, durationMs: res.durationMs };

    const fail = (outcome, reason) => {
      store.append({ ...attempt, outcome, reason });
      removeWorktree(root, id, { force: true }); // the next agent starts clean
      stats.failed++;
      const t2 = store.state().tickets[id];
      out(`✕ ${id} ${outcome} (${agent.id}, ${fmtDur(res.durationMs)}, ${cost}): ${reason}`);
      if (t2.failures >= maxAttempts) block(id, `failed ${t2.failures} times (last: ${reason}). Look at it yourself, or raise the attempt limit.`);
    };

    if (!passed) {
      if (res.timedOut) return fail('timeout', `no result after ${fmtDur(res.durationMs)}`);
      if (!res.ok) return fail('error', res.error || 'the CLI failed');
      return fail('failed', verdict?.reason || (selfFailed ? 'the agent reported a failed attempt' : 'the agent did not report DEVSTORY_RESULT: passed'));
    }

    if (review) {
      const r = await review({ ticket: t1, author: agent, worktree: wt, base, signal });
      if (r && !r.approved) return fail('rejected', r.reason || 'rejected in review');
    }

    const m = await mergeWorktree(root, id, { base, message: `Merge ${wt.branch}: ${t.title}` });
    if (m.empty && !NO_CODE_TYPES.has(t.type)) return fail('failed', 'reported passed but changed no files');
    if (!m.ok) {
      removeWorktree(root, id, { deleteBranch: false }); // keep the branch: the work is good, the merge isn't
      store.append({ ...attempt, outcome: 'passed' });
      return block(id, `${m.reason}${m.conflict ? ` The work is kept on ${wt.branch}: merge it by hand, then mark the ticket done.` : ''}`);
    }

    const files = m.merged ? git(['diff', '--name-only', `${m.commit}^1`, m.commit], root).out.split(/\r?\n/).filter(Boolean) : [];
    const events = [{ ...attempt, outcome: 'passed' }];
    if (store.state().tickets[id].status !== 'done') {
      const text = res.summary.replace(/^DEVSTORY_RESULT:.*$/im, '').trim();
      events.push({ type: 'ticket.completed', ticketId: id, completion: { summary: text.split(/\r?\n/)[0] || `Done by ${agent.id}.`, narrative: text, files, concepts: [], highlights: [], followups: [] } });
    }
    store.append(...events);
    removeWorktree(root, id);
    stats.merged++;
    out(`✓ ${id} merged (${agent.id}, ${fmtDur(res.durationMs)}, ${cost}${files.length ? `, ${files.length} file${files.length === 1 ? '' : 's'}` : ''})`);
  }

  function dispatch(t, agent, reason) {
    const instance = `${agent.id}:${runId}-${++n}`;
    store.append({ type: 'ticket.claimed', ticketId: t.id, agent: agent.id, instance });
    if (store.state().tickets[t.id].claimedBy?.instance !== instance) return false; // someone else got there first
    store.append({ type: 'ticket.started', ticketId: t.id, agent: agent.id, instance });
    busy[agent.id] = (busy[agent.id] || 0) + 1;
    stats.started++;
    out(`▶ ${t.id} → ${agent.id}: ${reason}`);
    const p = work(t, agent, instance)
      .catch((e) => {
        store.append({ type: 'ticket.attempt', ticketId: t.id, agent: agent.id, instance, outcome: 'error', reason: `devstory run: ${e.message}` });
        out(`✕ ${t.id}: ${e.message}`);
      })
      .finally(() => {
        busy[agent.id]--;
        running.delete(t.id);
      });
    running.set(t.id, p);
    return true;
  }

  for (;;) {
    if (!signal?.aborted) {
      const s = store.state();
      const board = scoreboard(s, profiles);
      const ready = buildOrder(s).map((id) => s.tickets[id]).filter((t) => isClaimable(s, t) && !running.has(t.id));
      for (const t of ready) {
        if (running.size >= maxParallel) break;
        if (t.failures >= maxAttempts) {
          block(t.id, `failed ${t.failures} times already. Look at it yourself, or raise the attempt limit.`);
          continue;
        }
        const pick = chooseAgent(s, t, profiles, { busy, board });
        if (!pick.agent) {
          if (said.get(t.id) !== pick.reason) out(`· ${t.id} waits: ${pick.reason}`);
          said.set(t.id, pick.reason);
          continue;
        }
        said.delete(t.id);
        dispatch(t, pick.agent, pick.reason);
      }
    }
    if (!running.size) break;
    await Promise.race(running.values());
  }

  const s = store.state();
  const open = Object.values(s.tickets).filter((t) => !['done', 'cancelled'].includes(t.status));
  const summary = { ...stats, open: open.length, blockedTickets: open.filter((t) => t.status === 'blocked').map((t) => t.id), cancelled: Boolean(signal?.aborted) };
  out(
    `\n${signal?.aborted ? 'Stopped' : 'Finished'}: ${stats.merged} merged, ${stats.failed} failed attempt${stats.failed === 1 ? '' : 's'}, ${summary.blockedTickets.length} blocked` +
      (open.length ? `, ${open.length} still open${summary.blockedTickets.length ? ` (blocked: ${summary.blockedTickets.join(', ')})` : ''}.` : '. Every ticket is done.')
  );
  return summary;
}

/** --dry-run: who would get each ready ticket right now, and why. Changes nothing. */
function dryRunReport(s, profiles, out) {
  const board = scoreboard(s, profiles);
  const order = buildOrder(s).map((id) => s.tickets[id]);
  const ready = order.filter((t) => isClaimable(s, t));
  const waiting = order.filter((t) => t.status === 'todo' && !isClaimable(s, t));
  if (!ready.length) out('No ticket is ready to hand out (all done, claimed, blocked, or waiting on dependencies).');
  const assignments = ready.map((t) => {
    const pick = chooseAgent(s, t, profiles, { board });
    out(pick.agent ? `${t.id} → ${pick.agent.id}: ${pick.reason}` : `${t.id} → nobody: ${pick.reason}`);
    return { ticketId: t.id, agent: pick.agent?.id || null, reason: pick.reason, scored: Boolean(pick.scored) };
  });
  if (waiting.length) out(`${waiting.length} more waiting on dependencies: ${waiting.map((t) => t.id).join(', ')}.`);
  return { dryRun: true, assignments };
}

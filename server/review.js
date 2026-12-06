// Cross-vendor review: before a passed ticket is merged, an agent from a different vendor reads
// the change and approves or rejects it. Different models miss different things, and an agent
// is a poor judge of its own work.
//
//   const review = makeReviewer({ root, store, profiles })
//   runBoard({ ..., review })   // run.js calls it between "the agent says passed" and the merge
//
// The verdict is the reviewer's last line, DEVSTORY_REVIEW: approve | reject <reasons>, read
// like the author's DEVSTORY_RESULT line, so any CLI can review, with or without devstory's tools.

import { adapterFor as registryAdapterFor, ticketPrompt, reviewLine } from './adapters/index.js';
import { runAgent } from './launch.js';
import { git, commitLeftovers, discardChanges } from './worktrees.js';
import { chooseAgent } from '../shared/routing.js';

const MAX_DIFF_CHARS = 30_000;

/** The reviewer for a ticket: the cheapest agent strong enough, from any vendor but the author's. */
export function pickReviewer(s, t, author, profiles, { busy = {} } = {}) {
  const others = profiles.filter((p) => p.vendor !== author.vendor && p.id !== author.id);
  if (!others.length) return { agent: null, reason: `no agent from a vendor other than ${author.vendor} is configured` };
  const pick = chooseAgent(s, t, others, { busy });
  if (pick.agent) return pick;
  // No other vendor is as strong as the ticket needs: a weaker second opinion still beats none.
  const strongest = others.filter((p) => p.cli).sort((a, b) => b.tier - a.tier)[0];
  return strongest
    ? { agent: strongest, reason: `${pick.reason}; ${strongest.id} is the strongest agent from another vendor (tier ${strongest.tier})` }
    : { agent: null, reason: `no launchable agent from a vendor other than ${author.vendor}` };
}

/** What the reviewer is shown: changed files with counts, then the diff itself (trimmed). */
export function diffSummary(cwd, base) {
  const stat = git(['diff', '--stat', `${base}...HEAD`], cwd).out;
  const diff = git(['diff', `${base}...HEAD`], cwd).out;
  const body = diff.length > MAX_DIFF_CHARS ? `${diff.slice(0, MAX_DIFF_CHARS)}\n… (diff trimmed; run git diff ${base}...HEAD for the rest)` : diff;
  return `${stat}\n\n${body}`.trim();
}

export function makeReviewer({ root, store, profiles, launch = runAgent, adapterFor = registryAdapterFor, timeoutMs, out = () => {} }) {
  const note = (ticketId, kind, text) => store.append({ type: 'ticket.note', ticketId, kind, text });

  return async function review({ ticket, author, worktree, base, signal }) {
    const s = store.state();
    const pick = pickReviewer(s, ticket, author, profiles);
    if (!pick.agent) {
      note(ticket.id, 'note', `Not reviewed: ${pick.reason}.`);
      out(`  ${ticket.id}: merging without review (${pick.reason})`);
      return { approved: true, skipped: true };
    }
    const reviewer = pick.agent;
    const adapter = adapterFor(reviewer);
    if (!adapter) return { approved: true, skipped: true };

    commitLeftovers(root, ticket.id); // the reviewer must see everything that will be merged
    const head = git(['rev-parse', 'HEAD'], worktree.path).out;
    out(`  ${ticket.id}: review by ${reviewer.id} (${reviewer.vendor})`);
    const prompt = ticketPrompt(ticket, { reviewOf: { author: author.id, diffSummary: diffSummary(worktree.path, base) } });
    const res = await launch({ adapter, job: { ticket, prompt, cwd: worktree.path, profile: reviewer }, root, timeoutMs, signal });
    const touched = discardChanges(root, ticket.id, head); // reviews are read-only, whatever the reviewer did
    if (touched.length) out(`  ${ticket.id}: discarded ${touched.length} file change(s) the reviewer made`);

    const verdict = res.ok ? reviewLine(res.summary) : null;
    if (!verdict) {
      // A broken reviewer must not block good work, but the story says the review didn't happen.
      const why = res.cancelled ? 'cancelled' : res.ok ? 'no DEVSTORY_REVIEW line in its answer' : res.error || 'it failed';
      note(ticket.id, 'note', `Review by ${reviewer.id} didn't give a verdict (${why}); merged without review.`);
      return { approved: true, skipped: true, reviewer: reviewer.id, usage: res.usage };
    }
    if (verdict.approved) {
      note(ticket.id, 'note', `Reviewed by ${reviewer.id} (${reviewer.vendor}): approved${verdict.reason ? `. ${verdict.reason}` : '.'}`);
      return { approved: true, reviewer: reviewer.id, usage: res.usage };
    }
    const reason = `${reviewer.id} (${reviewer.vendor}) rejected it: ${verdict.reason || 'no reason given'}`;
    note(ticket.id, 'problem', `Review: ${reason}`);
    return { approved: false, reason, reviewer: reviewer.id, usage: res.usage };
  };
}

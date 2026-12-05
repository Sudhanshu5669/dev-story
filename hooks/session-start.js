#!/usr/bin/env node
// SessionStart: if this project has a devstory plan, put the board state in front of the agent,
// so a new session, a resumed one or a freshly compacted one picks up where the work left off.

import { activeTicket, buildOrder, isReady, progress, CLOSED } from '../shared/reducer.js';
import { DEFAULT_PORT, boardUrl, readHubInfo } from '../server/paths.js';
import { emit, guard, readInput, storeFor } from './lib.js';

guard(async () => {
  const input = await readInput();
  const store = storeFor(input);
  if (!store) return;
  const source = input.source || 'startup';
  if (source !== 'compact') store.append({ type: 'session.started', source, session: input.session_id });

  const s = store.state();
  const url = boardUrl(readHubInfo()?.port || DEFAULT_PORT, store.id);
  const open = buildOrder(s).map((id) => s.tickets[id]).filter((t) => !CLOSED.has(t.status));
  const lines = [];

  if (!open.length) {
    const done = Object.values(s.tickets).filter((t) => t.status === 'done').length;
    lines.push(
      `devstory: this project has a recorded build story (${done} steps, .devstory/STORY.md, board ${url}). ` +
        "For new multi-step work: research the design (research tool), ask the user's level in any new technology (learner_profile), then plan; it becomes the next chapter."
    );
  } else {
    const active = activeTicket(s);
    const planIds = [...new Set(open.map((t) => t.planId))];
    lines.push(`devstory: work is in flight on this project (board ${url}).`);
    for (const pid of planIds) {
      const p = progress(s, s.plans[pid]?.ticketIds || []);
      lines.push(`- ${pid} “${s.plans[pid]?.goal}”: ${p.done}/${p.total - p.cancelled} done.`);
    }
    if (active) {
      lines.push(`- In progress: ${active.id} ${active.title}.${active.acceptance.length ? ` Done when: ${active.acceptance.join('; ')}.` : ''}`);
    }
    const ready = open.filter((t) => isReady(s, t)).slice(0, 3);
    if (ready.length) lines.push(`- Ready next: ${ready.map((t) => `${t.id} ${t.title}`).join('; ')}.`);
    lines.push(
      source === 'compact'
        ? 'Context was just compacted: continue the current ticket and close it with complete_ticket; call the devstory status tool if you need the details.'
        : "If the user's request continues this work, keep using the devstory tools (status shows details). Unrelated multi-step work gets its own plan."
    );
  }
  emit('SessionStart', lines.join('\n'));
});

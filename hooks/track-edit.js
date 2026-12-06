#!/usr/bin/env node
// PostToolUse(Edit|Write|MultiEdit|NotebookEdit): record which file changed and by how much.
// The reducer attributes the edit to whichever ticket is in progress at that moment,
// so the story's "code tour" fills itself in without the agent reporting files.
// If code is being edited mid-plan with no ticket in progress, nudge the agent (throttled).

import path from 'node:path';
import { activeTicket, buildOrder, isReady, CLOSED } from '../shared/reducer.js';
import { emit, guard, readHookState, readInput, storeFor, writeHookState } from './lib.js';
import { measure } from './measure.js';
import { agentFromEnv } from '../server/identity.js';

const NUDGE_EVERY_MS = 10 * 60_000;
const CLAUDE_CODE_CLIENT = 'claude-code';

guard(async () => {
  const input = await readInput();
  const store = storeFor(input);
  if (!store) return;
  const ti = input.tool_input || {};
  const file = ti.file_path || ti.notebook_path;
  if (!file) return;
  const abs = path.resolve(input.cwd || store.root, file);
  // A launched agent edits inside its worktree (DEVSTORY_WORKTREE). The same file lives at the
  // same relative path in the main checkout, so record it relative to the worktree's root.
  const wt = process.env.DEVSTORY_WORKTREE;
  const base = wt && !path.relative(path.resolve(wt), abs).startsWith('..') ? path.resolve(wt) : store.root;
  const rel = path.relative(base, abs).replace(/\\/g, '/');
  if (rel.startsWith('.devstory/')) return;
  const outside = rel.startsWith('../') || path.isAbsolute(rel);

  const m = measure(input.tool_name, ti, input.tool_response);
  const launched = agentFromEnv();
  store.append({
    type: 'file.touched',
    path: outside ? abs.replace(/\\/g, '/') : rel,
    tool: input.tool_name,
    added: m.added,
    removed: m.removed,
    created: m.created || undefined,
    snippet: m.snippet,
    session: input.session_id,
    // The launcher's agent and ticket when it started this session. Otherwise this is a hand-opened
    // Claude Code session (only Claude Code runs these hooks), which names itself claude-code over MCP.
    agent: launched.agent || CLAUDE_CODE_CLIENT,
    ticketId: launched.ticketId,
  });

  // Nudge only while a plan is in flight and nothing is in progress.
  const s = store.state();
  if (activeTicket(s)) return;
  const open = buildOrder(s).map((id) => s.tickets[id]).filter((t) => !CLOSED.has(t.status));
  if (!open.length) return;
  const hs = readHookState(store);
  if (Date.now() - (hs.lastNudge || 0) < NUDGE_EVERY_MS) return;
  writeHookState(store, { ...hs, lastNudge: Date.now() });
  const ready = open.filter((t) => isReady(s, t)).slice(0, 3);
  emit(
    'PostToolUse',
    `devstory: ${rel} was edited while no ticket is in progress, so this work is missing from the build story. ` +
      (ready.length ? `If it belongs to the plan, call start_ticket (ready: ${ready.map((t) => `${t.id} ${t.title}`).join('; ')}). ` : '') +
      'If it is new work, call add_tickets with a reason first.'
  );
});

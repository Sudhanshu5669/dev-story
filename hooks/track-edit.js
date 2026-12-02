#!/usr/bin/env node
// PostToolUse(Edit|Write|MultiEdit|NotebookEdit): record which file changed and by how much.
// The reducer attributes the edit to whichever ticket is in progress at that moment,
// so the story's "code tour" fills itself in without the agent reporting files.
// If code is being edited mid-plan with no ticket in progress, nudge the agent (throttled).

import path from 'node:path';
import { activeTicket, buildOrder, isReady, CLOSED } from '../shared/reducer.js';
import { emit, guard, readHookState, readInput, storeFor, writeHookState } from './lib.js';
import { measure } from './measure.js';

const NUDGE_EVERY_MS = 10 * 60_000;

guard(async () => {
  const input = await readInput();
  const store = storeFor(input);
  if (!store) return;
  const ti = input.tool_input || {};
  const file = ti.file_path || ti.notebook_path;
  if (!file) return;
  const abs = path.resolve(input.cwd || store.root, file);
  const rel = path.relative(store.root, abs).replace(/\\/g, '/');
  if (rel.startsWith('.devstory/')) return;
  const outside = rel.startsWith('../') || path.isAbsolute(rel);

  const m = measure(input.tool_name, ti, input.tool_response);
  store.append({
    type: 'file.touched',
    path: outside ? abs.replace(/\\/g, '/') : rel,
    tool: input.tool_name,
    added: m.added,
    removed: m.removed,
    created: m.created || undefined,
    snippet: m.snippet,
    session: input.session_id,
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

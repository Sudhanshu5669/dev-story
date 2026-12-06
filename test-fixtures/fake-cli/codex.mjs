#!/usr/bin/env node
// Fake `codex exec --json`: a JSON Lines event stream, tokens but no dollars.
import { act } from './agent-core.mjs';
const result = await act('codex');
const lines = [
  { type: 'thread.started', thread_id: '00000000-0000-0000-0000-000000000000' },
  { type: 'turn.started' },
  { type: 'item.completed', item: { id: 'item_0', type: 'agent_message', text: result } },
  { type: 'turn.completed', usage: { input_tokens: 20000, cached_input_tokens: 15000, output_tokens: 1500 } },
];
process.stdout.write(lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

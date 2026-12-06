#!/usr/bin/env node
// Fake `claude -p --output-format json`: one JSON result object, dollars included.
import { act } from './agent-core.mjs';
const result = await act('claude');
process.stdout.write(JSON.stringify({
  type: 'result', subtype: 'success', is_error: false, num_turns: 3, result,
  total_cost_usd: 0.25, usage: { input_tokens: 10, cache_creation_input_tokens: 30000, cache_read_input_tokens: 10000, output_tokens: 800 },
}) + '\n');

// Antigravity CLI (agy), headless. EXPERIMENTAL: there are reports (agy issue #318) of `agy -p`
// hanging when stdin/stdout aren't a terminal, which is exactly how the runner starts it. So
// the adapter asks for a short timeout, and every agy profile counts as experimental
// (shared/agents.js EXPERIMENTAL_CLIS). It reports in Gemini CLI's JSON shape. Not installed on
// the machine this was written on: built from the documented shape, unverified.

import { geminiAdapter, parseGeminiJson } from './gemini.js';

export const agyAdapter = {
  cli: 'agy',
  vendor: 'google',
  experimental: true,
  // The runner uses this instead of its longer default, so a hung agy fails fast and the
  // ticket moves on to another agent.
  timeoutMs: 10 * 60 * 1000,

  buildCommand(job) {
    const c = geminiAdapter.buildCommand(job);
    return { ...c, cmd: 'agy' };
  },

  parseResult: (run) => parseGeminiJson(run, 'agy'),
};

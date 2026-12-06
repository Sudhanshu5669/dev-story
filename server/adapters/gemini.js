// Gemini CLI, headless: prompt piped on stdin with `--output-format json` (piped input runs
// non-interactively, so no -p and the prompt never becomes an argument).
// Output is one JSON object: { response, stats: { models: { <model>: { tokens: {...} } } }, error? }.
// Token names vary by version: prompt|input for input, candidates for output, thoughts billed as
// output, cached a subset of the input. Older builds put flat counts on stats itself
// ({ promptTokenCount, candidatesTokenCount, thoughtsTokenCount }). Not installed on the machine
// this was written on: tested against the documented shapes only.

import { emptyUsage, n } from './index.js';
import { firstLine, lastJson } from './claude.js';

export function geminiUsage(stats) {
  const usage = emptyUsage();
  if (!stats || typeof stats !== 'object') return usage;
  const models = stats.models && typeof stats.models === 'object' ? Object.values(stats.models) : [];
  if (models.length) {
    for (const m of models) {
      const t = m?.tokens || {};
      usage.inputTokens += n(t.prompt ?? t.input);
      usage.outputTokens += n(t.candidates ?? t.output) + n(t.thoughts);
    }
  } else {
    usage.inputTokens = n(stats.promptTokenCount);
    usage.outputTokens = n(stats.candidatesTokenCount) + n(stats.thoughtsTokenCount);
  }
  return usage;
}

/** Shared by Gemini CLI and agy, which report results in the same shape. */
export function parseGeminiJson({ stdout, stderr, code, timedOut }, name = 'Gemini CLI') {
  const data = lastJson(stdout);
  const usage = geminiUsage(data?.stats);
  if (timedOut) return { ok: false, summary: '', usage, error: 'timed out' };
  if (!data) return { ok: false, summary: '', usage, error: firstLine(stderr) || `${name} exited ${code} with no JSON output` };
  const summary = String(data.response ?? '').trim();
  const apiError = data.error ? data.error.message || data.error.type || 'error' : '';
  const ok = code === 0 && !apiError;
  return ok ? { ok, summary, usage } : { ok, summary, usage, error: apiError || firstLine(stderr) || `exit ${code}` };
}

export const geminiAdapter = {
  cli: 'gemini',
  vendor: 'google',

  buildCommand(job) {
    const p = job.profile || {};
    const args = ['--output-format', 'json'];
    if (p.model) args.push('--model', p.model);
    // Safe default: edits are approved automatically, anything else needs approval and is refused headless.
    args.push('--approval-mode', p.skipApprovals ? 'yolo' : 'auto_edit');
    return { cmd: 'gemini', args, stdin: job.prompt };
  },

  parseResult: (run) => parseGeminiJson(run, 'Gemini CLI'),
};

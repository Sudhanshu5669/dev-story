// OpenAI Codex, headless: `codex exec --json`, prompt on stdin (no PROMPT argument).
// Output is JSON Lines: thread.started, turn.started, item.* (the final answer is an
// item.completed with item.type 'agent_message'), turn.completed { usage }, turn.failed { error }, error.
// Codex reports tokens, not dollars, so cost is estimated later from the profile's price table.
// Older versions used `token_usage` instead of `usage`.

import { emptyUsage, n } from './index.js';
import { firstLine } from './claude.js';

export const codexAdapter = {
  cli: 'codex',
  vendor: 'openai',

  buildCommand(job) {
    const p = job.profile || {};
    const args = ['exec', '--json', '--cd', job.cwd];
    if (p.model) args.push('--model', p.model);
    // Safe default: the sandbox lets it write inside its worktree only.
    if (p.skipApprovals) args.push('--dangerously-bypass-approvals-and-sandbox');
    else args.push('--sandbox', 'workspace-write');
    return { cmd: 'codex', args, stdin: job.prompt };
  },

  parseResult({ stdout, stderr, code, timedOut }) {
    const usage = emptyUsage();
    let summary = '';
    let error = '';
    let completed = false;
    for (const line of String(stdout).split(/\r?\n/)) {
      let ev;
      try {
        ev = JSON.parse(line);
      } catch {
        continue; // progress text or a partial line
      }
      if (!ev || typeof ev !== 'object') continue;
      if (ev.type === 'item.completed' && ev.item?.type === 'agent_message') summary = String(ev.item.text ?? '').trim();
      else if (ev.type === 'turn.completed') {
        completed = true;
        const u = ev.usage || ev.token_usage || {};
        usage.inputTokens += n(u.input_tokens); // cached_input_tokens is a subset of input_tokens
        usage.outputTokens += n(u.output_tokens); // reasoning_output_tokens is a breakdown of these, as in OpenAI's API usage
      } else if (ev.type === 'turn.failed') error = unwrap(ev.error?.message) || 'turn failed';
      else if (ev.type === 'error') error = unwrap(ev.message || ev.error?.message) || 'error';
    }
    if (timedOut) return { ok: false, summary, usage, error: 'timed out' };
    const ok = code === 0 && completed && !error;
    if (ok) return { ok, summary, usage };
    let reason = error || firstLine(stderr.replace(/^Reading prompt from stdin\.\.\.\s*/i, '')) || `exit ${code}`;
    if (LOGIN_EXPIRED.test(stderr)) reason = `Codex is not signed in or its login expired (run \`codex login\`). ${reason}`;
    return { ok, summary, usage, error: reason };
  },
};

const LOGIN_EXPIRED = /token_expired|authentication token has expired|401 Unauthorized|not logged in/i;

/** Codex sometimes puts the API's whole JSON error body in `message`; keep just the human part. */
export function unwrap(message) {
  if (typeof message !== 'string') return '';
  try {
    const inner = JSON.parse(message);
    return inner?.error?.message || inner?.message || message;
  } catch {
    return message;
  }
}

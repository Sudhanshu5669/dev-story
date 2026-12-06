// Claude Code, headless: `claude -p --output-format json`, prompt on stdin.
// Output is one JSON object: { type: 'result', subtype, is_error, result, total_cost_usd, usage: {...}, ... }.
// Older versions call the cost `cost_usd`. On a resumed session the cost covers the whole
// conversation, so the launcher always starts a fresh one (--no-session-persistence).

import { DEFAULT_ALLOWED_COMMANDS, emptyUsage, n } from './index.js';

// devstory's MCP tools, whether registered directly or through the Claude Code plugin.
const DEVSTORY_TOOLS = ['mcp__devstory', 'mcp__plugin_devstory_devstory'];
const FILE_TOOLS = ['Read', 'Edit', 'Write', 'MultiEdit', 'Glob', 'Grep', 'LS'];

export const claudeAdapter = {
  cli: 'claude',
  vendor: 'anthropic',

  buildCommand(job) {
    const p = job.profile || {};
    const args = ['-p', '--output-format', 'json', '--no-session-persistence'];
    if (p.model) args.push('--model', p.model);
    if (p.skipApprovals) {
      args.push('--dangerously-skip-permissions');
    } else {
      // Safe default: file edits are accepted, shell commands only from the allowlist.
      const commands = job.allowedCommands || DEFAULT_ALLOWED_COMMANDS;
      args.push('--permission-mode', 'acceptEdits', '--allowedTools', ...FILE_TOOLS, ...DEVSTORY_TOOLS, ...commands.map((c) => `Bash(${c}:*)`));
    }
    return { cmd: 'claude', args, stdin: job.prompt };
  },

  parseResult({ stdout, stderr, code, timedOut }) {
    if (timedOut) return { ok: false, summary: '', usage: emptyUsage(), error: 'timed out' };
    const data = lastJson(stdout);
    if (!data) return { ok: false, summary: '', usage: emptyUsage(), error: firstLine(stderr) || `exit ${code} with no JSON output` };
    const u = data.usage || {};
    const usage = {
      // Cached reads and cache writes are still input the model processed.
      inputTokens: n(u.input_tokens) + n(u.cache_creation_input_tokens) + n(u.cache_read_input_tokens),
      outputTokens: n(u.output_tokens),
    };
    const cost = data.total_cost_usd ?? data.cost_usd;
    if (typeof cost === 'number' && Number.isFinite(cost)) usage.costUsd = cost;
    const failed = code !== 0 || data.is_error === true || (data.subtype && data.subtype !== 'success');
    return {
      ok: !failed,
      summary: String(data.result ?? '').trim(),
      usage,
      error: failed ? (data.subtype && data.subtype !== 'success' ? data.subtype : firstLine(stderr) || `exit ${code}`) : undefined,
    };
  },
};

/** The last line of stdout that parses as a JSON object (warnings may come before it). */
export function lastJson(stdout = '') {
  const lines = String(stdout).trim().split(/\r?\n/).reverse();
  for (const l of lines) {
    try {
      const v = JSON.parse(l);
      if (v && typeof v === 'object') return v;
    } catch {
      /* not JSON */
    }
  }
  return null;
}

export function firstLine(text = '') {
  return String(text).trim().split(/\r?\n/)[0]?.trim() || '';
}

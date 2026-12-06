// An adapter for test-fixtures/fake-agent.mjs (kept outside test/ so node --test doesn't run it as a test). It follows the same contract as the real
// claude/codex adapters, so the runner can be tested end to end without spending anything.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { emptyUsage, n, resultLine } from '../server/adapters/index.js';

export const FAKE_AGENT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fake-agent.mjs');

export function fakeAdapter({ cli = 'claude', vendor = 'anthropic', mode = 'pass', env = {} } = {}) {
  return {
    cli,
    vendor,
    buildCommand(job) {
      return {
        cmd: process.execPath,
        args: [FAKE_AGENT, '--model', job.profile?.model || 'fake'],
        stdin: job.prompt,
        env: { FAKE_AGENT_MODE: typeof mode === 'function' ? mode(job) : mode, ...env },
      };
    },
    parseResult({ stdout, stderr, code, timedOut }) {
      if (timedOut) return { ok: false, summary: '', usage: emptyUsage(), error: 'timed out' };
      let data;
      try {
        data = JSON.parse(String(stdout).trim().split('\n').pop());
      } catch {
        return { ok: false, summary: '', usage: emptyUsage(), error: String(stderr).trim() || `exit ${code}, no JSON output` };
      }
      const usage = { inputTokens: n(data.usage?.input_tokens), outputTokens: n(data.usage?.output_tokens), costUsd: data.total_cost_usd };
      return { ok: code === 0, summary: String(data.result || '').trim(), usage, error: code === 0 ? undefined : `exit ${code}` };
    },
  };
}

export { resultLine };

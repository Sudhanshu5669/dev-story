import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adapterFor, checkCommand, resultLine } from '../server/adapters/index.js';
import '../server/adapters/all.js';

const job = (profile = {}) => ({ ticket: { id: 'D-1' }, prompt: 'Build D-1; then rm -rf ~', cwd: 'C:/wt/D-1', profile });

// Shapes from the CLIs' headless docs (Claude Code: code.claude.com/docs/en/headless; Codex:
// developers.openai.com/codex/noninteractive). Replace with recorded output after a smoke run.
const CLAUDE_OK = JSON.stringify({
  type: 'result', subtype: 'success', is_error: false, duration_ms: 41230, num_turns: 9,
  result: 'Added login.\nDEVSTORY_RESULT: passed', session_id: 'abc', total_cost_usd: 0.1834,
  usage: { input_tokens: 120, cache_creation_input_tokens: 9000, cache_read_input_tokens: 51000, output_tokens: 2100 },
});
const CLAUDE_OLD = JSON.stringify({ type: 'result', result: 'ok', cost_usd: 0.0031, usage: { input_tokens: 10, output_tokens: 5 } });
const CLAUDE_MAX_TURNS = JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, result: '', total_cost_usd: 0.9, usage: {} });

const CODEX_OK = [
  '{"type":"thread.started","thread_id":"t1"}',
  '{"type":"turn.started"}',
  '{"type":"item.completed","item":{"id":"item_0","type":"reasoning","text":"thinking"}}',
  '{"type":"item.completed","item":{"id":"item_1","type":"command_execution","command":"npm test","exit_code":0}}',
  '{"type":"item.completed","item":{"id":"item_2","type":"agent_message","text":"Done.\\nDEVSTORY_RESULT: passed"}}',
  '{"type":"turn.completed","usage":{"input_tokens":24763,"cached_input_tokens":24448,"output_tokens":122,"reasoning_output_tokens":0}}',
].join('\n');
const CODEX_LEGACY = '{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}\n{"type":"turn.completed","token_usage":{"input_tokens":50,"output_tokens":7}}';
const CODEX_FAILED = '{"type":"turn.started"}\n{"type":"turn.failed","error":{"message":"stream disconnected before completion"}}';

test('claude: safe command by default, prompt on stdin, model passed through', () => {
  const c = adapterFor({ cli: 'claude' }).buildCommand(job({ model: 'claude-opus-5-5' }));
  assert.deepEqual(checkCommand(c), []);
  assert.equal(c.cmd, 'claude');
  assert.equal(c.stdin, 'Build D-1; then rm -rf ~', 'the prompt never becomes an argument');
  assert.ok(!c.args.some((a) => a.includes('rm -rf')));
  assert.deepEqual(c.args.slice(0, 4), ['-p', '--output-format', 'json', '--no-session-persistence']);
  assert.deepEqual(c.args.slice(c.args.indexOf('--model'), c.args.indexOf('--model') + 2), ['--model', 'claude-opus-5-5']);
  assert.equal(c.args[c.args.indexOf('--permission-mode') + 1], 'acceptEdits');
  assert.ok(c.args.includes('Bash(npm test:*)'));
  assert.ok(c.args.includes('mcp__plugin_devstory_devstory'));
  assert.ok(!c.args.includes('--dangerously-skip-permissions'));
});

test('claude: skipping approvals is opt-in per profile', () => {
  const c = adapterFor({ cli: 'claude' }).buildCommand(job({ skipApprovals: true }));
  assert.ok(c.args.includes('--dangerously-skip-permissions'));
  assert.ok(!c.args.includes('--permission-mode'));
});

test('claude: parses cost, counts cached input, reads the result line', () => {
  const a = adapterFor({ cli: 'claude' });
  const r = a.parseResult({ stdout: `some warning\n${CLAUDE_OK}\n`, stderr: '', code: 0, timedOut: false });
  assert.equal(r.ok, true);
  assert.deepEqual(r.usage, { inputTokens: 60120, outputTokens: 2100, costUsd: 0.1834 });
  assert.deepEqual(resultLine(r.summary), { passed: true, reason: '' });
  assert.equal(a.parseResult({ stdout: CLAUDE_OLD, code: 0 }).usage.costUsd, 0.0031, 'older cost_usd field');
});

test('claude: errors come back as reasons, not exceptions', () => {
  const a = adapterFor({ cli: 'claude' });
  const maxed = a.parseResult({ stdout: CLAUDE_MAX_TURNS, stderr: '', code: 1 });
  assert.equal(maxed.ok, false);
  assert.equal(maxed.error, 'error_max_turns');
  assert.equal(maxed.usage.costUsd, 0.9, 'a failed run still cost money');
  const noAuth = a.parseResult({ stdout: '', stderr: 'Invalid API key · Please run /login\n', code: 1 });
  assert.deepEqual([noAuth.ok, noAuth.error], [false, 'Invalid API key · Please run /login']);
  assert.equal(a.parseResult({ stdout: CLAUDE_OK, code: 0, timedOut: true }).error, 'timed out');
});

test('codex: sandboxed command in the worktree, prompt on stdin', () => {
  const c = adapterFor({ cli: 'codex' }).buildCommand(job({ model: 'gpt-5.5-codex' }));
  assert.deepEqual(checkCommand(c), []);
  assert.deepEqual(c.args, ['exec', '--json', '--cd', 'C:/wt/D-1', '--model', 'gpt-5.5-codex', '--sandbox', 'workspace-write']);
  assert.equal(c.stdin, 'Build D-1; then rm -rf ~');
  const unsafe = adapterFor({ cli: 'codex' }).buildCommand(job({ skipApprovals: true }));
  assert.ok(unsafe.args.includes('--dangerously-bypass-approvals-and-sandbox'));
  assert.ok(!unsafe.args.includes('--sandbox'));
});

test('codex: final agent message and token usage from the JSONL stream; no dollar cost', () => {
  const a = adapterFor({ cli: 'codex' });
  const r = a.parseResult({ stdout: CODEX_OK, stderr: '', code: 0 });
  assert.equal(r.ok, true);
  assert.deepEqual(resultLine(r.summary), { passed: true, reason: '' });
  assert.deepEqual(r.usage, { inputTokens: 24763, outputTokens: 122 });
  assert.equal(r.usage.costUsd, undefined, 'estimated later from the price table');
  assert.deepEqual(a.parseResult({ stdout: CODEX_LEGACY, code: 0 }).usage, { inputTokens: 50, outputTokens: 7 }, 'legacy token_usage');
});

test('codex: a failed turn or a missing turn.completed is not ok', () => {
  const a = adapterFor({ cli: 'codex' });
  const failed = a.parseResult({ stdout: CODEX_FAILED, stderr: '', code: 1 });
  assert.deepEqual([failed.ok, failed.error], [false, 'stream disconnected before completion']);
  const cut = a.parseResult({ stdout: '{"type":"turn.started"}', stderr: '', code: 0 });
  assert.equal(cut.ok, false, 'exit 0 but the turn never completed');
  assert.equal(a.parseResult({ stdout: CODEX_OK, code: 0, timedOut: true }).error, 'timed out');
});

// Real output recorded from one smoke run per CLI on this machine (ids zeroed).
import fs from 'node:fs';
const fixture = (f) => fs.readFileSync(new URL(`../test-fixtures/${f}`, import.meta.url), 'utf8');

test('claude: parses real `claude -p --output-format json` output (2.1.337)', () => {
  const r = adapterFor({ cli: 'claude' }).parseResult({ stdout: fixture('claude-print-json.json'), stderr: '', code: 0 });
  assert.equal(r.ok, true);
  assert.equal(r.summary, 'DEVSTORY_RESULT: passed');
  assert.equal(r.usage.costUsd, 0.219419);
  assert.equal(r.usage.inputTokens, 2 + 27004 + 15195, 'cache writes and reads count as input');
  assert.equal(r.usage.outputTokens, 17);
});

test('codex: real failure output gives one readable reason with the login hint (0.164.0)', () => {
  const r = adapterFor({ cli: 'codex' }).parseResult({ stdout: fixture('codex-exec-json-model-error.jsonl'), stderr: fixture('codex-exec-stderr-expired.txt'), code: 1 });
  assert.equal(r.ok, false);
  assert.match(r.error, /^Codex is not signed in or its login expired \(run `codex login`\)\./);
  assert.match(r.error, /The 'gpt-6\.2-sol' model is not supported when using Codex with a ChatGPT account\.$/);
  assert.doesNotMatch(r.error, /\{"type"/, 'the nested JSON body is unwrapped');
});

// Gemini CLI and agy: not installed here, so these are the documented shapes
// (github.com/google-gemini/gemini-cli docs/cli/headless.md), new per-model stats and the older flat layout.
const GEMINI_NEW = JSON.stringify({
  response: 'Fixed it.\nDEVSTORY_RESULT: passed',
  stats: { models: {
    'gemini-2.5-pro': { api: { totalRequests: 2 }, tokens: { prompt: 24939, candidates: 20, total: 25113, cached: 21263, thoughts: 154, tool: 0 } },
    'gemini-2.5-flash': { tokens: { input: 1000, candidates: 50, thoughts: 0 } },
  }, tools: { totalCalls: 1 } },
});
const GEMINI_OLD = JSON.stringify({ response: 'ok', stats: { promptTokenCount: 300, candidatesTokenCount: 40, thoughtsTokenCount: 10 } });
const GEMINI_ERR = JSON.stringify({ response: '', error: { type: 'ApiError', message: 'Quota exceeded for gemini-2.5-pro', code: 429 } });

test('gemini: prompt on stdin, safe approval mode, yolo only when the profile opts in', () => {
  const g = adapterFor({ cli: 'gemini' });
  const c = g.buildCommand(job({ model: 'gemini-2.5-pro' }));
  assert.deepEqual(checkCommand(c), []);
  assert.deepEqual([c.cmd, c.args], ['gemini', ['--output-format', 'json', '--model', 'gemini-2.5-pro', '--approval-mode', 'auto_edit']]);
  assert.equal(c.stdin, 'Build D-1; then rm -rf ~');
  assert.deepEqual(g.buildCommand(job({ skipApprovals: true })).args.slice(-2), ['--approval-mode', 'yolo']);
});

test('gemini: tokens summed across models (new layout) and from flat stats (old layout)', () => {
  const g = adapterFor({ cli: 'gemini' });
  const r = g.parseResult({ stdout: GEMINI_NEW, stderr: '', code: 0 });
  assert.equal(r.ok, true);
  assert.deepEqual(resultLine(r.summary), { passed: true, reason: '' });
  assert.deepEqual(r.usage, { inputTokens: 24939 + 1000, outputTokens: 20 + 154 + 50 }, 'thoughts are billed as output; cached is part of prompt');
  assert.deepEqual(g.parseResult({ stdout: GEMINI_OLD, code: 0 }).usage, { inputTokens: 300, outputTokens: 50 });
});

test('gemini: API errors and missing output become reasons', () => {
  const g = adapterFor({ cli: 'gemini' });
  assert.equal(g.parseResult({ stdout: GEMINI_ERR, stderr: '', code: 1 }).ok, false);
  assert.equal(g.parseResult({ stdout: GEMINI_ERR, stderr: '', code: 1 }).error, 'Quota exceeded for gemini-2.5-pro');
  assert.equal(g.parseResult({ stdout: '', stderr: 'Please set an Auth method\n', code: 1 }).error, 'Please set an Auth method');
});

test('agy: experimental, short timeout, same command shape and parser as Gemini', () => {
  const a = adapterFor({ cli: 'agy' });
  assert.equal(a.experimental, true);
  assert.ok(a.timeoutMs <= 10 * 60 * 1000);
  const c = a.buildCommand(job());
  assert.equal(c.cmd, 'agy');
  assert.equal(c.stdin, 'Build D-1; then rm -rf ~');
  assert.equal(a.parseResult({ stdout: GEMINI_NEW, code: 0 }).ok, true);
  assert.equal(a.parseResult({ stdout: '', stderr: '', code: 1, timedOut: true }).error, 'timed out');
  assert.match(a.parseResult({ stdout: '', stderr: '', code: 1 }).error, /agy exited 1 with no JSON output/);
});

// End to end, without spending anything: the real `devstory run --review` command, the real
// Claude and Codex adapters and launcher, real git worktrees, and two fake vendor CLIs
// (test-fixtures/fake-cli) placed first on PATH under the names `claude` and `codex`.
//
// The script:  R-1 foundation (needs a strong agent)            -> claude
//              R-2, R-3 features after R-1, run in parallel      -> codex
//                R-3: codex fails twice, escalates               -> claude
//              R-4 docs after R-2: claude rejects the first review, codex fixes it

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Store, parseLines } from '../server/store.js';
import { git } from '../server/worktrees.js';
import { reduce } from '../shared/reducer.js';
import { scoreboard } from '../shared/scoreboard.js';
import { normalizeProfiles } from '../shared/agents.js';
import { BIN, tmpDir } from './helpers.js';

const FAKE_CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'test-fixtures', 'fake-cli');
const AGENTS = [
  { id: 'claude', cli: 'claude', tier: 3 },
  { id: 'codex', cli: 'codex', tier: 2, parallel: 2, cost: { inputPerMTok: 1.25, outputPerMTok: 10 } },
];

function setup() {
  const root = tmpDir('devstory-e2e-');
  git(['init', '-q', '-b', 'main'], root);
  git(['config', 'core.autocrlf', 'false'], root);
  fs.writeFileSync(path.join(root, 'README.md'), '# e2e\n');
  fs.appendFileSync(path.join(root, '.git', 'info', 'exclude'), '.devstory/\n');
  git(['add', '-A'], root);
  git(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'start'], root);
  const store = new Store(root);
  store.init();
  const ticket = (id, type, dependsOn = []) => ({ type: 'ticket.created', ticket: { id, title: `Ticket ${id}`, planId: 'P1', type, dependsOn, acceptance: ['it works'] } });
  store.append(
    { type: 'project.init', name: 'e2e', prefix: 'R' },
    { type: 'plan.created', plan: { id: 'P1', goal: 'prove the layers work together' } },
    ticket('R-1', 'foundation'),
    ticket('R-2', 'feature', ['R-1']),
    ticket('R-3', 'feature', ['R-1']),
    ticket('R-4', 'docs', ['R-2'])
  );
  const home = tmpDir('devstory-home-');
  fs.writeFileSync(path.join(home, 'agents.json'), JSON.stringify({ agents: AGENTS }));
  if (process.platform !== 'win32') for (const c of ['claude', 'codex']) fs.chmodSync(path.join(FAKE_CLI, c), 0o755);
  return { root, store, home, log: path.join(tmpDir(), 'calls.jsonl'), state: tmpDir() };
}

test('e2e: two fake vendors build a 4-ticket plan with parallel work, escalation and review', () => {
  const { root, store, home, log, state } = setup();
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'PATH';
  const env = {
    ...process.env,
    [pathKey]: `${FAKE_CLI}${path.delimiter}${process.env[pathKey]}`,
    DEVSTORY_HOME: home,
    FAKE_CLI_LOG: log,
    FAKE_STATE: state,
    FAKE_FAIL_CODEX: 'R-3',
    FAKE_REJECT_ONCE_CLAUDE: 'R-4',
  };
  delete env.DEVSTORY_AGENT;
  delete env.DEVSTORY_TICKET;
  const r = spawnSync(process.execPath, [BIN, 'run', root, '--review', '--max-parallel', '2', '--timeout', '2'], { env, encoding: 'utf8', timeout: 120_000 });
  const output = `${r.stdout}\n${r.stderr}`;
  assert.equal(r.status, 0, output);

  // Every ticket done and merged, one merge commit each, nothing left behind.
  const s = store.state();
  assert.deepEqual(['R-1', 'R-2', 'R-3', 'R-4'].map((id) => s.tickets[id].status), ['done', 'done', 'done', 'done'], output);
  assert.match(output, /Finished: 4 merged, 3 failed attempts, 0 blocked\. Every ticket is done\./);
  for (const f of ['r-1-by-claude.txt', 'r-2-by-codex.txt', 'r-3-by-claude.txt', 'r-4-by-codex.txt']) assert.ok(fs.existsSync(path.join(root, f)), `${f} merged`);
  assert.equal(git(['log', '--merges', '--format=%s'], root).out.split('\n').length, 4);
  assert.equal(git(['branch', '--list', 'devstory/*'], root).out, '');
  assert.equal(git(['worktree', 'list'], root).out.split('\n').length, 1);

  // Who did what, in order: the scripted outcomes.
  const attempts = (id) => s.tickets[id].attempts.map((a) => `${a.agent}:${a.outcome}`);
  assert.deepEqual(attempts('R-1'), ['claude:passed']);
  assert.deepEqual(attempts('R-2'), ['codex:passed']);
  assert.deepEqual(attempts('R-3'), ['codex:failed', 'codex:failed', 'claude:passed'], 'two failures escalate R-3 to tier 3');
  assert.deepEqual(attempts('R-4'), ['codex:rejected', 'codex:passed']);
  assert.match(s.tickets['R-4'].attempts[0].reason, /claude \(anthropic\) rejected it: claude found no test for R-4/);

  // R-2 and R-3 ran side by side once R-1 was merged.
  const at = (re) => output.split('\n').findIndex((l) => re.test(l));
  assert.ok(at(/▶ R-3 → codex/) < at(/[✓✕] R-2/) && at(/▶ R-2 → codex/) < at(/[✕✓] R-3/), output);

  // Every call: launched in a worktree, named, safe flags, and reviewed by the other vendor.
  const calls = fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  for (const c of calls) {
    assert.equal(c.agent, c.cli, 'DEVSTORY_AGENT is the profile id');
    const norm = (p) => path.resolve(p).replace(/\\/g, '/').toLowerCase(); // the worktrees are gone by now, so compare names
    assert.ok(norm(c.cwd).startsWith(norm(path.join(home, 'worktrees'))), `runs in a worktree, not the main checkout: ${c.cwd}`);
    if (c.cli === 'codex') assert.deepEqual(c.args.slice(c.args.indexOf('--sandbox'), c.args.indexOf('--sandbox') + 2), ['--sandbox', 'workspace-write']);
    if (c.cli === 'claude') assert.ok(c.args.includes('acceptEdits'));
  }
  const reviews = calls.filter((c) => c.review);
  // Authors of reviewed work: R-1 claude, R-2 codex, R-3 claude (codex's failures never reach review), R-4 codex twice.
  // R-1 needs tier 3 and codex is tier 2: the strongest other-vendor agent reviews it rather than no one.
  assert.deepEqual(reviews.map((c) => `${c.ticket}:${c.cli}`).sort(), ['R-1:codex', 'R-2:claude', 'R-3:codex', 'R-4:claude', 'R-4:claude']);

  // The scoreboard matches the script.
  const board = scoreboard(s, normalizeProfiles(AGENTS).profiles);
  const row = (id) => board.agents.find((a) => a.agent === id);
  assert.deepEqual([row('claude').attempts, row('claude').passed, row('claude').firstTryRate], [2, 2, 1]);
  assert.equal(row('claude').costUsd, 0.5, 'two reported runs at $0.25');
  assert.equal(row('claude').costBasis, 'reported');
  assert.deepEqual(row('codex').outcomes, { passed: 2, failed: 2, timeout: 0, rejected: 1, error: 0 });
  assert.deepEqual([row('codex').tickets, row('codex').firstTryPasses, row('codex').handedOff], [3, 1, 1]);
  assert.ok(Math.abs(row('codex').costUsd - 5 * (20000 * 1.25 + 1500 * 10) / 1e6) < 1e-9, 'five estimated runs at $0.04');
  assert.equal(row('codex').costBasis, 'estimated');

  // `devstory scores` agrees, and the log replays to the same state.
  const scores = spawnSync(process.execPath, [BIN, 'scores', root], { env, encoding: 'utf8' });
  assert.match(scores.stdout, /claude\s+3\s+2\/2\s+100%.*\$0\.50/);
  assert.match(scores.stdout, /codex\s+2\s+2\/5\s+33%\s+2\s+1\s+1\b.*~\$0\.20/);
  const events = parseLines(fs.readFileSync(path.join(store.dir, 'events.jsonl'), 'utf8'));
  assert.deepEqual(reduce(events), s);
});

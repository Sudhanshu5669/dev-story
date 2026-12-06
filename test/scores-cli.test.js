import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Store } from '../server/store.js';
import { BIN, tmpDir } from './helpers.js';
import { scoreboard, formatScoreboard } from '../shared/scoreboard.js';
import { normalizeProfiles } from '../shared/agents.js';

function project() {
  const store = new Store(tmpDir());
  store.init();
  store.append(
    { type: 'ticket.created', ticket: { id: 'D-1', title: 'Login', type: 'feature' } },
    { type: 'ticket.created', ticket: { id: 'D-2', title: 'Docs', type: 'docs' } },
    { type: 'ticket.attempt', ticketId: 'D-1', agent: 'codex', outcome: 'failed', reason: 'tests fail', usage: { inputTokens: 100000, outputTokens: 10000 }, durationMs: 40000 },
    { type: 'ticket.attempt', ticketId: 'D-1', agent: 'opus', outcome: 'passed', usage: { inputTokens: 42000, outputTokens: 2000, costUsd: 0.31 }, durationMs: 90000 },
    { type: 'ticket.attempt', ticketId: 'D-2', agent: 'codex', outcome: 'passed', usage: { inputTokens: 100000, outputTokens: 10000 }, durationMs: 20000 },
  );
  return store;
}
const AGENTS = [{ id: 'opus', cli: 'claude', tier: 3 }, { id: 'codex', cli: 'codex', tier: 2, cost: { inputPerMTok: 1, outputPerMTok: 8 } }];

test('devstory scores prints the same numbers as the shared formatter', () => {
  const store = project();
  const home = tmpDir('devstory-home-');
  fs.writeFileSync(path.join(home, 'agents.json'), JSON.stringify({ agents: AGENTS }));
  const r = spawnSync(process.execPath, [BIN, 'scores', store.root], { encoding: 'utf8', env: { ...process.env, DEVSTORY_HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  const expected = formatScoreboard(scoreboard(store.state(), normalizeProfiles(AGENTS).profiles));
  assert.equal(r.stdout.trim(), expected.trim());

  const lines = r.stdout.split(/\r?\n/);
  assert.match(lines[0], /^Agent\s+Tier\s+Passed\s+First try/);
  assert.match(lines.find((l) => l.startsWith('opus')), /^opus\s+3\s+1\/1\s+100%.*\$0\.31\s+\$0\.31\s+2 min$/);
  // codex: 2 attempts × (0.1 + 0.08) = $0.36 estimated, one pass
  assert.match(lines.find((l) => l.startsWith('codex')), /^codex\s+2\s+1\/2\s+50%\s+1\s+0\s+1\s+200k\/20k\s+~\$0\.36\s+~\$0\.36\s+30 s$/);
  assert.match(r.stdout, /2 passed of 3 attempts/);
});

test('devstory scores on a project with no attempts', () => {
  const store = new Store(tmpDir());
  store.init();
  const r = spawnSync(process.execPath, [BIN, 'scores', store.root], { encoding: 'utf8', env: { ...process.env, DEVSTORY_HOME: tmpDir('devstory-home-') } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /No attempts yet/);
});

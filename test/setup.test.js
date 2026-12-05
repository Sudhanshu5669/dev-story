import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { AGENTS, snippet, workflow, writeInstructions } from '../server/setup.js';
import { tmpDir } from './helpers.js';

test('setup: every agent gets the same workflow, refreshed in place', () => {
  const root = tmpDir();
  fs.writeFileSync(path.join(root, 'AGENTS.md'), '# House rules\n\nUse tabs.\n');
  writeInstructions(root, ['AGENTS.md', '.cursor/rules/devstory.mdc']);
  writeInstructions(root, ['AGENTS.md']);
  const agents = fs.readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  assert.match(agents, /^# House rules\n\nUse tabs\.\n/);
  assert.equal(agents.split('<!-- devstory:start -->').length, 2, 'the block is replaced, not appended twice');
  assert.match(agents, /learner_profile/);
  assert.doesNotMatch(workflow(), /^---/);
  const mdc = fs.readFileSync(path.join(root, '.cursor', 'rules', 'devstory.mdc'), 'utf8');
  assert.match(mdc, /^---\ndescription: .*\nalwaysApply: true\n---/);

  assert.match(snippet('codex'), /^\[mcp_servers\.devstory\]\ncommand = "node"\nargs = \[".*devstory\.js", "mcp"\]$/);
  assert.deepEqual(JSON.parse(snippet('antigravity')).mcpServers.devstory.args.at(-1), 'mcp');
  for (const a of Object.values(AGENTS)) assert.ok(a.name);
});

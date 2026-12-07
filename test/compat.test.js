import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

test('the old bin/devstory.js entry point still runs the CLI', () => {
  // compat/ sits beside cli/ exactly as the published bin/ does.
  const shim = fileURLToPath(new URL('../compat/devstory.js', import.meta.url));
  const r = spawnSync(process.execPath, [shim, 'help'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /devstory mcp/);
});

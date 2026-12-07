import { test } from 'node:test';
import assert from 'node:assert/strict';
import { serverCommand } from '../server/setup.js';

const launched = (root) => {
  const { command, args } = serverCommand(root);
  return [command, ...args].join(' ');
};

test('throwaway installs are launched through their runner, not their cache path', () => {
  assert.equal(launched('/home/u/.npm/_npx/ab12/node_modules/@sudhanshu5669/devstory'), 'npx -y @sudhanshu5669/devstory mcp');
  assert.equal(launched(String.raw`C:\Users\u\AppData\Local\uv\cache\archive-v0\Qj\Lib\site-packages\devstory\app`), 'uvx devstory mcp');
  assert.equal(launched('/home/u/.cache/uv/environments-v2/x/lib/python3.12/site-packages/devstory/app'), 'uvx devstory mcp');
  assert.equal(launched('/home/u/.local/pipx/.cache/b3f1/lib/python3.12/site-packages/devstory/app'), 'pipx run devstory mcp');
  assert.equal(launched(String.raw`C:\Users\u\pipx\pipx\.cache\b3f1\Lib\site-packages\devstory\app`), 'pipx run devstory mcp');
});

test('lasting installs are launched with node', () => {
  for (const root of [
    '/usr/lib/node_modules/@sudhanshu5669/devstory',
    '/home/u/project/.venv/lib/python3.12/site-packages/devstory/app',
    '/home/u/.local/share/uv/tools/devstory/lib/python3.12/site-packages/devstory/app',
    '/home/u/.local/pipx/venvs/devstory/lib/python3.12/site-packages/devstory/app',
  ]) assert.equal(serverCommand(root).command, 'node', root);
});

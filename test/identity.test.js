import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveAgent, agentFromEnv, DEFAULT_AGENT } from '../server/identity.js';
import { mcpClient, tmpDir } from './helpers.js';

test('identity: DEVSTORY_AGENT wins over the MCP client name', () => {
  const a = resolveAgent({ env: { DEVSTORY_AGENT: 'Codex-Mini' }, clientInfo: { name: 'codex-mcp-client', version: '0.164.0' }, pid: 42 });
  assert.deepEqual(a, { id: 'codex-mini', instance: 'codex-mini:42', client: 'codex-mcp-client 0.164.0' });
});

test('identity: without DEVSTORY_AGENT the MCP client name is the id', () => {
  const a = resolveAgent({ env: {}, clientInfo: { name: 'claude-code', version: '2.1.337' }, pid: 7 });
  assert.equal(a.id, 'claude-code');
  assert.equal(a.instance, 'claude-code:7');
});

test('identity: with neither, the id is the default', () => {
  const a = resolveAgent({ env: {}, clientInfo: null, pid: 1 });
  assert.equal(a.id, DEFAULT_AGENT);
  assert.equal(a.client, '');
});

test('identity: hooks read agent and ticket from the launcher env', () => {
  assert.deepEqual(agentFromEnv({ DEVSTORY_AGENT: 'gemini-flash', DEVSTORY_TICKET: 'dev-12' }), { agent: 'gemini-flash', ticketId: 'DEV-12' });
  assert.deepEqual(agentFromEnv({}), { agent: undefined, ticketId: undefined });
});

test('identity: the MCP session learns its agent from initialize, or from DEVSTORY_AGENT', async () => {
  const project = tmpDir();
  const home = tmpDir('devstory-home-');
  const a = mcpClient(project, home);
  const b = mcpClient(project, home, { DEVSTORY_AGENT: 'opus' });
  try {
    await a.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'codex-mcp-client', version: '1' } });
    await b.request('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-code', version: '2' } });
    // status needs a store to show the overview; create one with research (it doesn't need a plan)
    await a.call('research', { use_case: 'x', findings: [{ topic: 't', insight: 'i' }], recommendation: 'r' });
    const ra = await a.call('status');
    const rb = await b.call('status');
    assert.match(ra.text, /You are agent "codex-mcp-client" \(codex-mcp-client 1\), session codex-mcp-client:\d+/);
    assert.match(rb.text, /You are agent "opus" \(claude-code 2\), session opus:\d+/);
  } finally {
    await a.close();
    await b.close();
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduce, activeTicketFor } from '../shared/reducer.js';
import { mcpClient, tmpDir, TTS_PLAN, TTS_RESEARCH } from './helpers.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const start = (ticketId, agent, pid) => ({ type: 'ticket.started', ticketId, agent, instance: `${agent}:${pid}` });
const touch = (path, extra = {}) => ({ type: 'file.touched', path, added: 1, ...extra });
const run = (...extra) =>
  reduce(
    [
      { type: 'project.init', name: 'demo', prefix: 'D' },
      { type: 'ticket.created', ticket: { id: 'D-1', title: 'Login' } },
      { type: 'ticket.created', ticket: { id: 'D-2', title: 'Logout' } },
      ...extra,
    ].map((e, i) => ({ ts: ts(i), ...e }))
  );
const files = (s, id) => Object.keys(s.tickets[id].files);

test('attribution: starting an unclaimed ticket claims it for the starter', () => {
  const s = run(start('D-1', 'codex', 1));
  assert.deepEqual(s.tickets['D-1'].claimedBy, { agent: 'codex', instance: 'codex:1', ts: ts(3) });
});

test('attribution: an edit goes to the editing agent\'s ticket even when another agent started one later', () => {
  const s = run(start('D-1', 'claude-code', 1), start('D-2', 'codex', 2), touch('login.js', { agent: 'claude-code' }));
  assert.deepEqual(files(s, 'D-1'), ['login.js']);
  assert.deepEqual(files(s, 'D-2'), []);
});

test('attribution: an explicit ticketId (set by the launcher) beats everything', () => {
  const s = run(start('D-1', 'claude-code', 1), start('D-2', 'codex', 2), touch('x.js', { agent: 'claude-code', ticketId: 'D-2' }));
  assert.deepEqual(files(s, 'D-2'), ['x.js']);
});

test('attribution: an edit from an agent holding nothing falls back to the last started ticket', () => {
  const s = run(start('D-1', 'codex', 1), touch('a.js', { agent: 'claude-code' }), touch('b.js'));
  assert.deepEqual(files(s, 'D-1'), ['a.js', 'b.js']);
});

test('attribution: the same session is preferred over another session of the same agent', () => {
  const s = run(start('D-1', 'claude', 1), start('D-2', 'claude', 2));
  assert.equal(activeTicketFor(s, { agent: 'claude', instance: 'claude:1' }).id, 'D-1');
  assert.equal(activeTicketFor(s, { agent: 'claude' }).id, 'D-2', 'by agent alone, the latest wins');
  assert.equal(activeTicketFor(s, { agent: 'gemini' }), null);
});

test('attribution: log() without ticket_id lands on the caller\'s own ticket', async () => {
  const project = tmpDir();
  const home = tmpDir('devstory-home-');
  const a = mcpClient(project, home, { DEVSTORY_AGENT: 'claude-code' });
  const b = mcpClient(project, home, { DEVSTORY_AGENT: 'codex' });
  try {
    await a.call('research', TTS_RESEARCH);
    await a.call('learner_profile', { skills: [{ name: 'Python', level: 'intermediate' }, { name: 'HTTP APIs', level: 'advanced' }] });
    let r = await a.call('plan', TTS_PLAN);
    assert.equal(r.isError, false, r.text);
    const [first, second] = [...r.text.matchAll(/^\s+\d+\. ([A-Z][A-Z0-9]*-\d+)/gm)].map((m) => m[1]);

    const sa = await a.call('start_ticket', { id: first });
    assert.equal(sa.isError, false, `${first} ${second}: ${sa.text}`);
    assert.equal((await b.call('start_ticket', { id: second })).isError, false); // newer, so it is the global "active" ticket
    r = await a.call('log', { kind: 'decision', text: 'use env vars for keys' });
    assert.match(r.text, new RegExp(`Logged decision on ${first}`));
    r = await b.call('log', { kind: 'problem', text: 'flaky import' });
    assert.match(r.text, new RegExp(`Logged problem on ${second}`));
  } finally {
    await a.close();
    await b.close();
  }
});

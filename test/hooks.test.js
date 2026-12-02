import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../server/store.js';
import { diffSize, measure } from '../hooks/measure.js';
import { runHook, tmpDir } from './helpers.js';

function projectWithPlan(started) {
  const dir = tmpDir();
  const store = new Store(dir);
  store.init();
  store.append(
    { type: 'plan.created', plan: { id: 'P1', goal: 'g' } },
    { type: 'ticket.created', ticket: { id: 'T-1', title: 'one', planId: 'P1', dependsOn: [], acceptance: ['a'] } },
    { type: 'ticket.created', ticket: { id: 'T-2', title: 'two', planId: 'P1', dependsOn: [], acceptance: ['b'] } }
  );
  if (started) store.append({ type: 'ticket.started', ticketId: started });
  return store;
}

test('measure: line-level diff sizes', () => {
  assert.deepEqual(diffSize('a\nb\nc', 'a\nX\nY\nc'), { added: 2, removed: 1 });
  assert.deepEqual(diffSize('', 'x\ny'), { added: 2, removed: 0 });
  const w = measure('Write', { content: 'l1\nl2\nl3\n' }, { type: 'create' });
  assert.equal(w.added, 3);
  assert.equal(w.created, true);
  const p = measure('Edit', { old_string: 'a', new_string: 'b' }, { structuredPatch: [{ lines: [' x', '-a', '+b', '+c'] }] });
  assert.deepEqual([p.added, p.removed], [2, 1]);
});

test('track-edit hook attributes edits to the active ticket', async () => {
  const store = projectWithPlan('T-2');
  const file = path.join(store.root, 'src', 'tts.py');
  const res = await runHook(
    'track-edit.js',
    { session_id: 's1', cwd: store.root, tool_name: 'Write', tool_input: { file_path: file, content: 'class TTS:\n    pass\n' }, tool_response: { type: 'create' } },
    { CLAUDE_PROJECT_DIR: store.root }
  );
  assert.equal(res.code, 0, res.err);
  assert.equal(res.out, '', 'no nudge while a ticket is active');
  const s = store.state();
  assert.deepEqual(Object.keys(s.tickets['T-2'].files), ['src/tts.py']);
  assert.equal(s.tickets['T-2'].files['src/tts.py'].added, 2);
  assert.match(s.tickets['T-2'].files['src/tts.py'].snippet, /class TTS/);
});

test('track-edit hook nudges (once) when editing mid-plan with no active ticket', async () => {
  const store = projectWithPlan(null);
  const payload = { cwd: store.root, tool_name: 'Edit', tool_input: { file_path: path.join(store.root, 'x.js'), old_string: 'a', new_string: 'b' } };
  const first = await runHook('track-edit.js', payload, { CLAUDE_PROJECT_DIR: store.root });
  const out = JSON.parse(first.out);
  assert.equal(out.hookSpecificOutput.hookEventName, 'PostToolUse');
  assert.match(out.hookSpecificOutput.additionalContext, /no ticket is in progress/);
  assert.match(out.hookSpecificOutput.additionalContext, /T-1 one/);
  const second = await runHook('track-edit.js', payload, { CLAUDE_PROJECT_DIR: store.root });
  assert.equal(second.out, '', 'nudges are throttled');
  assert.equal(store.state().untracked.edits, 2);
});

test('hooks do nothing in projects without devstory', async () => {
  const dir = tmpDir();
  const res = await runHook('track-edit.js', { cwd: dir, tool_name: 'Write', tool_input: { file_path: path.join(dir, 'a.txt'), content: 'x' } }, { CLAUDE_PROJECT_DIR: dir });
  assert.equal(res.code, 0);
  assert.equal(fs.existsSync(path.join(dir, '.devstory')), false);
  const ss = await runHook('session-start.js', { cwd: dir, source: 'startup' }, { CLAUDE_PROJECT_DIR: dir });
  assert.equal(ss.out, '');
});

test('session-start hook re-orients the agent after compaction', async () => {
  const store = projectWithPlan('T-1');
  const res = await runHook('session-start.js', { cwd: store.root, source: 'compact', session_id: 's' }, { CLAUDE_PROJECT_DIR: store.root, DEVSTORY_HOME: tmpDir() });
  const ctx = JSON.parse(res.out).hookSpecificOutput.additionalContext;
  assert.match(ctx, /In progress: T-1 one/);
  assert.match(ctx, /compacted/);
  assert.equal(store.readEvents().filter((e) => e.type === 'session.started').length, 0, 'compaction is not a new session');

  await runHook('session-start.js', { cwd: store.root, source: 'startup' }, { CLAUDE_PROJECT_DIR: store.root, DEVSTORY_HOME: tmpDir() });
  assert.equal(store.state().sessions, 1);
});

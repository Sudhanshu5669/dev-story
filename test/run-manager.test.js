import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Store } from '../server/store.js';
import { runBoard } from '../server/run.js';
import { git } from '../server/worktrees.js';
import { normalizeProfiles } from '../shared/agents.js';
import { parseRunOptions, MAX_LINES, createRunManager } from '../server/run-manager.js';
import { fakeAdapter } from '../test-fixtures/fake-adapter.js';
import { tmpDir } from './helpers.js';

process.env.DEVSTORY_HOME = tmpDir('devstory-home-'); // worktrees never touch the real home
const { startHub } = await import('../server/hub.js');

const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];

/** A git repo with a two-ticket devstory plan, R-2 after R-1. */
function project() {
  const root = tmpDir('devstory-runmgr-');
  git(['init', '-q', '-b', 'main'], root);
  git(['config', 'core.autocrlf', 'false'], root);
  fs.writeFileSync(path.join(root, 'README.md'), '# demo\n');
  fs.appendFileSync(path.join(root, '.git', 'info', 'exclude'), '.devstory/\n');
  git(['add', '-A'], root);
  git([...ID, 'commit', '-qm', 'start'], root);
  const store = new Store(root);
  store.init();
  store.append(
    { type: 'project.init', name: 'demo', prefix: 'R' },
    { type: 'plan.created', plan: { id: 'P1', goal: 'demo goal' } },
    { type: 'ticket.created', ticket: { id: 'R-1', title: 'one', planId: 'P1', type: 'feature', acceptance: ['it works'] } },
    { type: 'ticket.created', ticket: { id: 'R-2', title: 'two', planId: 'P1', type: 'feature', dependsOn: ['R-1'], acceptance: ['it works'] } },
  );
  return { root, store };
}

/**
 * The real runner and reviewer code, with the fake agent instead of a real CLI.
 * mode: 'pass' finishes each ticket; 'hang' sleeps until killed, so Stop has something to stop.
 */
function fakeDeps(mode) {
  const { profiles } = normalizeProfiles([{ id: 'opus', cli: 'claude', tier: 3 }]);
  return async () => ({
    runBoard: (o) => runBoard({ ...o, adapterFor: (p) => fakeAdapter({ cli: p.cli, mode }) }),
    loadProfiles: () => ({ file: 'agents.json', profiles, errors: [] }),
    makeReviewer: () => null,
    Store,
  });
}

/** Listen to a project's SSE stream and collect its 'run' events. */
function listen(port, id) {
  const events = [];
  const waiters = [];
  const req = http.get({ host: '127.0.0.1', port, path: `/api/projects/${id}/stream?from=999999` }, (res) => {
    let buf = '';
    res.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, i);
        buf = buf.slice(i + 2);
        const m = chunk.match(/^event: run\ndata: (.*)$/m);
        if (m) events.push(JSON.parse(m[1]));
        for (const w of [...waiters]) if (w.test(events)) waiters.splice(waiters.indexOf(w), 1) && w.resolve();
      }
    });
  });
  const until = (test, ms = 15000) =>
    test(events)
      ? Promise.resolve()
      : new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error(`timed out waiting; got ${JSON.stringify(events.map((e) => e.kind + ':' + (e.line ?? e.state)))}`)), ms);
          waiters.push({ test, resolve: () => (clearTimeout(timer), resolve()) });
        });
  return { events, until, close: () => req.destroy() };
}

test('run options: defaults, limits and readable errors', () => {
  assert.deepEqual(parseRunOptions({}), { maxParallel: 1, review: false });
  assert.deepEqual(parseRunOptions({ maxParallel: '3', review: true, timeoutMinutes: 20 }), { maxParallel: 3, review: true, timeoutMinutes: 20 });
  assert.throws(() => parseRunOptions({ maxParallel: 0 }), /maxParallel must be a whole number from 1 to 8/);
  assert.throws(() => parseRunOptions({ maxParallel: 2.5 }), /maxParallel/);
  assert.throws(() => parseRunOptions({ timeoutMinutes: 'soon' }), /timeoutMinutes/);
});

test('run manager: output is kept to the last MAX_LINES lines', async () => {
  const sent = [];
  let release;
  const runs = createRunManager({
    broadcast: (_, ev, data) => sent.push(data),
    deps: async () => ({
      runBoard: async ({ out }) => {
        for (let i = 0; i < MAX_LINES + 20; i++) out(`line ${i}`);
        await new Promise((r) => (release = r));
        return { merged: 0 };
      },
      loadProfiles: () => ({ profiles: [{ id: 'x', cli: 'claude' }], errors: [] }),
    }),
  });
  const entry = { id: 'abcdefabcd', root: '.' };
  await runs.start(entry, {});
  const st = runs.status(entry);
  assert.equal(st.lines.length, MAX_LINES);
  assert.equal(st.lines[0], 'line 20');
  assert.equal(runs.active(), 1);
  release();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(runs.status(entry).state, 'idle');
  assert.deepEqual(runs.status(entry).result, { merged: 0 });
  assert.equal(sent.at(-1).kind, 'state');
});

test('run manager: refuses to start without launchable agents', async () => {
  const runs = createRunManager({
    broadcast: () => {},
    deps: async () => ({ runBoard: async () => ({}), loadProfiles: () => ({ file: 'agents.json', profiles: [{ id: 'me', cli: null }], errors: [] }) }),
  });
  await assert.rejects(runs.start({ id: 'abcdefabcd', root: '.' }, {}), (e) => e.status === 409 && /No launchable agents/.test(e.message));
});

test('hub: preview, start and finish a run with the fake agent; output reaches the board', async () => {
  const { root, store } = project();
  const hub = await startHub({ port: 0, persistent: true, log: () => {}, runDeps: fakeDeps('pass') });
  const base = `http://127.0.0.1:${hub.port}`;
  const post = (p, body = {}) =>
    fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-devstory-token': hub.token }, body: JSON.stringify(body) });
  try {
    await post('/api/projects/register', { root });
    const id = store.id;

    const preview = await post(`/api/projects/${id}/run/preview`).then((r) => r.json());
    assert.match(preview.lines.join('\n'), /R-1 → opus/);
    assert.match(preview.lines.join('\n'), /1 more waiting on dependencies: R-2/);
    assert.equal(store.state().tickets['R-1'].status, 'todo', 'preview changes nothing');

    const sse = listen(hub.port, id);
    await sse.until((ev) => ev.some((e) => e.kind === 'snapshot' && e.state === 'idle'));

    const started = await post(`/api/projects/${id}/run/start`, { maxParallel: 1 }).then((r) => r.json());
    assert.equal(started.state, 'running');
    assert.equal((await post(`/api/projects/${id}/run/start`)).status, 409, 'one run per project');

    await sse.until((ev) => ev.some((e) => e.kind === 'state' && e.state === 'idle'), 60000);
    sse.close();
    const lines = sse.events.filter((e) => e.kind === 'line').map((e) => e.line).join('\n');
    assert.match(lines, /✓ R-1 merged/);
    assert.match(lines, /✓ R-2 merged/);
    assert.match(lines, /Finished: 2 merged/);
    assert.deepEqual(['R-1', 'R-2'].map((t) => store.state().tickets[t].status), ['done', 'done']);

    // a board opened afterwards gets the whole output in its snapshot
    const late = listen(hub.port, id);
    await late.until((ev) => ev.some((e) => e.kind === 'snapshot'));
    late.close();
    const snap = late.events.find((e) => e.kind === 'snapshot');
    assert.equal(snap.state, 'idle');
    assert.equal(snap.result.merged, 2);
    assert.match(snap.lines.join('\n'), /Finished: 2 merged/);
    const status = await fetch(`${base}/api/projects/${id}/run`).then((r) => r.json());
    assert.equal(status.result.merged, 2);
  } finally {
    hub.shutdown('test');
  }
});

test('hub: Stop kills the running agent and the run goes back to idle', async () => {
  const { root, store } = project();
  const hub = await startHub({ port: 0, persistent: true, log: () => {}, runDeps: fakeDeps('hang') });
  const base = `http://127.0.0.1:${hub.port}`;
  const post = (p, body = {}) =>
    fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-devstory-token': hub.token }, body: JSON.stringify(body) });
  try {
    await post('/api/projects/register', { root });
    const id = store.id;
    const sse = listen(hub.port, id);
    await post(`/api/projects/${id}/run/start`);
    await sse.until((ev) => ev.some((e) => e.kind === 'line' && /▶ R-1 → opus/.test(e.line)));
    assert.equal(hub.runs.active(), 1);

    const stopping = await post(`/api/projects/${id}/run/stop`).then((r) => r.json());
    assert.equal(stopping.state, 'stopping');
    await sse.until((ev) => ev.some((e) => e.kind === 'state' && e.state === 'idle'), 30000);
    sse.close();
    const st = await fetch(`${base}/api/projects/${id}/run`).then((r) => r.json());
    assert.equal(st.result.cancelled, true);
    assert.equal(hub.runs.active(), 0);
    assert.notEqual(store.state().tickets['R-1'].status, 'done');
  } finally {
    hub.shutdown('test');
  }
});

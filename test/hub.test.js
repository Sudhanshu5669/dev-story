import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Store } from '../server/store.js';
import { tmpDir } from './helpers.js';

process.env.DEVSTORY_HOME = tmpDir('devstory-home-');
const { startHub } = await import('../server/hub.js');

function get(port, path, headers = {}) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d));
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    }).on('error', reject);
  });
}

test('hub: registers projects, serves events, streams appends, guards hosts', async () => {
  const hub = await startHub({ port: 0, persistent: true, log: () => {} });
  try {
    const store = new Store(tmpDir());
    store.init();
    store.append({ type: 'plan.created', plan: { id: 'P1', goal: 'Build it' } });

    const health = JSON.parse((await get(hub.port, '/api/health')).body);
    assert.equal(health.app, 'devstory');

    // other Host headers are refused (DNS rebinding guard)
    assert.equal((await get(hub.port, '/api/health', { Host: 'evil.example:80' })).status, 403);

    const reg = await fetch(`http://127.0.0.1:${hub.port}/api/projects/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ root: store.root }),
    }).then((r) => r.json());
    assert.equal(reg.id, store.id);

    const notJson = await fetch(`http://127.0.0.1:${hub.port}/api/projects/register`, { method: 'POST', body: 'root=x' });
    assert.equal(notJson.status, 415);

    const projects = JSON.parse((await get(hub.port, '/api/projects')).body);
    assert.equal(projects[0].goal, 'Build it');

    const evs = JSON.parse((await get(hub.port, `/api/projects/${store.id}/events`)).body);
    assert.equal(evs.events.length, 2);

    // SSE: connect from the current end, append, expect to receive the new event
    const received = await new Promise((resolve, reject) => {
      const req = http.get({ host: '127.0.0.1', port: hub.port, path: `/api/projects/${store.id}/stream?from=2` }, (res) => {
        let buf = '';
        res.on('data', (d) => {
          buf += d;
          const m = buf.match(/event: append\ndata: (.*)\n\n/);
          if (m) {
            req.destroy();
            resolve(JSON.parse(m[1]));
          }
        });
        setTimeout(() => store.append({ type: 'ticket.created', ticket: { id: 'X-1', title: 'live', planId: 'P1' } }), 100);
      });
      req.on('error', (e) => (e.code === 'ECONNRESET' ? null : reject(e)));
      setTimeout(() => reject(new Error('no SSE event within 5s')), 5000);
    });
    assert.equal(received.from, 2);
    assert.equal(received.events[0].ticket.title, 'live');

    const md = await get(hub.port, `/api/projects/${store.id}/story.md`);
    assert.match(md.body, /Chapter 1 — Build it/);

    const page = await get(hub.port, `/p/${store.id}/story`);
    assert.equal(page.status, 200);
    assert.match(page.body, /<html/i);

    assert.equal((await get(hub.port, '/ui/..%2F..%2Fpackage.json')).status, 403);
    assert.equal((await get(hub.port, '/shared/reducer.js')).status, 200);
  } finally {
    hub.shutdown('test done');
  }
});

test('hub: a log replaced by a larger one (demo re-seeded) is reloaded, not appended to', async () => {
  const hub = await startHub({ port: 0, persistent: true, log: () => {} });
  try {
    const store = new Store(tmpDir());
    store.init();
    store.append({ type: 'plan.created', plan: { id: 'P1', goal: 'Old goal' } });
    await fetch(`http://127.0.0.1:${hub.port}/api/projects/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ root: store.root }),
    });
    assert.equal(JSON.parse((await get(hub.port, '/api/projects')).body)[0].goal, 'Old goal');

    const fs = await import('node:fs');
    fs.rmSync(store.file);
    store.init();
    store.append({ type: 'plan.created', plan: { id: 'P1', goal: 'A new and much longer goal than before' } });
    for (let i = 0; i < 5; i++) store.append({ type: 'ticket.created', ticket: { id: `X-${i}`, title: `ticket ${i}`, planId: 'P1' } });

    let goal;
    for (let i = 0; i < 50 && goal !== 'A new and much longer goal than before'; i++) {
      await new Promise((r) => setTimeout(r, 100));
      goal = JSON.parse((await get(hub.port, '/api/projects')).body)[0].goal;
    }
    assert.equal(goal, 'A new and much longer goal than before');
    const evs = JSON.parse((await get(hub.port, `/api/projects/${store.id}/events`)).body);
    assert.equal(evs.events.length, 7);
  } finally {
    hub.shutdown('test done');
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTrustedRequest, hasToken, newToken } from '../server/guard.js';
import { tmpDir } from './helpers.js';

process.env.DEVSTORY_HOME = tmpDir('devstory-home-');
const { startHub } = await import('../server/hub.js');

const PORT = 4747;

test('guard: Sec-Fetch-Site decides when the browser sends it', () => {
  assert.equal(isTrustedRequest({ 'sec-fetch-site': 'same-origin' }, PORT).ok, true);
  assert.equal(isTrustedRequest({ 'sec-fetch-site': 'none' }, PORT).ok, true);
  assert.equal(isTrustedRequest({ 'sec-fetch-site': 'cross-site' }, PORT).ok, false);
  // localhost:3000 and localhost:4747 are the same *site*, but not the same origin
  assert.equal(isTrustedRequest({ 'sec-fetch-site': 'same-site' }, PORT).ok, false);
  // it wins over an Origin that looks fine
  assert.equal(isTrustedRequest({ 'sec-fetch-site': 'cross-site', origin: 'http://127.0.0.1:4747' }, PORT).ok, false);
});

test('guard: without Sec-Fetch-Site, Origin must match exactly', () => {
  for (const o of ['http://127.0.0.1:4747', 'http://localhost:4747', 'http://[::1]:4747', 'HTTP://LOCALHOST:4747']) {
    assert.equal(isTrustedRequest({ origin: o }, PORT).ok, true, o);
  }
  for (const o of ['http://127.0.0.1:4747.evil.example', 'http://localhost:3000', 'https://127.0.0.1:4747', 'http://evil.example', 'null']) {
    assert.equal(isTrustedRequest({ origin: o }, PORT).ok, false, o);
  }
});

test('guard: no browser headers means a CLI client, which is allowed', () => {
  assert.equal(isTrustedRequest({}, PORT).ok, true);
});

test('guard: token comparison', () => {
  const t = newToken();
  assert.ok(t.length >= 32);
  assert.notEqual(t, newToken());
  assert.equal(hasToken({ 'x-devstory-token': t }, t), true);
  assert.equal(hasToken({ 'x-devstory-token': t.slice(0, -1) + 'x' }, t), false);
  assert.equal(hasToken({ 'x-devstory-token': t.slice(1) }, t), false);
  assert.equal(hasToken({}, t), false);
});

test('hub: refuses cross-site POSTs and token-less run requests', async () => {
  const hub = await startHub({ port: 0, persistent: true, log: () => {} });
  const base = `http://127.0.0.1:${hub.port}`;
  const post = (path, headers = {}) =>
    fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: '{}' });
  try {
    assert.equal((await post('/api/heartbeat', { 'sec-fetch-site': 'cross-site' })).status, 403);
    assert.equal((await post('/api/heartbeat', { origin: 'http://evil.example' })).status, 403);
    assert.equal((await post('/api/heartbeat', { origin: base })).status, 200);
    assert.equal((await post('/api/heartbeat')).status, 200); // the CLI sends neither header

    const session = await fetch(`${base}/api/session`).then((r) => r.json());
    assert.equal(session.token, hub.token);
    assert.equal((await fetch(`${base}/api/session`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);

    // run endpoints: the guard runs before routing, so even an unknown project is refused without the token
    const runPath = '/api/projects/0123456789/run/start';
    assert.equal((await post(runPath)).status, 403);
    assert.equal((await post(runPath, { 'x-devstory-token': 'wrong' })).status, 403);
    assert.notEqual((await post(runPath, { 'x-devstory-token': hub.token })).status, 403);
  } finally {
    hub.shutdown('test');
  }
});

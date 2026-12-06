import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadProfiles, findOnPath, writeStarter, formatProfiles } from '../server/agent-profiles.js';
import { tmpDir } from './helpers.js';

test('profiles file: missing means no profiles and no errors', () => {
  const r = loadProfiles(path.join(tmpDir(), 'agents.json'));
  assert.equal(r.exists, false);
  assert.deepEqual(r.profiles, []);
  assert.deepEqual(r.errors, []);
  assert.match(formatProfiles(r), /devstory agents init/);
});

test('profiles file: bad JSON is reported, not thrown', () => {
  const f = path.join(tmpDir(), 'agents.json');
  fs.writeFileSync(f, '{ "agents": [ { "id": "opus", } ] }');
  const r = loadProfiles(f);
  assert.equal(r.profiles.length, 0);
  assert.match(r.errors[0], /not valid JSON/);
});

test('profiles file: valid entries load, invalid ones are listed as skipped', () => {
  const f = path.join(tmpDir(), 'agents.json');
  fs.writeFileSync(f, JSON.stringify({ agents: [{ id: 'opus', cli: 'claude', tier: 3, cost: 'subscription' }, { id: 'cheap', tier: 9 }] }));
  const r = loadProfiles(f);
  assert.deepEqual(r.profiles.map((p) => p.id), ['opus']);
  const text = formatProfiles(r);
  assert.match(text, /opus\s+tier 3 \(strong\) · cli claude · subscription/);
  assert.match(text, /skipped[\s\S]*Agent "cheap": "tier" must be/);
});

test('PATH detection finds CLIs by file name, with Windows extensions', () => {
  const bin = tmpDir();
  fs.writeFileSync(path.join(bin, 'codex.cmd'), '');
  fs.writeFileSync(path.join(bin, 'claude'), '');
  const win = findOnPath(['claude', 'codex', 'gemini'], { PATH: bin, PATHEXT: '.EXE;.CMD' }, 'win32');
  assert.deepEqual(Object.keys(win).sort(), ['claude', 'codex']);
  const nix = findOnPath(['claude', 'codex'], { PATH: bin }, 'linux');
  assert.deepEqual(Object.keys(nix), ['claude'], 'without PATHEXT only the exact name counts');
});

test('agents init writes a starter for what it finds and never overwrites by accident', () => {
  const bin = tmpDir();
  fs.writeFileSync(path.join(bin, 'agy'), '');
  const file = path.join(tmpDir(), 'agents.json');
  const env = { PATH: bin };
  const first = writeStarter({ file, env, platform: 'linux' });
  assert.equal(first.written, true);
  const r = loadProfiles(file);
  assert.deepEqual(r.profiles.map((p) => [p.id, p.experimental]), [['agy', true]]);
  assert.match(formatProfiles(r), /experimental/);

  fs.writeFileSync(file, JSON.stringify({ agents: [{ id: 'mine', tier: 1 }] }));
  const again = writeStarter({ file, env, platform: 'linux' });
  assert.equal(again.written, false);
  assert.equal(loadProfiles(file).profiles[0].id, 'mine');
  assert.equal(writeStarter({ file, env, platform: 'linux', force: true }).written, true);
});

test('an agy profile is always experimental and warned about, even if it says otherwise', async () => {
  const { normalizeProfiles } = await import('../shared/agents.js');
  const { profiles } = normalizeProfiles([{ id: 'agy-fast', cli: 'agy', tier: 1, experimental: false }, { id: 'gem', cli: 'gemini', tier: 2 }]);
  assert.deepEqual(profiles.map((p) => [p.id, p.experimental]), [['agy-fast', true], ['gem', false]]);
  assert.match(formatProfiles({ file: 'agents.json', exists: true, profiles, errors: [] }), /agy-fast .*\n\s+! experimental: may hang/);
});

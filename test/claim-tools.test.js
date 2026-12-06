import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mcpClient, tmpDir, TTS_PLAN, TTS_RESEARCH } from './helpers.js';
import { reduce } from '../shared/reducer.js';

const ID = /([A-Z][A-Z0-9]*-\d+)/;
const claimedId = (text) => text.match(/▶ ([A-Z][A-Z0-9]*-\d+)/)?.[1];

/** A project with the TTS plan and an agents.json, plus a way to open agent sessions on it. */
async function setup(agents) {
  const project = tmpDir();
  const home = tmpDir('devstory-home-');
  if (agents) fs.writeFileSync(path.join(home, 'agents.json'), JSON.stringify({ agents }));
  const sessions = [];
  const open = (agent) => {
    const c = mcpClient(project, home, agent ? { DEVSTORY_AGENT: agent } : {});
    sessions.push(c);
    return c;
  };
  const planner = open('planner');
  await planner.call('research', TTS_RESEARCH);
  await planner.call('learner_profile', { skills: [{ name: 'Python', level: 'advanced' }, { name: 'HTTP APIs', level: 'advanced' }] });
  const r = await planner.call('plan', TTS_PLAN);
  assert.equal(r.isError, false, r.text);
  const idOf = (title) => r.text.match(new RegExp(`${ID.source} \\[\\w+\\] ${title}`))[1];
  const events = () => fs.readFileSync(path.join(project, '.devstory', 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  return { open, idOf, events, close: () => Promise.all(sessions.map((c) => c.close())) };
}

test('claim_next: agents calling at the same moment never get the same ticket', async () => {
  // Two ready tickets at the start (config foundation, base interface; both tier 3) and four strong agents.
  const env = await setup([1, 2, 3, 4].map((n) => ({ id: `a${n}`, tier: 3 })));
  try {
    const agents = ['a1', 'a2', 'a3', 'a4'].map((a) => env.open(a));
    const results = await Promise.all(agents.map((c) => c.call('claim_next')));
    const won = results.map((r) => claimedId(r.text)).filter(Boolean);
    assert.equal(won.length, 2, results.map((r) => r.text.split('\n')[0]).join(' | '));
    assert.equal(new Set(won).size, 2, 'two different tickets');
    for (const r of results.filter((x) => !claimedId(x.text))) assert.match(r.text, /Nothing for you to claim right now[\s\S]*Held by other agents/);
    const s = reduce(env.events());
    for (const id of won) assert.equal(s.tickets[id].status, 'in_progress');
  } finally {
    await env.close();
  }
});

test('claim_next: tier gating, the hardest fitting ticket first, and no profile means build order', async () => {
  const env = await setup([{ id: 'light', tier: 1 }, { id: 'strong', tier: 3 }]);
  try {
    const light = env.open('light');
    let r = await light.call('claim_next');
    assert.match(r.text, /Nothing for you to claim[\s\S]*2 ready ticket\(s\) need a stronger agent than your tier 1/);

    r = await env.open('strong').call('claim_next');
    assert.match(r.text, /Claimed for strong \(tier 3\); ticket needs tier 3/);

    r = await env.open('nobody-configured').call('claim_next');
    assert.ok(claimedId(r.text), 'an agent with no profile is not gated');
    assert.doesNotMatch(r.text, /Claimed for nobody-configured \(tier/);

    r = await light.call('claim_next', { id: env.idOf('Define TTSProvider base class') });
    assert.equal(r.isError, true);
  } finally {
    await env.close();
  }
});

test('start_ticket respects claims: refuse, same-agent takeover, forced takeover', async () => {
  const env = await setup(null);
  try {
    const base = env.idOf('Define TTSProvider base class');
    const codex = env.open('codex');
    assert.equal((await codex.call('start_ticket', { id: base })).isError, false);

    let r = await env.open('claude-code').call('start_ticket', { id: base });
    assert.equal(r.isError, true);
    assert.match(r.text, /is held by codex[\s\S]*force: true/);

    r = await env.open('codex').call('start_ticket', { id: base });
    assert.match(r.text, /held by an earlier codex session[\s\S]*taken it over/);

    r = await env.open('gemini').call('start_ticket', { id: base, force: true });
    assert.match(r.text, /was held by codex; you have taken it over/);
    assert.equal(reduce(env.events()).tickets[base].claimedBy.agent, 'gemini');
  } finally {
    await env.close();
  }
});

test('release_ticket and report_attempt put the ticket back; failures escalate; completion records a pass', async () => {
  const env = await setup([{ id: 'flash', tier: 3 }]);
  try {
    const cfg = env.idOf('Load provider credentials from env');
    const a = env.open('flash');
    await a.call('claim_next', { id: cfg });

    let r = await a.call('release_ticket', { reason: 'switching tasks' });
    assert.match(r.text, new RegExp(`Released ${cfg}`));
    let s = reduce(env.events());
    assert.equal(s.tickets[cfg].status, 'todo');
    assert.equal(s.tickets[cfg].claimedBy, null);
    assert.equal(s.tickets[cfg].failures, 0, 'a release is not a failure');

    await a.call('claim_next', { id: cfg });
    r = await a.call('report_attempt', { reason: 'cannot parse the .env format' });
    assert.match(r.text, /1 failed attempt so far[\s\S]*needs a tier 3 agent/);
    await a.call('claim_next', { id: cfg });
    r = await a.call('report_attempt', { outcome: 'timeout', reason: 'ran out of time' });
    assert.match(r.text, /2 failed attempts so far/);
    s = reduce(env.events());
    assert.deepEqual(s.tickets[cfg].attempts.map((x) => x.outcome), ['failed', 'timeout']);

    await a.call('claim_next', { id: cfg });
    r = await a.call('complete_ticket', { summary: 'loads keys', narrative: 'n' });
    assert.equal(r.isError, false, r.text);
    s = reduce(env.events());
    assert.equal(s.tickets[cfg].attempts.at(-1).outcome, 'passed');
    assert.equal(s.tickets[cfg].attempts.at(-1).agent, 'flash');
  } finally {
    await env.close();
  }
});

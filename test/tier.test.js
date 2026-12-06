import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mcpClient, tmpDir, TTS_PLAN, TTS_RESEARCH } from './helpers.js';

const idOf = (text, title) => text.match(new RegExp(`([A-Z][A-Z0-9]*-\\d+) \\[\\w+\\] ${title}`))[1];

test('tiers: planner sets them, defaults fill the rest, lint warns on risky work set low, update_ticket changes them', async () => {
  const project = tmpDir();
  const c = mcpClient(project, tmpDir('devstory-home-'));
  try {
    await c.call('research', TTS_RESEARCH);
    await c.call('learner_profile', { skills: [{ name: 'Python', level: 'advanced' }, { name: 'HTTP APIs', level: 'advanced' }] });
    const plan = structuredClone(TTS_PLAN);
    plan.tickets.find((t) => t.key === 'base').tier = 2; // an interface set below 3
    plan.tickets.find((t) => t.key === 'contract-tests').tier = 2; // a test raised above its default
    let r = await c.call('plan', plan);
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Define TTSProvider base class” is interface work set to tier 2/);

    const base = idOf(r.text, 'Define TTSProvider base class');
    const eleven = idOf(r.text, 'Implement ElevenLabs provider');
    const tests = idOf(r.text, 'Contract tests for every provider');

    assert.match((await c.call('status', { ticket_id: base })).text, /tier 2 \(standard\), plan/);
    assert.match((await c.call('status', { ticket_id: eleven })).text, /tier 2 \(standard, default for implementation\)/);
    assert.match((await c.call('status', { ticket_id: tests })).text, /tier 2 \(standard\), plan/);

    r = await c.call('update_ticket', { id: base, tier: 3 });
    assert.match(r.text, /changed tier/);
    assert.match((await c.call('status', { ticket_id: base })).text, /tier 3 \(strong\)/);

    r = await c.call('update_ticket', { id: base, tier: 5 });
    assert.equal(r.isError, true);
    assert.match(r.text, /tier must be 1 \(light\), 2 \(standard\) or 3 \(strong\), got 5/);
  } finally {
    await c.close();
  }
});

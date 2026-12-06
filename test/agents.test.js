import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultTier, ticketTier, normalizeProfile, normalizeProfiles, profileFor, costUsd } from '../shared/agents.js';

test('tiers: defaults by ticket type, explicit tier wins', () => {
  assert.equal(defaultTier('interface'), 3);
  assert.equal(defaultTier('integration'), 3);
  assert.equal(defaultTier('implementation'), 2);
  assert.equal(defaultTier('test'), 1);
  assert.equal(defaultTier('something-new'), 2, 'unknown types sit in the middle');
  assert.equal(ticketTier({ type: 'docs' }), 1);
  assert.equal(ticketTier({ type: 'docs', tier: 3 }), 3);
  assert.equal(ticketTier({ type: 'docs', tier: 7 }), 1, 'an out-of-range tier falls back to the default');
});

test('profiles: a minimal profile gets sensible defaults', () => {
  const { profile, errors } = normalizeProfile({ id: 'Codex', cli: 'codex', tier: 2 });
  assert.deepEqual(errors, []);
  assert.deepEqual(profile, {
    id: 'codex', cli: 'codex', vendor: 'openai', model: '', tier: 2, cost: null, parallel: 1,
    clients: [], experimental: false, skipApprovals: false,
  });
});

test('profiles: invalid entries explain what to write instead', () => {
  assert.match(normalizeProfile({ tier: 2 }).errors[0], /needs an "id"/);
  assert.match(normalizeProfile({ id: 'x', tier: 5 }).errors[0], /"tier" must be 1 \(light\), 2 \(standard\) or 3 \(strong\), got 5/);
  assert.match(normalizeProfile({ id: 'x', tier: 1, cli: 'copilot' }).errors[0], /unknown "cli" "copilot"/);
  assert.match(normalizeProfile({ id: 'x', tier: 1, cost: { inputPerMTok: 3 } }).errors[0], /inputPerMTok and outputPerMTok/);
  assert.match(normalizeProfile({ id: 'x', tier: 1, parallel: 0 }).errors[0], /whole number of 1 or more/);
  assert.equal(normalizeProfile('opus').profile, null);
});

test('profiles: a bad entry is skipped and the rest still load; duplicates keep the first', () => {
  const { profiles, errors } = normalizeProfiles([
    { id: 'opus', cli: 'claude', tier: 3, clients: ['claude-code'] },
    { id: 'broken', tier: 'high' },
    { id: 'opus', cli: 'codex', tier: 1 },
  ]);
  assert.deepEqual(profiles.map((p) => p.id), ['opus']);
  assert.equal(profiles[0].vendor, 'anthropic');
  assert.equal(errors.length, 2);
  assert.match(errors[1], /listed twice/);
});

test('profiles: lookup by id or by MCP client name', () => {
  const { profiles } = normalizeProfiles([{ id: 'opus', tier: 3, clients: ['claude-code'] }, { id: 'codex', tier: 2 }]);
  assert.equal(profileFor(profiles, 'opus').id, 'opus');
  assert.equal(profileFor(profiles, 'claude-code').id, 'opus');
  assert.equal(profileFor(profiles, 'gemini'), null);
});

test('cost: reported beats estimated; subscriptions and unknown prices are null', () => {
  const priced = { cost: { inputPerMTok: 3, outputPerMTok: 15 } };
  assert.equal(costUsd(priced, { inputTokens: 1_000_000, outputTokens: 100_000 }), 4.5);
  assert.equal(costUsd(priced, { inputTokens: 1, outputTokens: 1, costUsd: 0.25 }), 0.25);
  assert.equal(costUsd({ cost: 'subscription' }, { inputTokens: 1000 }), null);
  assert.equal(costUsd(null, { inputTokens: 1000 }), null);
});

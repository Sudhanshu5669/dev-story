import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../server/store.js';
import { runBoard } from '../server/run.js';
import { runAgent } from '../server/launch.js';
import { git } from '../server/worktrees.js';
import { normalizeProfiles } from '../shared/agents.js';
import { fakeAdapter } from '../test-fixtures/fake-adapter.js';
import { tmpDir } from './helpers.js';

process.env.DEVSTORY_HOME = tmpDir('devstory-home-'); // worktrees and agents.json never touch the real home

const ID = ['-c', 'user.name=t', '-c', 'user.email=t@example.com'];

/** A git repo with a devstory plan. tickets: [id, { type, tier, dependsOn }] */
function project(tickets) {
  const root = tmpDir('devstory-run-');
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
    ...tickets.map(([id, o = {}]) => ({
      type: 'ticket.created',
      ticket: { id, title: `Ticket ${id}`, planId: 'P1', type: o.type || 'feature', tier: o.tier ?? null, dependsOn: o.dependsOn || [], acceptance: ['it works'] },
    }))
  );
  return { root, store };
}

const profiles = (list) => normalizeProfiles(list).profiles;
/** Every profile runs the fake agent; `mode(profile, ticket)` picks how it behaves. */
const fakes = (mode, env = {}) => (profile) => fakeAdapter({ cli: profile.cli, mode: (job) => mode(job.profile, job.ticket), env });

function collect() {
  const lines = [];
  return { lines, out: (l) => lines.push(l) };
}

test('run: a 3-ticket plan with one parallel layer is built, merged and completed', async () => {
  const { root, store } = project([['R-1'], ['R-2', { dependsOn: ['R-1'] }], ['R-3', { dependsOn: ['R-1'] }]]);
  let now = 0;
  let peak = 0;
  const launch = async (o) => {
    peak = Math.max(peak, ++now);
    try {
      return await runAgent(o);
    } finally {
      now--;
    }
  };
  const { lines, out } = collect();
  const r = await runBoard({
    root, out, launch, maxParallel: 2,
    profiles: profiles([{ id: 'opus', cli: 'claude', tier: 3, parallel: 2 }]),
    adapterFor: fakes(() => 'pass'),
  });

  const s = store.state();
  assert.deepEqual(['R-1', 'R-2', 'R-3'].map((id) => s.tickets[id].status), ['done', 'done', 'done'], lines.join('\n'));
  assert.equal(peak, 2, 'R-2 and R-3 ran at the same time once R-1 was merged');
  assert.deepEqual([r.merged, r.failed, r.open], [3, 0, 0]);
  for (const id of ['R-1', 'R-2', 'R-3']) assert.equal(fs.readFileSync(path.join(root, `fake-${id}.txt`), 'utf8'), `${id} was here\n`);
  assert.equal(git(['log', '--merges', '--format=%s'], root).out.split('\n').length, 3, 'one merge commit per ticket');
  assert.equal(git(['branch', '--list', 'devstory/*'], root).out, '', 'branches cleaned up');
  const t1 = s.tickets['R-1'];
  assert.deepEqual(t1.attempts.map((a) => [a.agent, a.outcome]), [['opus', 'passed']]);
  assert.equal(t1.attempts[0].usage.costUsd, 0.01, 'the attempt carries tokens and cost');
  assert.deepEqual(t1.completion.files, ['fake-R-1.txt'], 'files come from the merge commit');
  assert.match(lines.join('\n'), /▶ R-1 → opus: needs tier 2/);
  assert.match(lines.join('\n'), /Finished: 3 merged, 0 failed attempts, 0 blocked\. Every ticket is done\./);
});

test('run: a ticket failing twice is retried on a higher tier', async () => {
  const { store, root } = project([['R-1', { type: 'docs' }]]);
  const { lines, out } = collect();
  await runBoard({
    root, out,
    profiles: profiles([{ id: 'light', cli: 'gemini', tier: 1, cost: 'subscription' }, { id: 'strong', cli: 'claude', tier: 3 }]),
    adapterFor: fakes((p) => (p.id === 'light' ? 'fail' : 'pass')),
  });
  const t = store.state().tickets['R-1'];
  assert.deepEqual(t.attempts.map((a) => [a.agent, a.outcome]), [['light', 'failed'], ['light', 'failed'], ['strong', 'passed']], lines.join('\n'));
  assert.equal(t.status, 'done');
  assert.equal(t.attempts[0].reason, '2 tests still fail', 'the reason comes from the DEVSTORY_RESULT line');
  assert.match(lines.join('\n'), /▶ R-1 → strong: needs tier 2 \(escalated from tier 1 after 2 failed attempts\)/);
});

test('run: a merge conflict blocks the ticket and keeps its branch', async () => {
  const { store, root } = project([['R-1'], ['R-2']]);
  const { lines, out } = collect();
  const r = await runBoard({
    root, out, maxParallel: 2,
    profiles: profiles([{ id: 'opus', cli: 'claude', tier: 3, parallel: 2 }]),
    adapterFor: fakes(() => 'pass', { FAKE_AGENT_FILE: 'same.txt' }),
  });
  const s = store.state();
  const statuses = ['R-1', 'R-2'].map((id) => s.tickets[id].status).sort();
  assert.deepEqual(statuses, ['blocked', 'done'], lines.join('\n'));
  const blocked = ['R-1', 'R-2'].find((id) => s.tickets[id].status === 'blocked');
  assert.match(s.tickets[blocked].statusReason, /conflicts with main in same\.txt.*kept on devstory\/R-\d/);
  assert.equal(git(['rev-parse', '--verify', '--quiet', `devstory/${blocked}`], root).code, 0, 'the work is kept');
  assert.equal(git(['status', '--porcelain', '--untracked-files=no'], root).out, '', 'the main checkout is clean');
  assert.deepEqual(r.blockedTickets, [blocked]);
});

test('run: endless failures stop at the attempt limit; timeouts and crashes are recorded', async () => {
  const { store, root } = project([['R-1', { tier: 3 }], ['R-2', { tier: 3 }]]);
  const { lines, out } = collect();
  const r = await runBoard({
    root, out, maxAttempts: 2, timeoutMs: 600,
    profiles: profiles([{ id: 'opus', cli: 'claude', tier: 3 }]),
    adapterFor: fakes((p, t) => (t.id === 'R-1' ? 'crash' : 'hang')),
  });
  const s = store.state();
  assert.deepEqual(s.tickets['R-1'].attempts.map((a) => a.outcome), ['error', 'error'], lines.join('\n'));
  assert.match(s.tickets['R-1'].attempts[0].reason, /authentication required/);
  assert.deepEqual(s.tickets['R-2'].attempts.map((a) => a.outcome), ['timeout', 'timeout']);
  assert.deepEqual(['R-1', 'R-2'].map((id) => s.tickets[id].status), ['blocked', 'blocked']);
  assert.match(s.tickets['R-1'].statusReason, /failed 2 times/);
  assert.deepEqual(r.blockedTickets.sort(), ['R-1', 'R-2']);
});

test('run --dry-run prints who would get each ready ticket and why, and changes nothing', async () => {
  const { store, root } = project([['R-1', { type: 'docs' }], ['R-2', { type: 'foundation' }], ['R-3', { dependsOn: ['R-1'] }]]);
  const before = fs.readFileSync(path.join(store.dir, 'events.jsonl'), 'utf8');
  const { lines, out } = collect();
  const r = await runBoard({
    root, out, dryRun: true,
    profiles: profiles([{ id: 'flash', cli: 'gemini', tier: 1, cost: 'subscription' }, { id: 'opus', cli: 'claude', tier: 3 }]),
  });
  assert.deepEqual(Object.fromEntries(r.assignments.map((a) => [a.ticketId, a.agent])), { 'R-1': 'flash', 'R-2': 'opus' });
  assert.match(lines.join('\n'), /R-1 → flash: needs tier 1; flash is the cheapest tier that fits/);
  assert.match(lines.join('\n'), /R-2 → opus: needs tier 3; opus is the cheapest tier that fits/);
  assert.match(lines.join('\n'), /1 more waiting on dependencies: R-3\./);
  assert.equal(fs.readFileSync(path.join(store.dir, 'events.jsonl'), 'utf8'), before, 'nothing was written');
});

test('run: launched agents do not record a second attempt through their own tools', async () => {
  const { createTools } = await import('../server/tools.js');
  const { store } = project([['R-1']]);
  store.append({ type: 'ticket.started', ticketId: 'R-1', agent: 'opus', instance: 'opus:1' });
  const saved = { ...process.env };
  Object.assign(process.env, { DEVSTORY_AGENT: 'opus', DEVSTORY_TICKET: 'R-1' });
  try {
    const tools = createTools({ store, hub: { url: async () => null, ensure: async () => null }, autoOpen: false, opened: new Set() });
    const call = (name, args) => tools.find((t) => t.name === name).handler(args);
    const rep = await call('report_attempt', { id: 'R-1', reason: 'tests fail' });
    assert.match(rep.content[0].text, /devstory run launched you for R-1/);
    await call('complete_ticket', { id: 'R-1', summary: 's', narrative: 'n' });
    const t = store.state().tickets['R-1'];
    assert.deepEqual(t.attempts, [], 'the runner records the attempt, with usage');
    assert.equal(t.status, 'done');
    assert.match(t.notes.map((x) => x.text).join(), /Attempt failed: tests fail/);
  } finally {
    for (const k of ['DEVSTORY_AGENT', 'DEVSTORY_TICKET']) if (k in saved) process.env[k] = saved[k]; else delete process.env[k];
  }
});

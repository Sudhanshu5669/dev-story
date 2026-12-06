import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Store } from '../server/store.js';
import { runBoard } from '../server/run.js';
import { makeReviewer, pickReviewer } from '../server/review.js';
import { git } from '../server/worktrees.js';
import { normalizeProfiles } from '../shared/agents.js';
import { fakeAdapter } from '../test-fixtures/fake-adapter.js';
import { tmpDir } from './helpers.js';

process.env.DEVSTORY_HOME = tmpDir('devstory-home-');

function project() {
  const root = tmpDir('devstory-review-');
  git(['init', '-q', '-b', 'main'], root);
  git(['config', 'core.autocrlf', 'false'], root);
  fs.writeFileSync(path.join(root, 'README.md'), '# demo\n');
  fs.appendFileSync(path.join(root, '.git', 'info', 'exclude'), '.devstory/\n');
  git(['add', '-A'], root);
  git(['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'start'], root);
  const store = new Store(root);
  store.init();
  store.append(
    { type: 'project.init', name: 'demo', prefix: 'R' },
    { type: 'plan.created', plan: { id: 'P1', goal: 'g' } },
    { type: 'ticket.created', ticket: { id: 'R-1', title: 'Greet by name', planId: 'P1', type: 'feature', tier: 3, dependsOn: [], acceptance: ['greets by name'] } }
  );
  return { root, store };
}

const { profiles } = normalizeProfiles([
  { id: 'opus', cli: 'claude', tier: 3 },
  { id: 'codex', cli: 'codex', tier: 3 },
]);

/** Fake agents: `author` mode when writing, `reviewer` mode when the prompt is a review. Records every prompt. */
function fakes({ author = 'pass', reviewer = 'approve', reviewerEnv = {} }) {
  const prompts = [];
  const adapterFor = (profile) => {
    const base = fakeAdapter({ cli: profile.cli, mode: (job) => (job.prompt.startsWith('Review ticket') ? reviewer : author) });
    return {
      ...base,
      buildCommand(job) {
        prompts.push({ agent: job.profile.id, prompt: job.prompt });
        const c = base.buildCommand(job);
        return job.prompt.startsWith('Review ticket') ? { ...c, env: { ...c.env, ...reviewerEnv } } : c;
      },
    };
  };
  return { adapterFor, prompts };
}

async function run(root, store, f, extra = {}) {
  const lines = [];
  const out = (l) => lines.push(l);
  const review = makeReviewer({ root, store, profiles, adapterFor: f.adapterFor, out });
  const r = await runBoard({ root, profiles, out, review, adapterFor: f.adapterFor, ...extra });
  return { r, lines };
}

test('review: the reviewer is never from the author\'s vendor when another is configured', () => {
  const s = { tickets: {} };
  const t = { id: 'X-1', type: 'feature', tier: 3, failures: 0, attempts: [] };
  const all = normalizeProfiles([
    { id: 'opus', cli: 'claude', tier: 3 }, { id: 'sonnet', cli: 'claude', tier: 3 }, { id: 'codex', cli: 'codex', tier: 3 },
  ]).profiles;
  assert.equal(pickReviewer(s, t, all[0], all).agent.id, 'codex', 'sonnet is cheaper to list but the same vendor');
  assert.equal(pickReviewer(s, t, all[2], all).agent.vendor, 'anthropic');
  const lonely = pickReviewer(s, t, all[0], all.slice(0, 2));
  assert.equal(lonely.agent, null);
  assert.match(lonely.reason, /no agent from a vendor other than anthropic/);
});

test('review: approve lets the merge proceed and the verdict is in the ticket\'s notes', async () => {
  const { root, store } = project();
  const f = fakes({ reviewer: 'approve' });
  const { lines } = await run(root, store, f);
  const t = store.state().tickets['R-1'];
  assert.equal(t.status, 'done', lines.join('\n'));
  assert.ok(fs.existsSync(path.join(root, 'fake-R-1.txt')), 'merged');
  const [author, reviewer] = f.prompts.map((p) => p.agent);
  assert.notEqual(profiles.find((p) => p.id === author).vendor, profiles.find((p) => p.id === reviewer).vendor);
  assert.match(f.prompts[1].prompt, /fake-R-1\.txt/, 'the reviewer sees the diff');
  assert.match(t.notes.map((n) => n.text).join('\n'), new RegExp(`Reviewed by ${reviewer} \\(\\w+\\): approved`));
  assert.deepEqual(t.attempts.map((a) => a.outcome), ['passed'], 'a review is not an attempt');
});

test('review: reject records a rejected attempt for the author, reopens the ticket, and tells the next agent why', async () => {
  const { root, store } = project();
  const f = fakes({ reviewer: 'reject' });
  const { lines } = await run(root, store, f, { maxAttempts: 2 });
  const t = store.state().tickets['R-1'];
  assert.deepEqual(t.attempts.map((a) => a.outcome), ['rejected', 'rejected'], lines.join('\n'));
  assert.match(t.attempts[0].reason, /rejected it: no input validation on the name/);
  assert.match(t.notes.map((n) => n.text).join('\n'), /Review: \w+ \(\w+\) rejected it: no input validation/);
  assert.ok(!fs.existsSync(path.join(root, 'fake-R-1.txt')), 'nothing rejected was merged');
  assert.equal(t.status, 'blocked', 'after the attempt limit');
  const second = f.prompts.filter((p) => !p.prompt.startsWith('Review ticket'))[1];
  assert.match(second.prompt, /Earlier attempts at this ticket failed[\s\S]*\(rejected\): .*no input validation/, 'the retry knows the reviewer\'s reasons');
});

test('review: reviewer edits and commits are thrown away; no verdict means merge with a note', async () => {
  const { root, store } = project();
  // In "pass" mode the fake writes and commits a file, and answers DEVSTORY_RESULT instead of DEVSTORY_REVIEW.
  const f = fakes({ reviewer: 'pass', reviewerEnv: { FAKE_AGENT_FILE: 'reviewer-was-here.txt' } });
  const { lines } = await run(root, store, f);
  const t = store.state().tickets['R-1'];
  assert.equal(t.status, 'done', lines.join('\n'));
  assert.ok(fs.existsSync(path.join(root, 'fake-R-1.txt')));
  assert.ok(!fs.existsSync(path.join(root, 'reviewer-was-here.txt')), "the reviewer's commit never reached main");
  assert.match(lines.join('\n'), /discarded 1 file change\(s\) the reviewer made/);
  assert.match(t.notes.map((n) => n.text).join('\n'), /didn't give a verdict \(no DEVSTORY_REVIEW line in its answer\); merged without review/);
});

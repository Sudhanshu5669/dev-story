import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findCycle, topoOrder, depths } from '../shared/graph.js';
import { reduce, columnOf, buildOrder, nextUp, progress } from '../shared/reducer.js';
import { buildStory, storyToMarkdown } from '../shared/story.js';
import { lintPlan } from '../server/lint.js';
import { prefixFor } from '../server/store.js';

const ts = (n) => new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString();
const ticket = (id, extra = {}) => ({ type: 'ticket.created', ticket: { id, title: id, planId: 'P1', type: 'feature', dependsOn: [], acceptance: ['ok'], ...extra } });

function sample() {
  const evs = [
    { type: 'project.init', name: 'demo', prefix: 'D' },
    { type: 'plan.created', plan: { id: 'P1', goal: 'g', architecture: { modules: [{ name: 'core', responsibility: 'r' }] } } },
    ticket('D-1', { type: 'foundation' }),
    ticket('D-2', { type: 'interface', dependsOn: ['D-1'] }),
    ticket('D-3', { type: 'test', dependsOn: ['D-1'] }),
    ticket('D-4', { type: 'implementation', dependsOn: ['D-2'] }),
    { type: 'file.touched', path: 'stray.js', added: 3 },
    { type: 'ticket.started', ticketId: 'D-1' },
    { type: 'file.touched', path: 'a.js', added: 10, removed: 2, snippet: 'x' },
    { type: 'file.touched', path: 'a.js', added: 1, removed: 1 },
    { type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's', narrative: 'n', concepts: [{ name: 'Config', explanation: 'e' }] } },
    { type: 'ticket.started', ticketId: 'D-2' },
    { type: 'file.touched', path: 'b.js', added: 5 },
  ];
  return evs.map((e, i) => ({ ts: ts(i), ...e }));
}

test('graph: cycles, topological order with rank tie-breaks, depths', () => {
  const deps = { a: ['b'], b: ['c'], c: ['a'], d: [] };
  assert.deepEqual(findCycle(Object.keys(deps), (id) => deps[id]), ['a', 'b', 'c', 'a']);
  assert.equal(findCycle(['x', 'y'], (id) => (id === 'x' ? ['y'] : [])), null);

  const d2 = { test: ['base'], impl: ['base'], base: [], cfg: [] };
  const rank = { cfg: 0, base: 2, impl: 3, test: 5 };
  assert.deepEqual(topoOrder(Object.keys(d2), (id) => d2[id], (id) => rank[id]), ['cfg', 'base', 'impl', 'test']);
  const dep = depths(Object.keys(d2), (id) => d2[id]);
  assert.equal(dep.get('base'), 0);
  assert.equal(dep.get('test'), 1);
});

test('reducer: active-ticket attribution, columns, build order, progress', () => {
  const s = reduce(sample());
  assert.deepEqual(Object.keys(s.tickets['D-1'].files), ['a.js']);
  assert.equal(s.tickets['D-1'].files['a.js'].added, 11);
  assert.equal(s.tickets['D-1'].files['a.js'].touches, 2);
  assert.deepEqual(Object.keys(s.tickets['D-2'].files), ['b.js']);
  assert.deepEqual(Object.keys(s.untracked.files), ['stray.js']);

  assert.equal(columnOf(s, s.tickets['D-1']), 'done');
  assert.equal(columnOf(s, s.tickets['D-2']), 'in_progress');
  assert.equal(columnOf(s, s.tickets['D-3']), 'ready');
  assert.equal(columnOf(s, s.tickets['D-4']), 'backlog');
  assert.deepEqual(buildOrder(s), ['D-1', 'D-2', 'D-4', 'D-3']);
  assert.equal(nextUp(s).id, 'D-2');
  const p = progress(s);
  assert.equal(p.done, 1);
  assert.equal(p.total, 4);
  assert.equal(p.pct, 25);

  // time travel: replay only the first events
  const early = reduce(sample(), 8);
  assert.equal(early.tickets['D-1'].status, 'in_progress');
});

test('reducer: reopen and amend', () => {
  const evs = sample();
  evs.push({ ts: ts(50), type: 'ticket.status', ticketId: 'D-1', status: 'todo', reason: 'bug found' });
  evs.push({ ts: ts(51), type: 'ticket.completed', ticketId: 'D-1', completion: { summary: 's2', concepts: [{ name: 'Retry', explanation: 'r' }] } });
  evs.push({ ts: ts(52), type: 'ticket.completed', ticketId: 'D-1', completion: { verify: 'run it' } });
  const s = reduce(evs);
  const t = s.tickets['D-1'];
  assert.equal(t.reopened, 1);
  assert.equal(t.status, 'done');
  assert.equal(t.completion.summary, 's2');
  assert.equal(t.completion.verify, 'run it');
  assert.deepEqual(t.completion.concepts.map((c) => c.name), ['Config', 'Retry']);
});

test('story: steps follow build order and the glossary records where concepts appear', () => {
  const story = buildStory(reduce(sample()));
  assert.equal(story.chapters.length, 1);
  assert.deepEqual(story.chapters[0].steps.map((x) => x.ticket.id), ['D-1', 'D-2', 'D-4', 'D-3']);
  assert.equal(story.glossary[0].name, 'Config');
  assert.deepEqual(story.glossary[0].steps, [1]);
  const md = storyToMarkdown(story);
  assert.match(md, /# How demo was built/);
  assert.match(md, /### Step 1 · D-1/);
  assert.match(md, /`a\.js` \(\+11\/−3\)/);
});

test('lint: flags oversized tickets, missing contracts and module loops', () => {
  const s = reduce([{ type: 'project.init', name: 'x', prefix: 'X' }]);
  const t = (id, extra) => ({ id, title: id, type: 'feature', module: '', dependsOn: [], acceptance: ['a'], estimate: 'M', ...extra });
  const res = lintPlan({
    state: s,
    tickets: [
      t('X-1', { type: 'interface', module: 'tts' }),
      t('X-2', { type: 'implementation', module: 'tts' }),
      t('X-3', { module: 'a', dependsOn: ['X-4'], estimate: 'L' }),
      t('X-4', { module: 'b', dependsOn: ['X-5'] }),
      t('X-5', { module: 'a', acceptance: [] }),
    ],
  });
  assert.equal(res.errors.length, 0);
  const all = res.warnings.join('\n');
  assert.match(all, /X-2 implements part of “tts” but doesn't depend on its interface ticket X-1/);
  assert.match(all, /X-3 “X-3” is estimated L/);
  assert.match(all, /Modules depend on each other in a loop/);
  assert.match(all, /X-5 “X-5” has no acceptance criteria/);
  assert.match(all, /No test ticket/);
});

test('ticket prefixes', () => {
  assert.equal(prefixFor('voicebot'), 'VOI');
  assert.equal(prefixFor('Be a dev again'), 'BADA');
  assert.equal(prefixFor('my-crud-app'), 'MCA');
  assert.equal(prefixFor('42things'), 'T42');
});

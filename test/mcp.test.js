import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { mcpClient, tmpDir, TTS_PLAN, TTS_RESEARCH } from './helpers.js';

test('MCP server: full ticket lifecycle over stdio', async () => {
  const project = tmpDir();
  const home = tmpDir('devstory-home-');
  const c = mcpClient(project, home);
  try {
    const init = await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.equal(init.result.serverInfo.name, 'devstory');
    assert.match(init.result.instructions, /plan/);

    const unknownVersion = await c.request('initialize', { protocolVersion: '1999-01-01' });
    assert.equal(unknownVersion.result.protocolVersion, '2025-11-25');

    const list = await c.request('tools/list', {});
    const names = list.result.tools.map((t) => t.name);
    for (const n of ['research', 'learner_profile', 'plan', 'add_tickets', 'start_ticket', 'log', 'complete_ticket', 'update_ticket', 'status', 'open_board', 'claim_next', 'release_ticket', 'report_attempt']) {
      assert.ok(names.includes(n), `missing tool ${n}`);
    }

    const prompts = await c.request('prompts/list', {});
    assert.deepEqual(prompts.result.prompts.map((p) => p.name), ['plan', 'teach']);
    const teaching = await c.request('prompts/get', { name: 'teach', arguments: { step: '2' } });
    assert.match(teaching.result.messages[0].content.text, /Focus on 2[\s\S]*why it works[\s\S]*concrete inputs and outputs/);
    const missing = await c.request('nonexistent/method', {});
    assert.equal(missing.error.code, -32601);

    let r = await c.call('status');
    assert.match(r.text, /No devstory plan/);
    assert.equal(fs.existsSync(path.join(project, '.devstory')), false, 'status must not create a store');

    // A cyclic plan is rejected and nothing is written.
    r = await c.call('plan', {
      goal: 'cyclic',
      tickets: [
        { key: 'a', title: 'A', depends_on: ['b'] },
        { key: 'b', title: 'B', depends_on: ['a'] },
      ],
    });
    assert.equal(r.isError, true);
    assert.match(r.text, /cycle/i);
    assert.equal(fs.existsSync(path.join(project, '.devstory')), false);

    r = await c.call('plan', { goal: 'x', tickets: [{ key: 'a', title: 'A', depends_on: ['nope'] }] });
    assert.equal(r.isError, true);
    assert.match(r.text, /unknown "nope"/);

    // Planning needs research first, then a level for every skill in the stack.
    r = await c.call('plan', TTS_PLAN);
    assert.equal(r.isError, true);
    assert.match(r.text, /No research recorded/);
    assert.match(r.text, /hasn't rated Python, HTTP APIs/);
    assert.equal(fs.existsSync(path.join(project, '.devstory')), false);

    r = await c.call('research', { use_case: 'x', findings: [], recommendation: '' });
    assert.equal(r.isError, true);
    r = await c.call('research', TTS_RESEARCH);
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Recorded research R1: 2 findings, attached to the next plan/);
    assert.match(r.text, /1 finding has no source/);
    assert.match(r.text, /beginner, intermediate or advanced[\s\S]*- Python\n\s+- HTTP APIs/);

    r = await c.call('plan', TTS_PLAN);
    assert.equal(r.isError, true);
    assert.doesNotMatch(r.text, /No research recorded/);
    assert.match(r.text, /hasn't rated Python, HTTP APIs/);

    r = await c.call('learner_profile', { skills: [{ name: 'Python', level: 'wizard' }] });
    assert.equal(r.isError, true);
    r = await c.call('learner_profile', { skills: [{ name: 'Python', level: 'beginner' }, { name: 'HTTP APIs', level: 'adv', note: 'built several' }] });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Recorded: Python \(beginner\), HTTP APIs \(advanced\)/);
    assert.match(r.text, /primer/);
    assert.ok(fs.existsSync(path.join(home, 'learner.json')), 'levels are remembered for later projects');
    r = await c.call('learner_profile');
    assert.match(r.text, /Levels for this project:[\s\S]*HTTP APIs: advanced \(built several\)/);

    // A good plan.
    r = await c.call('plan', TTS_PLAN);
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /Plan P1 saved: 6 tickets/);
    const prefix = r.text.match(/ ([A-Z0-9]+)-1 \[/)[1];
    const id = (n) => `${prefix}-${n}`;
    // Foundations and contracts come before implementations in the build order.
    const orderLines = r.text.split('\n').filter((l) => /^\s+\d+\. /.test(l));
    assert.match(orderLines[0], /\[foundation\]/);
    assert.match(orderLines[1], /\[interface\]/);
    assert.match(r.text, new RegExp(`Next: start_ticket ${id(1)}`));
    assert.match(r.text, /Pacing: Python beginner, HTTP APIs advanced/);
    assert.match(r.text, /beginner in Python, but no primer ticket teaches it/);

    r = await c.call('start_ticket', { id: id(3) });
    assert.match(r.text, /dependencies are not done/);

    r = await c.call('start_ticket', { id: id(1).toLowerCase(), approach: 'parse env with a schema' });
    assert.equal(r.isError, false);
    assert.match(r.text, /missing keys fail fast/);
    assert.match(r.text, /Pace: beginner in Python\. Teach from zero/);
    assert.match(r.text, new RegExp(`You also have in progress: ${id(3)}`));

    r = await c.call('log', { kind: 'decision', text: 'Use a schema validator', alternatives: ['hand-rolled checks'] });
    assert.match(r.text, new RegExp(`decision on ${id(1)}`));

    r = await c.call('complete_ticket', {
      id: id(1),
      summary: 'Config loads and validates credentials',
      narrative: 'Short.',
      files: [path.join(project, 'src', 'config.py')],
    });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, /✓/);
    assert.match(r.text, /narrative is thin/);
    assert.match(r.text, /the theory behind it, and a worked example/);
    assert.match(r.text, /1 file/);

    r = await c.call('complete_ticket', {
      id: id(2),
      summary: 'Contract defined',
      narrative: 'We defined the contract every provider implements so the rest of the system never imports a vendor SDK directly. This is the heart of the ports-and-adapters design.',
      concepts: [{
        name: 'Abstract base class',
        explanation: 'A shared class that lists required methods.',
        theory: 'Python checks for missing methods when you create the object.',
        example: 'A fake with no stream method raises TypeError.',
      }],
      walkthrough: ['Create the fake provider.', 'Collect the pieces in the order they arrive.'],
      highlights: [{ file: 'src/tts/base.py', symbol: 'TTSProvider', explanation: 'the contract' }],
      exercise: { task: 'Add a FakeTTS that yields silence', success: 'A stream returns two silent pieces.', hints: ['subclass TTSProvider'] },
    });
    assert.match(r.text, /Unlocked/);
    assert.doesNotMatch(r.text, /narrative is thin/);
    assert.doesNotMatch(r.text, /Story tips/);

    r = await c.call('complete_ticket', {
      id: id(2),
      summary: 'Contract defined',
      narrative: '',
      walkthrough: ['Call stream on the fake provider.'],
    });
    assert.match(r.text, /Amended the record/);
    assert.doesNotMatch(r.text, /Story tips/);

    r = await c.call('update_ticket', { id: id(4), status: 'blocked' });
    assert.equal(r.isError, true);
    r = await c.call('update_ticket', { id: id(4), status: 'blocked', reason: 'Waiting for an Azure key' });
    assert.match(r.text, /status: blocked/);

    r = await c.call('update_ticket', { id: id(1), depends_on: [id(6)] });
    assert.equal(r.isError, true);
    assert.match(r.text, /cycle/);

    r = await c.call('add_tickets', {
      reason: 'ElevenLabs returns MP3; the bot needs PCM',
      tickets: [{ title: 'Add MP3 to PCM transcoder', type: 'implementation', module: 'tts', depends_on: [id(2)], acceptance: ['16k PCM out'] }],
    });
    assert.equal(r.isError, false, r.text);
    assert.match(r.text, new RegExp(`${id(7)} \\[implementation\\]`));

    r = await c.call('status');
    assert.match(r.text, /P1 “Write a voicebot TTS adapter/);
    assert.match(r.text, /Blocked:[\s\S]*Waiting for an Azure key/);
    assert.match(r.text, /Recently done/);

    r = await c.call('status', { ticket_id: id(1) });
    assert.match(r.text, /src\/config\.py/);
    assert.match(r.text, /\[decision\] Use a schema validator/);

    const story = fs.readFileSync(path.join(project, '.devstory', 'STORY.md'), 'utf8');
    assert.match(story, /## Your levels[\s\S]*\| Python \| Beginner \|/);
    assert.match(story, /## Chapter 1/);
    assert.match(story, /### Research: how this kind of system is built[\s\S]*<https:\/\/elevenlabs\.io\/docs>[\s\S]*ports & adapters: \*\*chosen\*\*/);
    assert.match(story, /paced for beginner \(teach from zero\)/);
    assert.match(story, /Step 1 · Load provider credentials/);
    assert.match(story, /Try it yourself/);
    assert.match(story, /\*\*How it works\*\*[\s\S]*Python checks for missing methods/);
    assert.match(story, /\*\*Worked example\*\*[\s\S]*A fake with no stream method raises TypeError/);
    assert.match(story, /Follow the code\n\n1\. Call stream on the fake provider\./);
    assert.doesNotMatch(story, /Collect the pieces in the order they arrive/);
    assert.match(story, /You’re done when:\*\* A stream returns two silent pieces/);

    const events = fs.readFileSync(path.join(project, '.devstory', 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(events[0].type, 'project.init');
    assert.ok(events.every((e) => e.id && e.ts && e.v === 1));
  } finally {
    await c.close();
  }
});

test('MCP server: parallel tool calls never allocate the same ticket id', async () => {
  const project = tmpDir();
  const home = tmpDir('devstory-home-');
  const c = mcpClient(project, home);
  try {
    await c.request('initialize', { protocolVersion: '2025-06-18' });
    const planned = await c.call('plan', { goal: 'g', research_skipped: 'test fixture', tickets: [{ title: 'first', acceptance: ['x'] }] });
    assert.equal(planned.isError, false, planned.text);
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => c.call('add_tickets', { reason: 'parallel', tickets: [{ title: `extra ${i}`, acceptance: ['x'] }] }))
    );
    assert.ok(results.every((r) => !r.isError));
    const created = fs.readFileSync(path.join(project, '.devstory', 'events.jsonl'), 'utf8')
      .trim().split('\n').map(JSON.parse).filter((e) => e.type === 'ticket.created').map((e) => e.ticket.id);
    assert.equal(new Set(created).size, created.length);
    assert.equal(created.length, 6);
  } finally {
    await c.close();
  }
});

#!/usr/bin/env node
// A stand-in for an agent CLI in tests: no model, no network, no cost. It reads the prompt on
// stdin and behaves according to FAKE_AGENT_MODE, printing JSON shaped like `claude -p --output-format json`.
//   pass     write FAKE_AGENT_FILE (default fake-<ticket>.txt) in the cwd, commit it, report passed
//   fail     report failed with a reason
//   hang     never exit (the runner's timeout must kill it)
//   crash    exit 3 with a message on stderr, no JSON
//   approve / reject   answer a review prompt
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

let prompt = '';
for await (const chunk of process.stdin) prompt += chunk;
const mode = process.env.FAKE_AGENT_MODE || 'pass';
const ticket = (prompt.match(/ticket (?:is )?([A-Z][A-Z0-9]*-\d+)/i) || [])[1] || process.env.DEVSTORY_TICKET || 'T-0';
const usage = { input_tokens: 1000 + prompt.length, output_tokens: 200 };
const reply = (result, extra = {}) => process.stdout.write(JSON.stringify({ type: 'result', result, usage, total_cost_usd: 0.01, ...extra }) + '\n');

if (process.env.FAKE_AGENT_LOG) {
  fs.appendFileSync(process.env.FAKE_AGENT_LOG, JSON.stringify({ mode, ticket, cwd: process.cwd(), agent: process.env.DEVSTORY_AGENT, root: process.env.DEVSTORY_ROOT, args: process.argv.slice(2) }) + '\n');
}

switch (mode) {
  case 'pass': {
    const file = process.env.FAKE_AGENT_FILE || `fake-${ticket}.txt`;
    fs.writeFileSync(path.join(process.cwd(), file), `${ticket} was here\n`);
    try {
      execFileSync('git', ['add', file], { stdio: 'ignore' });
      execFileSync('git', ['-c', 'user.name=fake', '-c', 'user.email=fake@example.com', 'commit', '-qm', `${ticket}: fake work`], { stdio: 'ignore' });
    } catch {
      /* not a git folder: fine for adapter-only tests */
    }
    reply(`Did ${ticket}.\nDEVSTORY_RESULT: passed`);
    break;
  }
  case 'fail':
    reply(`Tried ${ticket}.\nDEVSTORY_RESULT: failed 2 tests still fail`);
    break;
  case 'hang': {
    // Like a real agent, start a child of its own (a test runner, an MCP server) so the runner
    // has to kill the whole tree. Its pid goes to FAKE_AGENT_PID_FILE for the test to check.
    if (process.env.FAKE_AGENT_PID_FILE) {
      const { spawn } = await import('node:child_process');
      const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
      fs.writeFileSync(process.env.FAKE_AGENT_PID_FILE, String(grandchild.pid));
    }
    setInterval(() => {}, 1000);
    break;
  }
  case 'crash':
    process.stderr.write('fake agent: authentication required\n');
    process.exit(3);
    break;
  case 'approve':
    reply('Looks right.\nDEVSTORY_REVIEW: approve');
    break;
  case 'reject':
    reply('Missing input validation.\nDEVSTORY_REVIEW: reject no input validation on the name');
    break;
  default:
    reply(`unknown mode ${mode}`);
}

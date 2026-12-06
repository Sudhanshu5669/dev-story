// Shared behaviour of the fake `claude` and `codex` programs used by test/e2e.test.js.
// They read the prompt on stdin, do the ticket's "work" in the current folder (write a file,
// commit it), and print output in the real CLI's shape. No model, no network, no cost.
// Settings are per CLI (<CLI> = CLAUDE or CODEX), so one test can script each vendor differently:
//   FAKE_FAIL_<CLI>         ticket ids this CLI fails (it still exits 0, like a real agent)
//   FAKE_REJECT_ONCE_<CLI>  ticket ids this CLI rejects the first time it reviews them
//   FAKE_STATE              folder for "already rejected once" markers
//   FAKE_CLI_LOG            append one JSON line per call: { cli, ticket, review, agent, cwd, args }
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export async function act(cli) {
  let prompt = '';
  for await (const chunk of process.stdin) prompt += chunk;
  const review = prompt.startsWith('Review ticket');
  const ticket = (prompt.match(/(?:Review ticket|Your ticket is) ([A-Z][A-Z0-9]*-\d+)/) || [])[1] || 'UNKNOWN';
  const list = (name) => String(process.env[`${name}_${cli.toUpperCase()}`] || '').split(',').filter(Boolean);
  if (process.env.FAKE_CLI_LOG) {
    fs.appendFileSync(process.env.FAKE_CLI_LOG, JSON.stringify({ cli, ticket, review, agent: process.env.DEVSTORY_AGENT, cwd: process.cwd(), args: process.argv.slice(2) }) + '\n');
  }
  if (review) {
    const marker = path.join(process.env.FAKE_STATE || process.cwd(), `rejected-${ticket}-by-${cli}`);
    if (list('FAKE_REJECT_ONCE').includes(ticket) && !fs.existsSync(marker)) {
      fs.writeFileSync(marker, '');
      return `Found a problem.\nDEVSTORY_REVIEW: reject ${cli} found no test for ${ticket}`;
    }
    return 'Looks correct.\nDEVSTORY_REVIEW: approve';
  }
  if (list('FAKE_FAIL').includes(ticket)) return `Could not finish ${ticket}.\nDEVSTORY_RESULT: failed ${cli} could not make the tests pass`;
  const file = `${ticket.toLowerCase()}-by-${cli}.txt`;
  fs.writeFileSync(path.join(process.cwd(), file), `${ticket} built by ${cli}\n`);
  execFileSync('git', ['add', file], { stdio: 'ignore' });
  execFileSync('git', ['-c', `user.name=${cli}`, '-c', 'user.email=fake@example.com', 'commit', '-qm', `${ticket}: work by ${cli}`], { stdio: 'ignore' });
  return `Built ${ticket} in ${file}.\nDEVSTORY_RESULT: passed`;
}

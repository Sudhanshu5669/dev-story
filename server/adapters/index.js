// The contract between devstory's launcher and an agent CLI. Every CLI differs in flags and
// output, so the runner only ever talks to this shape:
//
//   adapter = {
//     cli: 'claude',               // matches profile.cli
//     vendor: 'anthropic',
//     experimental?: true,         // known to misbehave headless (agy)
//     timeoutMs?: 600000,          // overrides the runner's default timeout (short for flaky CLIs)
//     buildCommand(job) -> {
//       cmd,                       // program name; the runner resolves it on PATH (and npm .cmd shims on Windows)
//       args,                      // array, never a shell string: run with shell: false
//       stdin,                     // the prompt, sent on stdin so it never travels as an argument
//       env?,                      // extra environment for the agent
//     },
//     parseResult({ stdout, stderr, code, timedOut }) -> {
//       ok,                        // the CLI ran to completion (not: the ticket is done; the runner checks that)
//       summary,                   // the agent's final message, trimmed
//       usage: { inputTokens, outputTokens, costUsd? },  // costUsd only when the CLI reports dollars
//       error?,                    // why it failed, in a sentence
//     },
//   }
//
//   job = { ticket, prompt, cwd (the ticket's worktree), profile, allowedCommands }
//
// Permissions default to safe: the agent may edit files inside its worktree and run an
// allowlist of commands. Running without approval prompts is opt-in per profile (skipApprovals).

export const DEFAULT_ALLOWED_COMMANDS = ['git status', 'git diff', 'git add', 'git commit', 'npm test', 'npm run', 'node', 'npx', 'pnpm', 'yarn', 'python', 'pytest'];

const REQUIRED = ['cli', 'vendor', 'buildCommand', 'parseResult'];
const registry = new Map();

export function validateAdapter(a) {
  const missing = REQUIRED.filter((k) => !a || a[k] == null);
  if (missing.length) return [`adapter is missing ${missing.join(', ')}`];
  const errors = [];
  if (typeof a.buildCommand !== 'function') errors.push('buildCommand must be a function');
  if (typeof a.parseResult !== 'function') errors.push('parseResult must be a function');
  return errors;
}

export function registerAdapter(a) {
  const errors = validateAdapter(a);
  if (errors.length) throw new Error(`Can't register adapter ${a?.cli || '?'}: ${errors.join('; ')}`);
  registry.set(a.cli, a);
  return a;
}

export function adapterFor(profile) {
  return (profile?.cli && registry.get(profile.cli)) || null;
}

export function adapters() {
  return [...registry.values()];
}

/** Check a built command before running it: the runner refuses anything that would need a shell. */
export function checkCommand(c) {
  const errors = [];
  if (!c || typeof c.cmd !== 'string' || !c.cmd) errors.push('cmd must be a program name');
  if (!Array.isArray(c?.args) || c.args.some((x) => typeof x !== 'string')) errors.push('args must be an array of strings');
  if (c?.stdin != null && typeof c.stdin !== 'string') errors.push('stdin must be a string');
  return errors;
}

export const emptyUsage = () => ({ inputTokens: 0, outputTokens: 0 });

/** Numbers from CLI output: anything that isn't a finite, non-negative number counts as 0. */
export const n = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

/**
 * The instructions every launched agent gets, whatever its CLI. It works in its own worktree,
 * reports through devstory's tools, and must be honest about failure.
 */
export function ticketPrompt(t, { planGoal = '', reviewOf = null } = {}) {
  if (reviewOf) return reviewPrompt(t, reviewOf);
  const lines = [
    `You are one of several coding agents working on a shared plan${planGoal ? `: "${planGoal}"` : ''}.`,
    `Your ticket is ${t.id}: ${t.title}`,
    t.description ? `Why it matters: ${t.description}` : '',
    t.acceptance?.length ? `It is done when:\n${t.acceptance.map((a) => `- ${a}`).join('\n')}` : '',
    earlierAttempts(t),
    '',
    'Rules:',
    '- You are in a git worktree made for this ticket. Change only what the ticket needs, and commit your work on the current branch before you finish.',
    `- Use the devstory MCP tools if you have them: start_ticket ${t.id} first, log decisions and problems, then complete_ticket ${t.id} with the lesson.`,
    `- If you cannot meet every acceptance criterion, call report_attempt with the specific reason instead of completing. A false "done" costs more than an honest failure: the ticket goes to a stronger agent.`,
    '- Run the tests that cover your change before finishing.',
    '- End your final message with one line: DEVSTORY_RESULT: passed  (or  DEVSTORY_RESULT: failed <reason>).',
  ];
  return lines.filter((l) => l !== '').join('\n').replace('\nRules:', '\n\nRules:');
}

/** Why earlier attempts failed, so the next agent doesn't repeat the same mistake. */
function earlierAttempts(t) {
  const failed = (t.attempts || []).filter((a) => a.outcome !== 'passed' && a.reason).slice(-4);
  if (!failed.length) return '';
  return `Earlier attempts at this ticket failed. Avoid the same problems:\n${failed.map((a) => `- ${a.agent || 'an agent'} (${a.outcome}): ${a.reason}`).join('\n')}`;
}

function reviewPrompt(t, { author, diffSummary = '' }) {
  return [
    `Review ticket ${t.id}: ${t.title}, written by another agent (${author}). Do not change any files.`,
    t.acceptance?.length ? `It must meet:\n${t.acceptance.map((a) => `- ${a}`).join('\n')}` : '',
    diffSummary ? `Changes on this branch (git diff against its base):\n${diffSummary}` : 'Inspect the changes with git diff against the branch it started from.',
    'Check correctness, the acceptance criteria, tests, and anything unsafe. Minor style issues are not a reason to reject.',
    'End your final message with one line: DEVSTORY_REVIEW: approve  or  DEVSTORY_REVIEW: reject <the specific problems>.',
  ].filter(Boolean).join('\n\n');
}

/** Read the result line the prompt asks for. Null when the agent didn't write one. */
export function resultLine(text = '') {
  const m = String(text).match(/DEVSTORY_RESULT:\s*(passed|failed)\b[ \t]*(.*)$/im);
  return m ? { passed: m[1].toLowerCase() === 'passed', reason: m[2].trim() } : null;
}

export function reviewLine(text = '') {
  const m = String(text).match(/DEVSTORY_REVIEW:\s*(approve|reject)\b[ \t]*(.*)$/im);
  return m ? { approved: m[1].toLowerCase() === 'approve', reason: m[2].trim() } : null;
}

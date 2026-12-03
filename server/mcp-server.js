// Entry point for the MCP server: one per agent session, rooted at the session's project.

import { serveStdio } from './mcp.js';
import { createTools, listPlaybooks } from './tools.js';
import { Store } from './store.js';
import { HubLink } from './hub-client.js';
import { VERSION, resolveRoot } from './paths.js';

export const INSTRUCTIONS = `devstory turns your work into tickets on a live board the user watches, and the tickets into a step-by-step story of how the project was built, so the user can learn from it.

For any task that needs more than ~2 steps of code changes:
1. Design before coding. Optionally read get_playbook for the closest kind of system, then call plan with modules (one responsibility each) and small tickets in dependency order: foundations, then contracts and interfaces, then implementations, then integration, then tests.
2. Work one ticket at a time in build order: start_ticket, do the work, log notable decisions and problems, then complete_ticket. Teach from first principles with plain-language definitions, theory, worked examples, a trace through the actual code, an expected verification result, and an exercise with a success check.
3. If you discover new work, call add_tickets with the reason. If the scope changes, use update_ticket. If you lose track (a new session, or after context compaction), call status.
4. After planning, share the board URL with the user.

Skip devstory for questions, explanations, reviews and one-line fixes.`;

const PROMPTS = [
  {
    name: 'plan',
    description: 'Plan and build a task with devstory: design, tickets, then step-by-step execution',
    arguments: [{ name: 'task', description: 'What to build', required: true }],
    render: ({ task }) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text:
            `Use devstory for this task: ${task}\n\n` +
            `First pick the closest playbook (${listPlaybooks().map((p) => p.name).join(', ')}) with get_playbook, design the modules, ` +
            'and call plan. Then work through the tickets in build order with start_ticket, log and complete_ticket. Share the board URL with me.',
        },
      },
    ],
  },
  {
    name: 'teach',
    description: 'Walk me through how this project was built, step by step',
    arguments: [{ name: 'step', description: 'Optional step number or ticket id to focus on', required: false }],
    render: ({ step }) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text:
            'Read .devstory/STORY.md and teach me how to build the project myself. Assume I know basic programming syntax and am new to this project and its design patterns. ' +
            (step
              ? `Focus on ${step}. `
              : 'Start with a plain-language picture of the system, then teach one step at a time. ') +
            'Start with the problem this step solves. Define technical terms and expand acronyms at first use. Explain how each key idea works, why it works, and where it helps or falls short. ' +
            'Give a tiny example with concrete inputs and outputs, then read the actual files and trace the example through the relevant code. Expand sparse notes using the code and identify hypothetical examples as such. ' +
            'End with one exercise and a clear success check. Wait for my attempt or questions before moving on.',
        },
      },
    ],
  },
];

export function runMcpServer() {
  // stdout is the protocol channel; anything else must go to stderr.
  console.log = console.error;
  console.info = console.error;

  const start = process.env.DEVSTORY_ROOT || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const store = new Store(resolveRoot(start));
  const hub = new HubLink(store, { disabled: process.env.DEVSTORY_NO_HUB === '1' });
  const ctx = { store, hub, autoOpen: process.env.DEVSTORY_AUTO_OPEN !== '0', opened: new Set() };

  hub.warmup();
  serveStdio({ name: 'devstory', version: VERSION, instructions: INSTRUCTIONS, tools: createTools(ctx), prompts: PROMPTS });
}

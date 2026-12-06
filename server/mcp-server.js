// Entry point for the MCP server: one per agent session, rooted at the session's project.

import { serveStdio } from './mcp.js';
import { createTools } from './tools.js';
import { Store } from './store.js';
import { HubLink } from './hub-client.js';
import { VERSION, resolveRoot } from './paths.js';
import { resolveAgent } from './identity.js';

export const INSTRUCTIONS = `devstory turns your work into a course the user can learn from. Every multi-step task becomes tickets on a live board the user watches, and every finished ticket becomes a lesson in a step-by-step build story, paced to the user's skill level.

For any task that needs more than ~2 steps of code changes:
1. Understand the goal. Ask about requirements that change the design (users, scale, storage, auth, budget, deployment).
2. Research before designing: look up how this specific kind of system is built well (web search, official docs, write-ups from teams running similar systems, open-source projects of the same shape, the existing codebase). Don't plan from generic patterns in memory. Record findings, sources, the options you weighed and your recommendation with the research tool.
3. Ask the user, in one short message, whether they are a beginner, intermediate or advanced in each technology and skill the project will use. Record the answers with learner_profile. Never guess.
4. Plan: modules with one responsibility each and small tickets in build order (primer lessons for beginner skills, then foundations, contracts, implementations, integration, tests). Tag each ticket with the skills it exercises. plan is rejected until research is recorded and every skill has a level.
5. Work one ticket at a time: start_ticket (it tells you how deep to teach), build, verify, log decisions and problems, then complete_ticket with a lesson written at the learner's level.
6. New work mid-flight: add_tickets with the reason. Lost track (new session, compaction): status. After planning, share the board URL.

Skip devstory for questions, explanations, reviews and one-line fixes.`;

const PROMPTS = [
  {
    name: 'plan',
    description: 'Build something with devstory: research the design, ask your level in each technology, then plan and build step by step',
    arguments: [{ name: 'task', description: 'What to build', required: true }],
    render: ({ task }) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text:
            `Use devstory for this task: ${task}\n\n` +
            'First research how this kind of system is built well for this specific use case and record it with the research tool. ' +
            'Then ask me whether I am a beginner, intermediate or advanced in each technology the project will use, and record my answers with learner_profile. ' +
            'Then call plan (with primer lessons for anything I am new to) and work through the tickets in build order with start_ticket, log and complete_ticket, teaching at my level. Share the board URL with me.',
        },
      },
    ],
  },
  {
    name: 'teach',
    description: 'Walk me through how this project was built, step by step, at my level',
    arguments: [{ name: 'step', description: 'Optional step number or ticket id to focus on', required: false }],
    render: ({ step }) => [
      {
        role: 'user',
        content: {
          type: 'text',
          text:
            'Read .devstory/STORY.md and teach me how to build the project myself. Its "Your levels" section says how comfortable I am with each technology: ' +
            'go slowly and define everything for skills where I am a beginner, focus on the why for intermediate ones, and stick to trade-offs and edge cases where I am advanced. ' +
            (step
              ? `Focus on ${step}. `
              : 'Start with the research and a plain-language picture of the system, then teach one step at a time. ') +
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
  const ctx = { store, hub, autoOpen: process.env.DEVSTORY_AUTO_OPEN !== '0', opened: new Set(), agent: resolveAgent() };

  hub.warmup();
  serveStdio({
    name: 'devstory',
    version: VERSION,
    instructions: INSTRUCTIONS,
    tools: createTools(ctx),
    prompts: PROMPTS,
    onInitialize: (params) => {
      ctx.agent = resolveAgent({ clientInfo: params?.clientInfo });
    },
  });
}

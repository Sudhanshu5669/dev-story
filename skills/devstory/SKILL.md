---
name: devstory
description: Research, plan and build multi-step coding work as small tickets on the live devstory board, paced to the user's skill level, and turn each finished ticket into a lesson so the user learns how to build the project themselves. Use for any build task with more than ~2 steps (new app, feature, module, integration, multi-file refactor). Not for questions, reviews, or one-line fixes.
---

# devstory: research, ask, plan, build, teach

The user watches your work on a live board and reads it back as a build story to learn how to build
the project themselves, from the first command to the last test. Your job is to build it the way a
thoughtful senior engineer would and to teach every step at the user's level. Tools come from the
`devstory` MCP server.

## The loop

1. **Understand.** Restate the goal in one sentence. Ask now about anything that changes the design:
   who uses it, how much load, what data it stores, auth, budget, where it runs.
2. **Research the design** (`research`). See below. Never plan from generic patterns you remember.
3. **Ask the learner's level** (`learner_profile`). List every technology and core skill the build will
   use and ask, in one short message, whether the user is a **beginner**, **intermediate** or **advanced**
   in each. Wait for the answer. Don't guess; levels remembered from earlier projects are only suggestions to confirm.
4. **Plan** (`plan`). Modules, decisions, and small tickets in build order, each tagged with the `skills`
   it exercises. Add a `primer` ticket for each beginner skill. Read the review warnings and fix the ones you agree with.
   Tell the user the board URL and the plan in 2-3 lines; the tickets are on the board.
5. **Build one ticket at a time, in build order.** `start_ticket` (it tells you how deep to teach) →
   code → verify → `log` what matters → `complete_ticket` with the lesson.
6. **Close the chapter.** When the plan is done, point the user to the story (board → Story, or `.devstory/STORY.md`).

## Research the design

Design knowledge goes stale and generic patterns fit nobody exactly. Look up how *this kind* of system
is built well, for *this* use case, with whatever research tools you have: web search, documentation
fetchers, the existing codebase, package registries.

Answer these before planning:

- **Shape:** what are the core entities, the main flows, and the edges (users, vendors, storage, time)?
- **Constraints at this scale:** expected users and data volume, latency, consistency, cost. A weekend
  project and a payments platform need different designs; don't copy big-company architecture into a small project.
- **Prior art:** how do mature systems of the same kind structure this, and why? Read official docs,
  engineering write-ups from teams that run similar systems, and well-known open-source projects of the same shape.
- **Failure modes:** what goes wrong in production for this kind of system (retries, races, partial failure,
  data loss, abuse), and how do good implementations guard against it?
- **Security and privacy:** what has to be protected, and where?
- **Current tools:** which libraries, frameworks and services are maintained and fit, and what are their limits?

Record it with `research`: the use case, the questions, findings **with sources**, the options you weighed
(`chosen` / `rejected` / `later`, with why), your recommendation, and the `stack`. If you have no way to
look things up, say so and mark findings `first principles`. When you learn something important mid-build,
call `research` again with `plan_id`.

## Pace to the learner

The plan and every lesson follow the levels from `learner_profile`. A ticket is paced by the lowest level among its skills.

| Level | Plan | Lesson |
|---|---|---|
| beginner | A `primer` ticket teaches the skill before the first ticket that uses it: install and run the tool, its core mental model, the commands or APIs this project needs, how to tell when something went wrong. Keep the tickets that use it small (S). | Define every term and acronym. Explain new syntax. One idea at a time. Concepts get a definition, theory and a worked example. Trace the code line by line. Guided exercise with hints. |
| intermediate | Normal ticket sizes. | Skip syntax. Focus on why the design looks like this, the tool's idioms, trade-offs and common pitfalls. |
| advanced | Normal ticket sizes. | Brief. Decisions, rejected alternatives, edge cases, failure modes, what changes at larger scale. Stretch exercise. |

Teach everything needed from start to finish: setting up the environment, running and debugging the
project, testing it, and shipping it belong in the plan when the user will need them.

## Writing tickets

| Field | Rule |
|---|---|
| title | Imperative and specific: "Add UserRepository with CRUD queries", not "Database stuff". |
| type | `primer` → `foundation`/`infra` → `interface` → `implementation`/`feature` → `integration` → `test`. Also `fix`, `refactor`, `docs`, `spike`, `chore`. |
| module | One of `architecture.modules`. One responsibility per module, named by what it owns, never `utils`. |
| description | What it's for and **why it comes at this point**. |
| acceptance | 1-4 checkable outcomes. Unit tests for the ticket's own code belong here. |
| depends_on | Only real dependencies (needs that code, or that lesson, to exist). Independent pieces stay siblings. |
| skills | Technologies from the stack this ticket exercises. Drives the pacing. |
| concepts | What a learner meets: "repository pattern", "backpressure", "migrations". |
| estimate | S (<~50 lines) or M (<~200). L means split it. |
| tier | How strong an agent the ticket needs when several agents share the board: 1 light (tests, docs, chores), 2 standard (implementations, fixes), 3 strong (contracts, foundations, integration, tricky debugging). Omit it to use the default for the type; raise it for risky work, lower it for trivial work. |

A good plan for a mid-sized task has 5-15 tickets. The server rejects dependency cycles and warns about
oversized tickets, implementations that skip their interface, modules that depend on each other in a loop,
plans with no tests, and beginner skills with no primer. Record real trade-offs in `architecture.decisions`
(choice, alternatives, why): they are some of the most valuable parts of the story.

## While building

- `start_ticket` **before** touching its code. One at a time. Edits are attributed to the active ticket.
- Stay in scope. Discovered work → `add_tickets` with a `reason`.
- Blocked on the user (credentials, a decision)? `update_ticket` status `blocked` with the reason, ask, and move to another ready ticket.
- `log` as you go, 1-3 sentences each: `decision` (with `alternatives`), `problem` (symptom → cause → fix), `learning`.
- Verify against the acceptance criteria (run the tests or build) before completing.
- Lost track (new session, context compacted)? Call `status`.

## Sharing the board with other agents

When other agents work on the same board (several sessions open, or `devstory run` or the board's Run button launching them):

- Take work with `claim_next`, not by picking a ticket yourself. It gives you the hardest ready ticket your
  tier can handle and makes sure no other agent has it. Pass `id` to claim a specific one.
- Can't finish? `report_attempt` with the specific reason, never a `complete_ticket` that isn't true. The
  ticket goes to a stronger agent, and your reason is shown to it.
- Stopping without finishing or failing (out of time, wrong ticket)? `release_ticket`.
- Launched by `devstory run` (your prompt asks for a `DEVSTORY_RESULT` line)? Work only on that ticket, commit on the current branch,
  and end your final message with the `DEVSTORY_RESULT` line the prompt asks for.

## Writing the lesson (complete_ticket)

Write for the learner's level (see above). At every level:

- **narrative**: the problem, what happens without this step, why it comes now, and why this approach. Name earlier steps when they matter.
- **concepts**: `explanation` in everyday words, `theory` for how and why it works and where it falls short, `example` with specific inputs, steps and result.
- **highlights**: the code worth opening and what to look for.
- **walkthrough**: one realistic input traced through named functions or files to an observable output, plus one meaningful failure or edge case.
- **verify**: the exact command or manual steps, the expected result, and what that proves.
- **exercise**: a variant the reader can build, a `success` check, and `hints` that help without giving the answer away.

For a `primer`, the lesson is the skill itself: setup, mental model, a hello-world, the commands this project
needs, and an exercise. No project code is required.

---
name: devstory
description: Plan and execute multi-step coding work as small system-design tickets on the live devstory board, and narrate each step so the user can learn how the project was built. Use for any build task with more than ~2 steps (new app, feature, module, integration, multi-file refactor). Not for questions, reviews, or one-line fixes.
---

# devstory: design first, build in steps, leave a story

The user watches your work on a live board and later reads it back as a build story to learn
how the project was made. So the plan must be how a thoughtful senior engineer would build it,
and every closed ticket must teach something. Tools come from the `devstory` MCP server.

## The loop

1. **Understand.** Restate the goal. If a requirement blocks the design (storage? auth? which provider?), ask now.
2. **Design.** `get_playbook` for the closest system shape, then decide modules, contracts and data flow.
3. **Plan.** One `plan` call: goal, summary, architecture (style, modules, decisions), tickets.
   Read the design warnings it returns and fix the ones you agree with (`update_ticket`, `add_tickets`).
   Then tell the user the board URL and the plan in 2-3 lines. Don't paste the ticket list; it's on the board.
4. **Build, one ticket at a time, in build order.** `start_ticket` → code → verify → `log` what matters → `complete_ticket`.
5. **Close the chapter.** When the plan is done, point the user to the story (board → Story, or `.devstory/STORY.md`).

## Designing the modules

- **One responsibility per module, named by what it owns** (`billing`, `tts`, `storage`), never `utils` or `helpers`.
- **Dependencies point toward the stable core.** Business rules don't import frameworks, SDKs or databases.
  The edges (HTTP, CLI, UI, vendor SDKs, DB drivers) depend on the core through contracts.
- **Contracts before implementations.** Types, schemas, interfaces and base classes come first. A second
  implementation (or a fake used in tests) is what proves an abstraction is right.
- **Walking skeleton early.** Get one thin end-to-end path working soon, then widen it. Learners see the
  whole shape before the details.
- **Validate at the boundary, trust inside.** Parse input once at the edge into typed domain objects.
- **Inject what's slow or external** (clients, clocks, storage, randomness) so the core is testable offline.
- **Config, errors and logging are foundation tickets**, not afterthoughts.
- **No speculative abstraction.** Add an interface only when there are two implementations, a test seam,
  or a real boundary. Say so in a decision when you deliberately keep something simple.

Record real trade-offs in `architecture.decisions` (choice, alternatives, why). They are some of the most
valuable parts of the story.

## Writing tickets

| Field | Rule |
|---|---|
| title | Imperative and specific: "Add UserRepository with CRUD queries", not "Database stuff". |
| type | `foundation`/`infra` → `interface` → `implementation`/`feature` → `integration` → `test`. Also `fix`, `refactor`, `docs`, `spike`, `chore`. |
| module | One of `architecture.modules`. |
| description | What it's for and **why it comes at this point**. |
| acceptance | 1-4 checkable outcomes. Unit tests for the ticket's own code belong here. |
| depends_on | Only real dependencies (needs that code to exist). Independent pieces stay siblings; don't chain everything. |
| concepts | What a learner meets: "repository pattern", "abstract base class", "backpressure". |
| estimate | S (<~50 lines) or M (<~200). L means split it. |

Use dedicated `test` tickets for integration, contract or end-to-end tests that span modules.
A good plan for a mid-sized task has 5-15 tickets. Tiny tasks (2-3 steps) still get a plan, just a small one.

### Example: "write a voicebot TTS adapter with ElevenLabs and Azure providers"

| # | type | module | ticket | depends on |
|---|---|---|---|---|
| 1 | foundation | config | Load provider credentials from env with validation | none |
| 2 | interface | tts | Define `TTSProvider` base class + `AudioChunk`/`Voice` types | none |
| 3 | foundation | tts | Shared HTTP client with retry/backoff and typed `TTSError`s | 2 |
| 4 | implementation | tts-elevenlabs | `ElevenLabsTTS(TTSProvider)` with streaming synthesis | 1, 2, 3 |
| 5 | implementation | tts-azure | `AzureTTS(TTSProvider)` (second impl proves the contract) | 1, 2, 3 |
| 6 | integration | tts | Provider registry/factory selected by config | 4, 5 |
| 7 | test | tts | Contract test suite run against every provider with recorded fixtures | 6 |

## While building

- `start_ticket` **before** touching its code. One at a time. Edits are attributed to the active ticket.
- Stay in scope. Discovered work → `add_tickets` with a `reason` ("the API paginates; the client must follow cursors").
- Blocked on the user (credentials, a decision)? `update_ticket` status `blocked` with the reason, ask, and move to another ready ticket.
- `log` as you go, 1-3 sentences each:
  - `decision`: what you chose, and in `alternatives` what you rejected. Say why.
  - `problem`: symptom → cause → fix. Honest bumps are the best teaching material.
  - `learning`: a non-obvious insight about the library, domain or codebase.
- Verify against the acceptance criteria (run the tests or build) before completing.
- Lost track (new session, context compacted)? Call `status`.

## Writing the story (complete_ticket)

Assume the reader knows basic programming syntax and is new to the project and the techniques it uses.

- **narrative** explains the problem, what happens without this step, why it comes now, and why we chose this approach.
  Name earlier steps when they matter. Define technical terms and expand acronyms at first use, including in code notes and exercises.
- **concepts** covers the core ideas. For each, write an `explanation` in everyday words, `theory` for how and why it works and where it helps or falls short, and an `example` with specific inputs, intermediate steps, and the result.
  For example, streaming means passing along each piece as it arrives. If pieces arrive at 100, 200 and 300 milliseconds, playback can start at 100 milliseconds when the first piece is ready to play. Collecting the whole clip would delay the start until at least 300 milliseconds.
- **highlights** points to the code worth opening and tells the learner what to look for.
- **walkthrough** traces one realistic input through named functions or files, from input to intermediate values to output. Explain one meaningful failure or edge case where relevant.
- **verify** gives the exact command or manual steps, the expected result, and what that proves.
- **exercise** gives a smaller variant the reader can build, a `success` check that lets them assess their own solution, and hints that help without giving away the answer.

## Playbooks

`get_playbook` with one of: `general`, `crud-api`, `adapter-provider`, `feature-slice`, `frontend-app`,
`cli-tool`, `realtime-pipeline`, `data-pipeline`, `refactor`. Combine them when a system has several shapes,
e.g. a voicebot is a `realtime-pipeline` whose stages are `adapter-provider`s.

# Changelog

## 0.5.1

### Changed

- The CLI moved from `bin/` to `cli/`, because claude.ai won't install a plugin that has a `bin/`
  folder. The npm and PyPI packages keep `bin/devstory.js`, so existing agent configs still work.
- The Claude Code plugin no longer puts a `devstory` command on Claude's shell path. If you point an
  agent at a git checkout, change `bin/devstory.js` to `cli/devstory.js` in its config.

## 0.5.0

devstory is now on PyPI as well as npm.

### Added

- **`pip install devstory`**, `pipx` and `uvx devstory`. The package is the same JavaScript with a small
  Python launcher, so Node 18.17+ is still required.

### Changed

- `devstory setup` run through `uvx` or `pipx run` writes that runner into the agent's config, not a
  path inside its cache.

## 0.4.0

The board shows who built each ticket and what it cost, and can start and stop a multi-agent run.
It is also the first npm release with the multi-agent work from 0.3.0, which was tagged but not published.

### Added

- **Who and what it cost, on the board.** Cards show the agent holding or finishing each ticket, the
  agents that tried it before, and a cost chip (reported, ~estimated, plan, or `+?` when partly
  unpriced). Agent pills filter the board; the header shows the plan's spend and the filtered agent's
  share; the ticket modal prices every attempt and splits the total per agent.
- **Run from the board.** A Run button opens a panel to preview, start and stop `devstory run` with
  its options. Output streams live and survives a reload. The hub keeps running while a run is going
  and stops every agent on shutdown.

### Security

- The hub refuses cross-site POSTs (`Sec-Fetch-Site`, exact `Origin` match), and run endpoints need a
  per-hub token from `/api/session`.

### Changed

- An agent whose attempts carry no usage now shows cost `?` on the Scores tab instead of `$0.00`.

## 0.3.0

Several agents can now share one board, and devstory can launch them itself.

### Added

- **Agent profiles.** `~/.devstory/agents.json` lists your agents with a tier (1 light, 2 standard,
  3 strong), a price per million tokens or `"subscription"`, and how many tickets each may run at once.
  `devstory agents init` writes a starter for the CLIs on your PATH; `devstory agents` checks it.
- **Ticket tiers.** Plans give each ticket the tier of agent it needs (defaults by ticket type), and the
  plan review warns about risky work set too low.
- **Claims.** `claim_next`, `release_ticket` and `report_attempt` let several sessions work one board
  without taking the same ticket. Agents are identified by `DEVSTORY_AGENT` or their MCP client name,
  and edits are attributed to the editing agent's own ticket.
- **Escalation.** Every two failed attempts raise the tier a ticket needs, so it moves to a stronger agent,
  and the next agent is told why earlier attempts failed.
- **`devstory run`.** Hands ready tickets to the cheapest agent strong enough, runs each in its own git
  worktree, merges passed work one ticket at a time with `--no-ff`, blocks tickets on merge conflicts or
  after too many failures, and stops every agent on Ctrl-C. `--dry-run` explains each assignment.
  Adapters for Claude Code and Codex (checked against real runs) and Gemini CLI and agy (from their docs;
  agy is experimental). Launched agents run in each CLI's safe mode unless a profile sets `skipApprovals`.
- **Cross-vendor review.** `devstory run --review` has an agent from another vendor approve or reject
  each ticket before it's merged; a rejection sends the ticket back with the reviewer's reasons.
- **Scoreboard.** A Scores tab on the board and `devstory scores` show each agent's passes, first-try
  rate, failures, rejections, hand-offs, tokens, cost and cost per passed ticket. With enough history,
  routing uses it to choose between agents on the same tier.

### Changed

- The board shows who holds each ticket, its tier (with an arrow when escalated) and failed attempts, and
  the ticket card lists every attempt with its cost.
- The edit hook records files edited inside a launched agent's worktree at their project paths.

## 0.2.2

- Listed on the official MCP Registry as `io.github.Sudhanshu5669/devstory`. The registry name is
  case-sensitive and must match the GitHub username exactly. No code changes.

## 0.2.1

- Added `mcpName` to `package.json` and a `server.json` for the MCP Registry. No code changes.

## 0.2.0

The first release published to npm, as `@sudhanshu5669/devstory`.

### Added

- **Research before planning.** A new `research` tool records how this kind of system is built well:
  findings with sources, the options weighed, and a recommendation. It opens the build story.
- **Learner levels.** A new `learner_profile` tool records your level (beginner, intermediate or advanced) in
  each technology. Lessons are paced to that level, and beginners get a primer before a tool is first used.
  Levels are remembered across projects in `~/.devstory/learner.json` and confirmed each time.
- **Other agents.** `devstory setup <agent>` registers the MCP server with OpenAI Codex, Google Antigravity,
  Gemini CLI, Cursor or any other MCP client, and `devstory init --agent <agent>` writes the workflow into
  the file that agent reads.
- **npm package.** Run it with `npx @sudhanshu5669/devstory` or install it globally. When run through `npx`,
  `setup` writes an `npx` command into agent configs instead of a path into npm's temporary cache.

### Changed

- `plan` is rejected until research is recorded and every skill in the plan has a level.
- The built-in architecture playbooks are gone; research done for each project replaces them.
- The plugin marketplace is now named `devstory`. Install with `/plugin install devstory@devstory`
  (previously `devstory@devstory-local`).
- Refreshed board, story, map and activity views, with bundled fonts.

## 0.1.0

- First release: MCP server, live board, build story, dependency map, replay, and Claude Code plugin with
  edit-tracking hooks.

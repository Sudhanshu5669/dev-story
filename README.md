<!-- mcp-name: io.github.Sudhanshu5669/devstory -->
<h1 align="center">devstory</h1>

<p align="center">
  <b>Your agent builds it. You learn how.</b><br>
  A planning and learning layer for coding agents: research first, a live board you can watch,<br>
  and a lesson for every ticket, paced to your level.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@sudhanshu5669/devstory"><img alt="npm" src="https://img.shields.io/npm/v/@sudhanshu5669/devstory"></a>
  <a href="https://github.com/Sudhanshu5669/dev-story/blob/main/LICENSE"><img alt="license: MIT" src="https://img.shields.io/badge/license-MIT-blue"></a>
  <a href="https://pypi.org/project/devstory/"><img alt="PyPI" src="https://img.shields.io/pypi/v/devstory"></a>
  <img alt="node 18.17+" src="https://img.shields.io/badge/node-%3E%3D18.17-brightgreen">
  <img alt="dependencies: 0" src="https://img.shields.io/badge/dependencies-0-brightgreen">
</p>

<p align="center">
  <img src="https://raw.githubusercontent.com/Sudhanshu5669/dev-story/main/docs/hero.gif" width="900" alt="Claude, Codex and Gemini share one devstory board: tickets go to the cheapest agent strong enough, a failing ticket escalates, another vendor reviews before merging, and every card shows who built it and what it cost">
</p>

<p align="center">
  <a href="#try-it-in-10-seconds">Try it</a> ·
  <a href="#install">Install</a> ·
  <a href="#what-you-get">What you get</a> ·
  <a href="#many-agents-one-board">Many agents</a> ·
  <a href="https://github.com/Sudhanshu5669/dev-story/blob/main/CHANGELOG.md">Changelog</a>
</p>

```bash
npx @sudhanshu5669/devstory demo --live   # watch a sample build on the board, no agent needed
```

With devstory enabled, your agent researches how your kind of system is built well, asks how comfortable
you are with each technology it will use, and then plans the work as small tickets on a live board you can
watch. Every finished ticket becomes a lesson paced to your level, so when the work is done you have a
**build story** that teaches you to build the project yourself, from setup to the last test.

Works with **Claude Code, OpenAI Codex, Google Antigravity, Gemini CLI, Cursor** and any other MCP client.

## Try it in 10 seconds

No agent needed. This replays a sample build (a voicebot TTS adapter layer) on the board in real time:

```bash
npx @sudhanshu5669/devstory demo --live   # replays the build in real time
npx @sudhanshu5669/devstory demo          # the same project, written instantly
```

Requires Node 18.17+. No dependencies. To keep the `devstory` command around, install it globally:
`npm install -g @sudhanshu5669/devstory`.

**Prefer Python tooling?** The same devstory is on PyPI. It still runs on Node, so Node 18.17+ has to be installed.

```bash
uvx devstory demo --live      # or: pipx run devstory demo --live
pip install devstory          # keeps the devstory command (also: uv tool install, pipx install)
```

Wherever this README says `npx @sudhanshu5669/devstory`, you can use `uvx devstory` instead.

## Install

**Claude Code.** From inside Claude Code:

```
/plugin marketplace add Sudhanshu5669/dev-story
/plugin install devstory@devstory
```

Restart Claude Code. The plugin brings the MCP server (tools), the `devstory` skill, the hooks, and two
commands:

- `/devstory:board`: open the board and summarize where things stand
- `/devstory:learn [step]`: have the agent teach you the build story step by step, quizzing you with the exercises

For a one-off session without installing, clone the repo and run `claude --plugin-dir ./dev-story`.

**Codex, Antigravity, Gemini CLI, Cursor and others.** The core is a plain stdio MCP server, so any agent
that speaks MCP can use it. Two steps:

```bash
npx @sudhanshu5669/devstory setup codex --write   # or: antigravity, gemini, cursor, other (omit --write to just print the config)
cd your-project && npx @sudhanshu5669/devstory init --agent codex
```

`setup` registers the MCP server in the agent's config (`~/.codex/config.toml`,
`~/.gemini/antigravity/mcp_config.json`, `~/.gemini/settings.json`, `~/.cursor/mcp.json`).
`init` writes the devstory workflow (the same text as the Claude Code skill) into the file that agent reads:
`AGENTS.md`, `.agent/rules/devstory.md`, `GEMINI.md` or `.cursor/rules/devstory.mdc`. It keeps
anything else in those files and refreshes its own section when re-run.

For any other client, point it at `npx -y @sudhanshu5669/devstory mcp` and its rules at `AGENTS.md`.
Without hooks, file edits aren't captured automatically; the agent lists them in `complete_ticket.files` instead.

## What you get

<table>
<tr>
<td width="50%" valign="top">

**🔎 Research before design**<br>
devstory ships no canned architecture advice. For every plan the agent researches how this specific kind
of system is built well (official docs, write-ups from teams running similar systems, open-source projects
of the same shape, your codebase) and records its findings, sources, the options it weighed and its
recommendation. That research opens the build story.

</td>
<td width="50%" valign="top">

**🎚️ Paced to you**<br>
Before planning, the agent asks whether you're a beginner, intermediate or advanced in each technology the
project needs. Beginners get a *primer* lesson before a tool is first used and smaller steps; intermediates
get the why and the idioms; advanced developers get trade-offs and edge cases. Levels are remembered across
projects (and confirmed each time).

</td>
</tr>
<tr>
<td valign="top">

**🗂️ A live board**<br>
At `http://127.0.0.1:4747`. Tickets move from *Waiting* to *Ready* (all dependencies done), *In progress*,
*Blocked* and *Done* as the agent works, Trello-style. Click a card for its description, checklist, notes,
files and history.

</td>
<td valign="top">

**📖 The build story**<br>
One numbered step per ticket, in the order a developer would build them (dependencies first, foundations
before features). Each step lists the earlier steps it builds on, why it comes now, plain-language
definitions, the theory behind key ideas, worked examples, a trace through the actual code, and a *Try it
yourself* exercise with a success check. **Practice mode** hides the answers so you can build each step
first. Export it as Markdown; it's also kept at `.devstory/STORY.md`.

</td>
</tr>
<tr>
<td valign="top">

**✅ Reviewed plans**<br>
`plan` is rejected until research is recorded and every skill has a level. The server also rejects
dependency cycles and warns about oversized tickets, implementations that skip their interface, modules
that depend on each other in a loop, plans with no tests, and beginner skills with no primer.

</td>
<td valign="top">

**🧭 Dependency map and replay**<br>
A map of the plan in build layers: hover a ticket to trace what it needs and what it unlocks. Everything is
an append-only event log, so you can scrub or play back the whole build and watch the board evolve.

</td>
</tr>
<tr>
<td valign="top">

**✍️ Automatic code attribution** (Claude Code)<br>
A hook records every file edit against the ticket in progress, so the code tour fills itself in. If the
agent edits code mid-plan with no ticket open, it gets nudged.

</td>
<td valign="top">

**🔁 Continuity**<br>
At session start and after context compaction, the agent is told where the plan stands and what to do next.

</td>
</tr>
</table>

## Many agents, one board

devstory can share one board between several coding agents (Claude Code, Codex, Gemini CLI,
Antigravity) and hand each ticket to the cheapest agent that is strong enough for it. Start a run from the
board, watch who holds each ticket and what it cost, and stop it any time.

![The devstory board with codex, claude and gemini filters, cost chips on the cards, and the Run panel previewing who would get each ticket](https://raw.githubusercontent.com/Sudhanshu5669/dev-story/main/docs/board.png)

**1. Describe your agents** in `~/.devstory/agents.json`. `devstory agents init` writes a starter
for the CLIs it finds on your PATH; `devstory agents` checks it.

```json
{
  "agents": [
    { "id": "opus",  "cli": "claude", "model": "claude-opus-5-5", "tier": 3 },
    { "id": "codex", "cli": "codex",  "tier": 2, "parallel": 2,
      "cost": { "inputPerMTok": 1.25, "outputPerMTok": 10 } },
    { "id": "flash", "cli": "gemini", "tier": 1, "cost": "subscription" }
  ]
}
```

- **tier**: how hard a ticket you trust it with. 1 light (tests, docs, chores), 2 standard
  (features, fixes), 3 strong (foundations, contracts, integration). Plans give each ticket a tier.
- **cost**: dollars per million input and output tokens, or `"subscription"`. Claude reports its own
  cost, so it can be left out there. It's used to prefer cheaper agents and for the scoreboard.
- **parallel**: how many tickets that agent may work on at once (default 1). When a cheap agent is
  busy, the next ticket goes to a free stronger one, so this is also a cost setting.
- **clients**: names the agent reports over MCP, so hand-opened sessions are recognised.

**2a. Open agents yourself.** Start several sessions in the project. Each one calls `claim_next`
and gets the hardest ready ticket its tier allows; two sessions never get the same ticket.

**2b. Or let devstory launch them.** `devstory run` hands out every ready ticket:

```
devstory run --dry-run          # who would get each ready ticket, and why; changes nothing
devstory run --max-parallel 2   # run them
devstory run --review           # plus a review by an agent from a different vendor before each merge
```

Each ticket runs in its own git worktree (under `~/.devstory/worktrees`) on a `devstory/<ticket>`
branch, and is merged back with `--no-ff`, one merge at a time. On a merge conflict the ticket is
blocked and its branch kept for you. A failed attempt sends the ticket back with its reason, and
every two failures raise the tier it needs, so it escalates to a stronger agent. After
`--max-attempts` (default 6) it's blocked for a human. Ctrl-C stops every agent.

**2c. Or start it from the board.** The **Run** button in the board's top bar opens a panel with
the same options (agents at once, minutes per attempt, review), a **Preview** that is the dry run,
and **Start run** / **Stop**. The runner's output streams into the panel, and a board you open
mid-run catches up. The hub runs the job itself, so it stays up while agents work, and Stop kills
every agent it launched. The button pulses while a run is going.

**3. See who did what, and what it cost.** Every card shows who holds it, or who finished it, with
a coloured dot for each agent that tried it before (an escalation reads `● ● → claude`), and a cost
chip: `$0.84` reported by the CLI, `~$0.63` estimated from tokens × your agents.json prices, `plan`
for a subscription, `+?` when part of it has no price. The agent pills above the board filter it to
one agent and show that agent's share next to the plan's total. The ticket modal itemises each
attempt.

The board's **Scores** tab and `devstory scores` show each agent's passes,
first-try rate, failures, rejections, tokens and cost per passed ticket. Once an agent has 5
attempts on a kind of ticket, routing uses that record to choose between agents on the same tier.

> [!WARNING]
> **Safety.** Launched agents run without a shell, in their worktree, in safe mode: Claude with
> `--permission-mode acceptEdits` and an allowlist of commands, Codex in its `workspace-write`
> sandbox, Gemini with `--approval-mode auto_edit`. Set `"skipApprovals": true` on a profile only if
> you run agents somewhere disposable. Every attempt costs real money or quota: start with `--dry-run`
> and `--max-parallel 1`.

Gemini CLI and agy support is built from their documentation and hasn't been run against the real
CLIs yet. agy is marked experimental (reports of it hanging without a terminal), so it gets a short
timeout.

## Reference

<details>
<summary><b>How it works</b></summary>

```
 agent ──MCP──▶ devstory server ──append──▶ .devstory/events.jsonl ◀──watch── hub ──SSE──▶ browser
   │                                                ▲                                     board · story
   └── Edit/Write ──▶ hook ─────────append──────────┘                                     map · activity
```

</details>

<details>
<summary><b>The agent's tools</b></summary>

| Tool | Purpose |
|---|---|
| `research` | How this kind of system is built well: use case, findings with sources, options weighed, recommendation, stack |
| `learner_profile` | Your level (beginner / intermediate / advanced) in each technology; paces every lesson |
| `plan` | Goal, stack, architecture (style, modules, decisions) and tickets tagged with skills. Validated and ordered |
| `add_tickets` | Work discovered mid-flight, with the reason |
| `start_ticket` | Mark a ticket in progress; returns its acceptance criteria and how deep to teach it |
| `log` | Decisions (and rejected alternatives), problems, lessons |
| `complete_ticket` | The lesson: narrative, concepts, walkthrough, highlights, how to verify, an exercise |
| `update_ticket` | Re-scope, re-link, block, cancel, reopen |
| `status` | Where things stand (use after compaction); one ticket in full |
| `open_board` | Open the board in the browser |
| `claim_next` | Several agents on one board: take the best ready ticket for this agent's tier, without clashing with the others |
| `release_ticket` | Give a claimed ticket back to the pool |
| `report_attempt` | Say honestly that an attempt failed, with the reason; the ticket escalates to a stronger agent |

</details>

<details>
<summary><b>CLI</b></summary>

```
devstory setup [agent]       connect codex, claude, antigravity, gemini, cursor or other (--write)
devstory init [dir]          write the workflow into the project's agent instruction files (--agent <name>)
devstory ui [dir]            start/attach the hub and open the board
devstory demo [--live]       seed the sample project
devstory status [dir] [id]   print the board for a project
devstory export [dir] [out]  write the build story as Markdown
devstory agents [init]       list agent profiles, or write a starter ~/.devstory/agents.json
devstory run [dir]           hand ready tickets to agents in worktrees (--dry-run, --review, --max-parallel N, --timeout MIN, --max-attempts N)
devstory scores [dir]        how each agent has done: passes, failures, tokens, cost
devstory mcp                 run the MCP server on stdio
```

</details>

<details>
<summary><b>Where things live, and security</b></summary>

- `<project>/.devstory/events.jsonl` is the append-only log, the source of truth. It's worth committing:
  the story travels with the repo. `STORY.md` sits next to it.
- `~/.devstory/` holds hub state (`hub.json`, `hub.log`), the list of known projects, `learner.json` (your levels from earlier projects, offered as suggestions to confirm),
  `agents.json` (your agent profiles) and `worktrees/`, where `devstory run` puts each launched ticket.
- The hub is a single background process shared by all sessions, bound to `127.0.0.1` only. It refuses
  requests addressed to any other host name, and it exits after 30 idle minutes with no open boards
  and no run going.
- Web pages you visit can send requests to `127.0.0.1` too, so the hub refuses any POST the browser
  marks as coming from another site (`Sec-Fetch-Site`, or an `Origin` that isn't exactly the hub's).
  Starting or stopping a run also needs a secret token that only pages served by the hub can read.

Environment variables: `DEVSTORY_PORT` (default 4747), `DEVSTORY_AUTO_OPEN=0` (don't open the browser when
a plan is created), `DEVSTORY_NO_HUB=1` (no UI, tracking only), `DEVSTORY_HOME`, `DEVSTORY_ROOT`. `devstory run` also sets
`DEVSTORY_AGENT`, `DEVSTORY_TICKET` and `DEVSTORY_WORKTREE` for the agents it launches; set `DEVSTORY_AGENT`
yourself to name a hand-opened session.

</details>

<details>
<summary><b>Repository layout and development</b></summary>

```
.claude-plugin/   plugin + local marketplace manifests
cli/devstory.js   CLI entry (mcp, hub, ui, demo, status, export, agents, run, scores)
server/           MCP protocol, tools, plan review (lint), event store, hub (HTTP + SSE), agent setup,
                  agent profiles, CLI adapters, launcher, worktrees, the run loop and review
shared/           reducer, dependency graph, pacing, story builder, tiers, routing, scoreboard: used by server, hooks AND browser
hooks/            Claude Code hooks: edit tracking, session-start context
skills/devstory/  the workflow (research, levels, planning, lessons); also what `devstory init` writes for other agents
ui/               the board, no build step (vanilla ES modules)
demo/             sample project
video/            the launch video and the README animation (Remotion)
test/             node --test suites
test-fixtures/    fake agent CLIs and recorded CLI output (outside test/ so node --test doesn't run them)
```

```bash
git clone https://github.com/Sudhanshu5669/dev-story && cd dev-story
npm test                 # node --test, no dependencies
claude --plugin-dir .    # try the plugin in Claude Code without installing
```

</details>

See [CHANGELOG.md](https://github.com/Sudhanshu5669/dev-story/blob/main/CHANGELOG.md) for release notes.

## License

MIT © [Sudhanshu5669](https://github.com/Sudhanshu5669). See [LICENSE](https://github.com/Sudhanshu5669/dev-story/blob/main/LICENSE).

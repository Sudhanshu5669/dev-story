# Changelog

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

#!/usr/bin/env node
// devstory CLI
//   devstory setup [agent]       connect an agent: codex, claude, antigravity, gemini, cursor, other (--write edits its config)
//   devstory init [dir]          write the devstory workflow into the project's agent instruction files (--agent <name>)
//   devstory agents [init]       list agent profiles, or create a starter ~/.devstory/agents.json
//   devstory mcp                 run the MCP server on stdio (what agents launch)
//   devstory ui [dir]            start/attach the hub and open the board
//   devstory demo [--live]       seed a sample project and open it (--live replays it in real time)
//   devstory status [dir]        print the board for a project
//   devstory export [dir] [out]  write the build story as Markdown
//   devstory scores [dir]        how each agent has done: passes, failures, tokens, cost
//   devstory run [dir]           hand ready tickets to agents in worktrees (--dry-run, --review, --max-parallel N, --timeout MIN, --max-attempts N)
//   devstory hub                 run the hub in the foreground (internal)

import fs from 'node:fs';
import path from 'node:path';

const [cmd = 'help', ...args] = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const VALUE_FLAGS = ['--agent', '--max-parallel', '--timeout', '--max-attempts'];
const flagValue = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const agentArg = flagValue('--agent');
const positional = args.filter((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]));

async function main() {
  switch (cmd) {
    case 'setup': {
      const { AGENTS, agentNames, snippet, writeConfig } = await import('../server/setup.js');
      const agent = positional[0];
      if (!agent || !AGENTS[agent]) {
        const rows = agentNames().map((n) => `  devstory setup ${n.padEnd(12)} ${AGENTS[n].name}`).join('\n');
        console.log(`Connect devstory to your coding agent:\n\n${rows}\n\nAdd --write to edit the agent's MCP config for you. Then run \`devstory init\` in your project.`);
        if (agent) process.exitCode = 1;
        return;
      }
      const a = AGENTS[agent];
      const cfg = a.config();
      const indent = (t) => t.replace(/^/gm, '   ');
      console.log(`devstory for ${a.name}\n`);
      if (!cfg) console.log(`1. ${indent(a.note()).trimStart()}`);
      else if (flags.has('--write') && cfg.file) console.log(`1. MCP server: ${writeConfig(agent)}.`);
      else {
        const where = cfg.file ? ` in ${cfg.file} (or rerun with --write)` : '';
        console.log(`1. Register the MCP server${where}:\n\n${indent(snippet(agent))}`);
      }
      if (cfg && a.note()) console.log(`\n${indent(a.note())}`);
      console.log(a.instructions
        ? `\n2. In each project, run:  devstory init --agent ${agent}\n   It writes the workflow to ${a.instructions.join(' and ')} so the agent researches, asks your level, plans and teaches.`
        : '\n2. The plugin brings the workflow (the devstory skill); nothing to add per project.');
      console.log('\n3. Restart the agent, then ask it to build something that takes a few steps.');
      return;
    }

    case 'init': {
      const { AGENTS, writeInstructions } = await import('../server/setup.js');
      const root = path.resolve(positional[0] || process.cwd());
      const names = agentArg ? agentArg.split(',') : ['codex', 'antigravity', 'gemini', 'cursor'];
      const unknown = names.filter((n) => !AGENTS[n]);
      if (unknown.length) throw new Error(`unknown agent ${unknown.join(', ')}; use one of ${Object.keys(AGENTS).join(', ')}`);
      const files = [...new Set(names.flatMap((n) => AGENTS[n].instructions || []))];
      if (!files.length) return console.log('Claude Code gets the workflow from the devstory plugin; nothing to write.');
      for (const line of writeInstructions(root, files)) console.log(line);
      console.log('Re-run any time to refresh the devstory section; text outside it is kept.');
      return;
    }

    case 'agents': {
      const { loadProfiles, formatProfiles, writeStarter } = await import('../server/agent-profiles.js');
      if (positional[0] === 'init') {
        const r = writeStarter({ force: flags.has('--force') });
        const seen = Object.keys(r.found);
        if (!r.written) {
          console.log(`${r.file} already exists; not overwriting (use --force to replace it).`);
          return;
        }
        console.log(`Found on PATH: ${seen.length ? seen.join(', ') : 'none of claude, codex, gemini, agy'}.`);
        console.log(`Wrote ${r.file} with ${r.agents.length} agent(s).\n`);
        console.log(formatProfiles(loadProfiles(r.file)));
        console.log('\nNext: set each tier to how hard a ticket you trust that agent with, add "model" and "cost" ' +
          '({ "inputPerMTok": n, "outputPerMTok": n } or "subscription"), and check "clients": ' +
          'ask each agent for devstory status and copy the name after "You are agent".');
        return;
      }
      const r = loadProfiles();
      console.log(formatProfiles(r));
      if (r.errors.length) process.exitCode = 1;
      return;
    }

    case 'mcp': {
      const { runMcpServer } = await import('../server/mcp-server.js');
      return runMcpServer();
    }

    case 'hub': {
      const { startHub } = await import('../server/hub.js');
      const hub = await startHub({ persistent: flags.has('--persistent') });
      if (!hub) process.exit(0);
      hub.server.on('close', () => process.exit(0));
      for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => hub.shutdown(sig));
      return;
    }

    case 'ui': {
      const { ensureHub, post, openBrowser } = await import('../server/hub-client.js');
      const { resolveRoot, boardUrl } = await import('../server/paths.js');
      const { Store } = await import('../server/store.js');
      const { port } = await ensureHub();
      const store = new Store(resolveRoot(positional[0] || process.cwd()));
      let url = `http://127.0.0.1:${port}/`;
      if (store.exists()) {
        await post(port, '/api/projects/register', { root: store.root });
        url = boardUrl(port, store.id);
      }
      console.log(`devstory board: ${url}`);
      if (!flags.has('--no-open')) openBrowser(url);
      return;
    }

    case 'demo': {
      const { seedDemo } = await import('../demo/seed.js');
      const { ensureHub, post, openBrowser } = await import('../server/hub-client.js');
      const { boardUrl, home } = await import('../server/paths.js');
      const root = path.resolve(positional[0] || path.join(home(), 'demo', 'voicebot'));
      const live = flags.has('--live');
      const { port } = await ensureHub();
      const store = await seedDemo(root, {
        live,
        onReady: async (s) => {
          await post(port, '/api/projects/register', { root: s.root });
          const url = boardUrl(port, s.id);
          console.log(`demo project: ${s.root}\nboard: ${url}${live ? '\nreplaying the build live (Ctrl+C to stop)…' : ''}`);
          if (!flags.has('--no-open')) openBrowser(url);
        },
      });
      if (live) console.log(`done: ${store.readEvents().length} events`);
      return;
    }

    case 'status': {
      const { Store } = await import('../server/store.js');
      const { resolveRoot } = await import('../server/paths.js');
      const { createTools } = await import('../server/tools.js');
      const store = new Store(resolveRoot(positional[0] || process.cwd()));
      const hub = { url: async () => null, ensure: async () => null, lastError: 'not queried' };
      const tool = createTools({ store, hub, autoOpen: false, opened: new Set() }).find((t) => t.name === 'status');
      const res = await tool.handler({ ticket_id: positional[1] });
      console.log(res.content[0].text);
      return;
    }

    case 'scores': {
      const { Store } = await import('../server/store.js');
      const { resolveRoot } = await import('../server/paths.js');
      const { loadProfiles } = await import('../server/agent-profiles.js');
      const { scoreboard, formatScoreboard } = await import('../shared/scoreboard.js');
      const store = new Store(resolveRoot(positional[0] || process.cwd()));
      if (!store.exists()) throw new Error(`no devstory log under ${store.root}`);
      console.log(formatScoreboard(scoreboard(store.state(), loadProfiles().profiles)));
      return;
    }

    case 'run': {
      const { resolveRoot } = await import('../server/paths.js');
      const { loadProfiles } = await import('../server/agent-profiles.js');
      const { runBoard } = await import('../server/run.js');
      await import('../server/adapters/all.js');
      const loaded = loadProfiles();
      for (const e of loaded.errors) console.error(`agents.json: ${e}`);
      const num = (name, fallback) => {
        const v = flagValue(name);
        if (v == null) return fallback;
        const n = Number(v);
        if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} needs a positive number, got "${v}"`);
        return n;
      };
      const ac = new AbortController();
      process.on('SIGINT', () => {
        if (ac.signal.aborted) process.exit(130);
        console.log('\nStopping: killing running agents (Ctrl-C again to quit now)...');
        ac.abort();
      });
      const minutes = num('--timeout', null);
      const root = resolveRoot(positional[0] || process.cwd());
      let review = null;
      if (flags.has('--review')) {
        const { makeReviewer } = await import('../server/review.js');
        const { Store } = await import('../server/store.js');
        review = makeReviewer({ root, store: new Store(root), profiles: loaded.profiles, timeoutMs: minutes == null ? undefined : minutes * 60_000, out: console.log });
      }
      const r = await runBoard({
        root,
        profiles: loaded.profiles,
        review,
        dryRun: flags.has('--dry-run'),
        maxParallel: num('--max-parallel', 2),
        maxAttempts: num('--max-attempts', undefined),
        timeoutMs: minutes == null ? undefined : minutes * 60_000,
        signal: ac.signal,
      });
      if (!r.dryRun && (r.blockedTickets.length || r.cancelled)) process.exitCode = 1;
      return;
    }

    case 'export': {
      const { Store } = await import('../server/store.js');
      const { resolveRoot } = await import('../server/paths.js');
      const { buildStory, storyToMarkdown } = await import('../shared/story.js');
      const store = new Store(resolveRoot(positional[0] || process.cwd()));
      if (!store.exists()) throw new Error(`no devstory log under ${store.root}`);
      const out = path.resolve(positional[1] || path.join(store.root, 'BUILD_STORY.md'));
      fs.writeFileSync(out, storyToMarkdown(buildStory(store.state())));
      console.log(`wrote ${out}`);
      return;
    }

    default:
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split(/\r?\n/).slice(1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('//'))).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  }
}

main().catch((err) => {
  console.error(`devstory: ${err.message}`);
  process.exit(1);
});

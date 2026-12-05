#!/usr/bin/env node
// devstory CLI
//   devstory setup [agent]       connect an agent: codex, claude, antigravity, gemini, cursor, other (--write edits its config)
//   devstory init [dir]          write the devstory workflow into the project's agent instruction files (--agent <name>)
//   devstory mcp                 run the MCP server on stdio (what agents launch)
//   devstory ui [dir]            start/attach the hub and open the board
//   devstory demo [--live]       seed a sample project and open it (--live replays it in real time)
//   devstory status [dir]        print the board for a project
//   devstory export [dir] [out]  write the build story as Markdown
//   devstory hub                 run the hub in the foreground (internal)

import fs from 'node:fs';
import path from 'node:path';

const [cmd = 'help', ...args] = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const agentFlag = args.indexOf('--agent');
const agentArg = agentFlag >= 0 ? args[agentFlag + 1] : null;
const positional = args.filter((a, i) => !a.startsWith('--') && !(agentFlag >= 0 && i === agentFlag + 1));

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
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 11).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  }
}

main().catch((err) => {
  console.error(`devstory: ${err.message}`);
  process.exit(1);
});

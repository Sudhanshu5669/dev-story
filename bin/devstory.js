#!/usr/bin/env node
// devstory CLI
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
const positional = args.filter((a) => !a.startsWith('--'));

async function main() {
  switch (cmd) {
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
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 9).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
  }
}

main().catch((err) => {
  console.error(`devstory: ${err.message}`);
  process.exit(1);
});

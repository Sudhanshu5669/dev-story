// Connect devstory to any MCP-capable coding agent. Two halves:
//   setup: register the MCP server in the agent's config (print the snippet, or --write it)
//   init:  put the devstory workflow into the project's instruction file the agent reads
// The workflow text comes from skills/devstory/SKILL.md, so every agent follows the same loop.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PKG_NAME, PKG_ROOT } from './paths.js';

const BIN = path.join(PKG_ROOT, 'bin', 'devstory.js').replace(/\\/g, '/');
// npx, uvx and pipx run from caches that may be cleared, so agent configs launch through the same
// runner instead of pointing into the cache.
export function serverCommand(pkgRoot) {
  const at = pkgRoot.replace(/\\/g, '/');
  if (at.includes('/_npx/')) return { command: 'npx', args: ['-y', PKG_NAME, 'mcp'] };
  // The PyPI package is called plain "devstory".
  if (/\/(archive|environments|builds)-v\d+\//.test(at)) return { command: 'uvx', args: ['devstory', 'mcp'] };
  if (/\/pipx\w*\/(pipx\/)?\.cache\//i.test(at)) return { command: 'pipx', args: ['run', 'devstory', 'mcp'] };
  return { command: 'node', args: [BIN, 'mcp'] };
}
const SERVER = serverCommand(PKG_ROOT);
const SERVER_CLI = [SERVER.command, ...SERVER.args.map((a) => (a === BIN ? `"${a}"` : a))].join(' ');
const START = '<!-- devstory:start -->';
const END = '<!-- devstory:end -->';
const homeDir = () => os.homedir();

export const AGENTS = {
  claude: {
    name: 'Claude Code',
    config: () => null,
    note: () =>
      'Install the plugin (MCP server, skill, hooks and commands in one):\n' +
      '  /plugin marketplace add Sudhanshu5669/dev-story\n' +
      '  /plugin install devstory@devstory\n' +
      `Or register only the MCP server:\n  claude mcp add devstory -- ${SERVER_CLI}`,
    instructions: null, // the plugin ships the skill
  },
  codex: {
    name: 'OpenAI Codex (CLI and IDE extension)',
    config: () => ({ file: path.join(homeDir(), '.codex', 'config.toml'), format: 'toml' }),
    note: () => `Or run: codex mcp add devstory -- ${SERVER_CLI}`,
    instructions: ['AGENTS.md'],
  },
  antigravity: {
    name: 'Google Antigravity',
    config: () => ({ file: path.join(homeDir(), '.gemini', 'antigravity', 'mcp_config.json'), format: 'json' }),
    note: () => 'In Antigravity you can also open Agent panel → … → MCP Servers → Manage MCP Servers → View raw config, paste the entry, and refresh.',
    instructions: ['.agent/rules/devstory.md', 'AGENTS.md'],
  },
  gemini: {
    name: 'Gemini CLI',
    config: () => ({ file: path.join(homeDir(), '.gemini', 'settings.json'), format: 'json' }),
    note: () => '',
    instructions: ['GEMINI.md'],
  },
  cursor: {
    name: 'Cursor',
    config: () => ({ file: path.join(homeDir(), '.cursor', 'mcp.json'), format: 'json' }),
    note: () => 'For one project only, put the same entry in <project>/.cursor/mcp.json.',
    instructions: ['.cursor/rules/devstory.mdc'],
  },
  other: {
    name: 'Any other MCP client (Claude Desktop, Windsurf, Cline, Zed, …)',
    config: () => ({ file: null, format: 'json' }),
    note: () => 'Add this entry to the client\'s MCP servers config, and point its instructions or rules at AGENTS.md.',
    instructions: ['AGENTS.md'],
  },
};

const jsonEntry = () => ({ command: SERVER.command, args: [...SERVER.args] });
const tomlEntry = () =>
  `[mcp_servers.devstory]\ncommand = ${JSON.stringify(SERVER.command)}\nargs = [${SERVER.args.map((a) => JSON.stringify(a)).join(', ')}]\n`;

export function snippet(agent) {
  const a = AGENTS[agent];
  const cfg = a.config();
  if (!cfg) return '';
  return (cfg.format === 'toml' ? tomlEntry() : JSON.stringify({ mcpServers: { devstory: jsonEntry() } }, null, 2)).trimEnd();
}

/** Merge the devstory server into the agent's MCP config. Returns a description of what happened. */
export function writeConfig(agent) {
  const cfg = AGENTS[agent].config();
  if (!cfg?.file) throw new Error(`${AGENTS[agent].name} has no config file devstory knows how to edit; add the snippet by hand`);
  fs.mkdirSync(path.dirname(cfg.file), { recursive: true });
  const exists = fs.existsSync(cfg.file);
  if (cfg.format === 'toml') {
    const text = exists ? fs.readFileSync(cfg.file, 'utf8') : '';
    if (/^\[mcp_servers\.devstory\]/m.test(text)) return `${cfg.file} already has [mcp_servers.devstory]; left it unchanged`;
    fs.writeFileSync(cfg.file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}${tomlEntry()}`);
    return `added [mcp_servers.devstory] to ${cfg.file}`;
  }
  let data = {};
  if (exists) {
    const raw = fs.readFileSync(cfg.file, 'utf8').trim();
    try {
      data = raw ? JSON.parse(raw) : {};
    } catch {
      throw new Error(`${cfg.file} isn't plain JSON (comments?). Add the snippet by hand`);
    }
  }
  data.mcpServers = { ...(data.mcpServers || {}), devstory: jsonEntry() };
  fs.writeFileSync(cfg.file, `${JSON.stringify(data, null, 2)}\n`);
  return `${exists ? 'updated' : 'created'} ${cfg.file}`;
}

/** The workflow every agent follows, from the skill file, without its front matter. */
export function workflow() {
  const text = fs.readFileSync(path.join(PKG_ROOT, 'skills', 'devstory', 'SKILL.md'), 'utf8');
  const body = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').trim();
  return `${body}\n\n_The tools above come from the \`devstory\` MCP server. If they aren't available, tell the user to run \`devstory setup\` for this agent._`;
}

function block() {
  return `${START}\n${workflow()}\n${END}`;
}

/** Write (or refresh) the devstory block in each instruction file. User content outside the block is kept. */
export function writeInstructions(root, files) {
  const done = [];
  for (const rel of files) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const fresh = !text;
    if (rel.endsWith('.mdc') && fresh) text = '---\ndescription: devstory workflow: research, ask the learner\'s level, plan, build and teach step by step\nalwaysApply: true\n---\n\n';
    const i = text.indexOf(START);
    const j = text.indexOf(END);
    if (i >= 0 && j > i) text = text.slice(0, i) + block() + text.slice(j + END.length);
    else text = `${text}${text && !text.endsWith('\n') ? '\n' : ''}${text ? '\n' : ''}${block()}\n`;
    fs.writeFileSync(file, text);
    done.push(`${fresh ? 'created' : 'updated'} ${path.relative(root, file) || rel}`);
  }
  return done;
}

export function agentNames() {
  return Object.keys(AGENTS);
}

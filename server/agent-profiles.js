// Agent profiles live in ~/.devstory/agents.json (DEVSTORY_HOME), shared by every project.
// Reading never throws: a missing file means "no profiles", which keeps today's single-agent
// behaviour, and a bad entry is reported while the good ones still load.

import fs from 'node:fs';
import path from 'node:path';
import { ensureHome, home } from './paths.js';
import { CLIS, TIER_LABEL, normalizeProfiles } from '../shared/agents.js';

export const agentsFile = () => path.join(home(), 'agents.json');

/** @returns {{ file: string, exists: boolean, profiles: object[], errors: string[] }} */
export function loadProfiles(file = agentsFile()) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { file, exists: false, profiles: [], errors: [] };
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch (err) {
    return { file, exists: true, profiles: [], errors: [`${file} is not valid JSON: ${err.message}`] };
  }
  const list = Array.isArray(data) ? data : data?.agents;
  return { file, exists: true, ...normalizeProfiles(list) };
}

/**
 * Which of these programs are on PATH, found by looking at the files in each PATH folder
 * (no programs are run). On Windows a command may end in any PATHEXT extension.
 * @returns {Record<string, string>} name -> full path of the first match
 */
export function findOnPath(names, env = process.env, platform = process.platform) {
  const dirs = String(env.PATH || env.Path || '').split(path.delimiter).filter(Boolean);
  const exts = platform === 'win32' ? String(env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean) : [''];
  const found = {};
  for (const name of names) {
    search: for (const dir of dirs) {
      for (const ext of platform === 'win32' ? ['', ...exts] : exts) {
        const full = path.join(dir, name + ext.toLowerCase());
        const alt = path.join(dir, name + ext);
        for (const f of new Set([full, alt])) {
          try {
            if (fs.statSync(f).isFile()) {
              found[name] = f;
              break search;
            }
          } catch {
            /* not here */
          }
        }
      }
    }
  }
  return found;
}

// Starting points only: the user should set tiers, models and prices to match their plans.
const STARTERS = {
  claude: { id: 'claude', cli: 'claude', tier: 3, clients: ['claude-code'] },
  codex: { id: 'codex', cli: 'codex', tier: 2, clients: ['codex-mcp-client'] },
  gemini: { id: 'gemini', cli: 'gemini', tier: 2 },
  agy: { id: 'agy', cli: 'agy', tier: 2, experimental: true },
};

export function starterProfiles(found) {
  return CLIS.filter((c) => found[c]).map((c) => ({ ...STARTERS[c] }));
}

/** Write a starter agents.json for the CLIs on PATH. Refuses to overwrite unless force. */
export function writeStarter({ force = false, file = agentsFile(), env = process.env, platform = process.platform } = {}) {
  const found = findOnPath(CLIS, env, platform);
  if (fs.existsSync(file) && !force) return { file, written: false, found, reason: 'exists' };
  const agents = starterProfiles(found);
  if (file === agentsFile()) ensureHome();
  else fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ agents }, null, 2) + '\n');
  return { file, written: true, found, agents };
}

const costText = (c) => (c === 'subscription' ? 'subscription' : c ? `$${c.inputPerMTok}/$${c.outputPerMTok} per MTok` : 'price not set');

export function formatProfiles({ file, exists, profiles, errors }) {
  if (!exists) return `No agent profiles yet (${file}).\nRun \`devstory agents init\` to create one for the agent CLIs on your PATH.`;
  const out = [`Agent profiles (${file}):`];
  if (!profiles.length) out.push('  (none valid)');
  for (const p of profiles) {
    const bits = [`tier ${p.tier} (${TIER_LABEL[p.tier]})`, p.cli ? `cli ${p.cli}${p.model ? ` ${p.model}` : ''}` : 'opened by hand', costText(p.cost), `parallel ${p.parallel}`];
    if (p.clients.length) bits.push(`also known as ${p.clients.join(', ')}`);
    if (p.skipApprovals) bits.push('runs without approvals');
    out.push(`  ${p.id.padEnd(12)} ${bits.join(' · ')}${p.experimental ? '\n  ' + ' '.repeat(12) + ' ! experimental: may hang or misreport usage' : ''}`);
  }
  if (errors.length) out.push('', 'Problems (these entries were skipped):', ...errors.map((e) => `  - ${e}`));
  return out.join('\n');
}

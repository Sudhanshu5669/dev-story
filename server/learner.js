// Levels the learner gave in earlier projects, remembered in ~/.devstory/learner.json.
// They are only suggestions: the agent confirms them with the user before relying on them.

import fs from 'node:fs';
import path from 'node:path';
import { ensureHome, home } from './paths.js';
import { normLevel, skillKey } from '../shared/pacing.js';

const file = () => path.join(home(), 'learner.json');

export function readRemembered() {
  try {
    const data = JSON.parse(fs.readFileSync(file(), 'utf8'));
    return data && typeof data.skills === 'object' ? data.skills : {};
  } catch {
    return {};
  }
}

export function remember(skills) {
  const known = readRemembered();
  const ts = new Date().toISOString();
  for (const x of skills) {
    const level = normLevel(x.level);
    const key = skillKey(x.name);
    if (key && level) known[key] = { name: x.name, level, ts };
  }
  try {
    ensureHome();
    fs.writeFileSync(file(), JSON.stringify({ skills: known }, null, 2));
  } catch {
    /* remembering is a convenience; the project log is the record */
  }
}

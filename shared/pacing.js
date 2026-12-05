// Learner proficiency and lesson pacing. Shared by the server (to brief the agent), the story
// builder and the browser (to show how each step was paced).

export const LEVELS = ['beginner', 'intermediate', 'advanced'];

export const LEVEL_LABEL = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced' };

const LEVEL_ALIASES = {
  b: 'beginner', beg: 'beginner', new: 'beginner', novice: 'beginner', none: 'beginner', basic: 'beginner', junior: 'beginner', '1': 'beginner',
  i: 'intermediate', int: 'intermediate', mid: 'intermediate', medium: 'intermediate', some: 'intermediate', comfortable: 'intermediate', '2': 'intermediate',
  a: 'advanced', adv: 'advanced', expert: 'advanced', senior: 'advanced', pro: 'advanced', strong: 'advanced', '3': 'advanced',
};

export function normLevel(v) {
  const t = String(v ?? '').trim().toLowerCase();
  if (LEVELS.includes(t)) return t;
  return LEVEL_ALIASES[t] || null;
}

export const skillKey = (name) => String(name ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** How deep each lesson goes, by the learner's level in the skills a step uses. */
export const DEPTH = {
  beginner: {
    pace: 'Teach from zero',
    brief:
      'Teach from zero. Define every term and acronym at first use, explain any syntax that is new, and introduce one idea at a time. ' +
      'Every concept gets a plain-language explanation, the theory of how it works, and a worked example with concrete values. ' +
      'Trace the real code line by line, show the exact command to run and the output to expect, and give a small guided exercise with hints.',
  },
  intermediate: {
    pace: 'Focus on the why',
    brief:
      'Skip syntax basics. Explain why the design looks like this, the idioms of the tool, the trade-off you made and the pitfalls people hit. ' +
      'New concepts get an explanation and the theory; add worked examples only where the behaviour is non-obvious. ' +
      'Walk through the interesting path in the code and give an exercise that requires applying the pattern to a new case.',
  },
  advanced: {
    pace: 'Trade-offs and edge cases',
    brief:
      'Be brief and skip definitions of standard terms. Spend the words on decisions, rejected alternatives, failure modes, edge cases and what would change at a larger scale. ' +
      'The exercise is a stretch: an extension, a harder edge case, or a design question with a clear way to check the answer.',
  },
};

export const PRIMER_BRIEF =
  'This is a primer: teach the skill itself before the project uses it. Cover installing and running the tool, its core mental model, ' +
  'the handful of commands or APIs this project will rely on, and how to tell when something went wrong. Build a tiny hello-world ' +
  'outside the project code if it helps, then give an exercise with a success check. Close it with complete_ticket like any other step.';

/** The learner's level in one skill, or null when unknown. */
export function levelOf(s, name) {
  return s.learner?.skills?.[skillKey(name)]?.level || null;
}

/** The pace for a ticket: the lowest known level among the skills it exercises. */
export function ticketLevel(s, t) {
  let best = null;
  for (const name of t?.skills || []) {
    const lv = levelOf(s, name);
    if (lv && (best === null || LEVELS.indexOf(lv) < LEVELS.indexOf(best))) best = lv;
  }
  return best;
}

/** Skills in `names` the learner has not rated yet. */
export function unrated(s, names) {
  const seen = new Set();
  return names.filter((n) => {
    const k = skillKey(n);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return !levelOf(s, n);
  });
}

/** Every skill the learner rated, in the order they were first rated. */
export function profileList(s) {
  return Object.values(s.learner?.skills || {});
}

// The contract every multi-agent feature shares: what an agent profile looks like, what a
// ticket's difficulty tier means, and how cost is counted. Pure functions, no I/O, so the
// server, the runner and the browser all read profiles and tiers the same way.
//
// A profile (one entry in ~/.devstory/agents.json):
//   {
//     "id": "opus",                 // the agent id devstory uses (DEVSTORY_AGENT for launched agents)
//     "cli": "claude",              // claude | codex | gemini | agy; omit for agents you only open by hand
//     "model": "claude-opus-5-5",   // passed to the CLI; optional
//     "tier": 3,                    // 1 = cheap and fast, 2 = solid, 3 = strongest
//     "cost": { "inputPerMTok": 5, "outputPerMTok": 25 } | "subscription",
//     "parallel": 1,                // how many tickets the launcher may run on it at once
//     "clients": ["claude-code"],   // MCP client names that count as this agent when opened by hand
//     "experimental": false,        // warn before use (e.g. agy's non-TTY hang)
//     "skipApprovals": false        // opt in to running without permission prompts
//   }

export const TIERS = [1, 2, 3];
export const MAX_TIER = 3;
export const TIER_LABEL = { 1: 'light', 2: 'standard', 3: 'strong' };

/**
 * Default difficulty by ticket type. Contracts and integration go to the strongest agents
 * because a mistake there spreads to every ticket built on top; leaf work goes cheap.
 */
export const TIER_BY_TYPE = {
  foundation: 3, infra: 3, spike: 3, interface: 3, integration: 3,
  implementation: 2, feature: 2, fix: 2, refactor: 2,
  primer: 1, test: 1, docs: 1, chore: 1,
};

export const VENDOR_BY_CLI = { claude: 'anthropic', codex: 'openai', gemini: 'google', agy: 'google' };
export const CLIS = Object.keys(VENDOR_BY_CLI);
// CLIs whose headless mode is known to misbehave; their profiles always count as experimental.
export const EXPERIMENTAL_CLIS = ['agy'];

export function normTier(v) {
  const n = Number(v);
  return TIERS.includes(n) ? n : null;
}

export function defaultTier(type) {
  return TIER_BY_TYPE[type] ?? 2;
}

/** A ticket's planned tier: set explicitly by the planner, else the default for its type. */
export function ticketTier(t) {
  return normTier(t?.tier) ?? defaultTier(t?.type);
}

const slug = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/**
 * Validate one profile. Returns the cleaned profile (or null) and errors written for a person to read.
 * @returns {{ profile: object | null, errors: string[] }}
 */
export function normalizeProfile(raw, where = 'agent') {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { profile: null, errors: [`${where} must be an object like { "id": "opus", "tier": 3 }.`] };
  const id = slug(raw.id);
  if (!id) return { profile: null, errors: [`${where} needs an "id", e.g. "opus" or "codex".`] };
  const at = `Agent "${id}"`;

  const tier = normTier(raw.tier);
  if (!tier) errors.push(`${at}: "tier" must be 1 (light), 2 (standard) or 3 (strong), got ${JSON.stringify(raw.tier)}.`);

  let cli = raw.cli == null || raw.cli === '' ? null : String(raw.cli).trim().toLowerCase();
  if (cli && !CLIS.includes(cli)) {
    errors.push(`${at}: unknown "cli" ${JSON.stringify(raw.cli)}. Use one of ${CLIS.join(', ')}, or leave it out for an agent you open by hand.`);
    cli = null;
  }

  let cost = null;
  if (raw.cost === 'subscription') cost = 'subscription';
  else if (raw.cost && typeof raw.cost === 'object') {
    const inp = num(raw.cost.inputPerMTok);
    const out = num(raw.cost.outputPerMTok);
    if (inp == null || out == null) errors.push(`${at}: "cost" needs inputPerMTok and outputPerMTok as dollars per million tokens, or the word "subscription".`);
    else cost = { inputPerMTok: inp, outputPerMTok: out };
  } else if (raw.cost != null) {
    errors.push(`${at}: "cost" must be { "inputPerMTok": n, "outputPerMTok": n } or "subscription".`);
  }

  let parallel = 1;
  if (raw.parallel != null) {
    const p = Number(raw.parallel);
    if (Number.isInteger(p) && p >= 1) parallel = p;
    else errors.push(`${at}: "parallel" must be a whole number of 1 or more.`);
  }

  if (errors.length) return { profile: null, errors };
  return {
    profile: {
      id,
      cli,
      vendor: String(raw.vendor || VENDOR_BY_CLI[cli] || 'other').toLowerCase(),
      model: raw.model ? String(raw.model).trim() : '',
      tier,
      cost,
      parallel,
      clients: (Array.isArray(raw.clients) ? raw.clients : []).map(slug).filter(Boolean),
      experimental: Boolean(raw.experimental) || EXPERIMENTAL_CLIS.includes(cli),
      skipApprovals: Boolean(raw.skipApprovals),
    },
    errors: [],
  };
}

/** Validate a list of profiles. Invalid entries are reported and skipped; the rest still load. */
export function normalizeProfiles(list) {
  const errors = [];
  const profiles = [];
  if (!Array.isArray(list)) return { profiles, errors: ['"agents" must be a list of agent profiles.'] };
  const seen = new Set();
  list.forEach((raw, i) => {
    const r = normalizeProfile(raw, `agents[${i}]`);
    errors.push(...r.errors);
    if (!r.profile) return;
    if (seen.has(r.profile.id)) return errors.push(`Agent "${r.profile.id}" is listed twice; keeping the first.`);
    seen.add(r.profile.id);
    profiles.push(r.profile);
  });
  return { profiles, errors };
}

/** The profile for an agent id: an exact id match, else a profile that lists it as one of its MCP clients. */
export function profileFor(profiles, agentId) {
  const id = slug(agentId);
  if (!id) return null;
  return profiles.find((p) => p.id === id) || profiles.find((p) => p.clients.includes(id)) || null;
}

/**
 * Dollar cost of one attempt. A cost the CLI reported wins; otherwise estimate from the
 * profile's price table. Subscriptions and unknown prices give null (tokens are still counted).
 */
export function costUsd(profile, usage = {}) {
  if (num(usage.costUsd) != null) return usage.costUsd;
  const price = profile?.cost;
  if (!price || price === 'subscription') return null;
  const inTok = num(usage.inputTokens) ?? 0;
  const outTok = num(usage.outputTokens) ?? 0;
  return (inTok * price.inputPerMTok + outTok * price.outputPerMTok) / 1e6;
}

// Who is acting: every MCP session and hook event belongs to an agent.
// The launcher (`devstory run`) sets DEVSTORY_AGENT to a profile id, so a launched agent
// is always named exactly. An agent the user opens by hand is named by its MCP client
// (initialize → clientInfo.name, e.g. "claude-code", "codex-mcp-client").
// The instance tells two sessions of the same agent apart: one MCP server process per session.

export const DEFAULT_AGENT = 'agent';

const slug = (v) =>
  String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);

/**
 * @param {{ env?: Record<string, string | undefined>, clientInfo?: { name?: string, version?: string } | null, pid?: number }} [opts]
 * @returns {{ id: string, instance: string, client: string }}
 */
export function resolveAgent({ env = process.env, clientInfo = null, pid = process.pid } = {}) {
  const client = clientInfo?.name ? `${clientInfo.name}${clientInfo.version ? ` ${clientInfo.version}` : ''}` : '';
  const id = slug(env.DEVSTORY_AGENT) || slug(clientInfo?.name) || DEFAULT_AGENT;
  return { id, instance: `${id}:${pid}`, client };
}

/** For hooks: the agent and ticket the launcher assigned to this process, if any. */
export function agentFromEnv(env = process.env) {
  return {
    agent: slug(env.DEVSTORY_AGENT) || undefined,
    ticketId: String(env.DEVSTORY_TICKET || '').trim().toUpperCase() || undefined,
  };
}

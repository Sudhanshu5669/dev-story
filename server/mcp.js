// Minimal, dependency-free MCP server over stdio (newline-delimited JSON-RPC 2.0).
// Implements initialize, ping, tools/*, prompts/*. stdout carries protocol only.

import readline from 'node:readline';

const KNOWN_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

export function serveStdio({ name, version, instructions, tools, prompts = [], input = process.stdin, output = process.stdout, onClose, onInitialize }) {
  const toolMap = new Map(tools.map((t) => [t.name, t]));
  const promptMap = new Map(prompts.map((p) => [p.name, p]));
  const send = (msg) => output.write(JSON.stringify(msg) + '\n');
  const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
  const error = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });
  let queue = Promise.resolve();

  async function handle(msg) {
    if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      if (msg && msg.id !== undefined && msg.method === undefined) return; // a response to us; we never send requests
      return error(msg?.id ?? null, -32600, 'Invalid Request');
    }
    const { id, method, params = {} } = msg;
    const isNotification = id === undefined || id === null;
    try {
      switch (method) {
        case 'initialize': {
          onInitialize?.(params); // e.g. learn who the client is from params.clientInfo
          const requested = params.protocolVersion;
          return reply(id, {
            protocolVersion: KNOWN_VERSIONS.includes(requested) ? requested : KNOWN_VERSIONS[0],
            capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } },
            serverInfo: { name, version },
            instructions,
          });
        }
        case 'ping':
          return reply(id, {});
        case 'tools/list':
          return reply(id, {
            tools: tools.map(({ name: n, description, inputSchema }) => ({ name: n, description, inputSchema })),
          });
        case 'tools/call': {
          const tool = toolMap.get(params.name);
          if (!tool) return error(id, -32602, `Unknown tool: ${params.name}`);
          // Run tool calls one at a time: they read-then-append the log, and parallel
          // calls (e.g. two add_tickets) would otherwise allocate the same ticket id.
          const run = queue.then(() => tool.handler(params.arguments || {}));
          queue = run.catch(() => {});
          let result;
          try {
            result = await run;
          } catch (err) {
            result = { content: [{ type: 'text', text: `devstory error: ${err?.message || err}` }], isError: true };
          }
          return reply(id, result);
        }
        case 'prompts/list':
          return reply(id, {
            prompts: prompts.map(({ name: n, description, arguments: a }) => ({ name: n, description, arguments: a || [] })),
          });
        case 'prompts/get': {
          const p = promptMap.get(params.name);
          if (!p) return error(id, -32602, `Unknown prompt: ${params.name}`);
          return reply(id, { description: p.description, messages: p.render(params.arguments || {}) });
        }
        case 'resources/list':
          return reply(id, { resources: [] });
        case 'resources/templates/list':
          return reply(id, { resourceTemplates: [] });
        default:
          if (method.startsWith('notifications/')) return; // initialized, cancelled, ...
          if (!isNotification) return error(id, -32601, `Method not found: ${method}`);
      }
    } catch (err) {
      if (!isNotification) error(id, -32603, err?.message || 'Internal error');
    }
  }

  const rl = readline.createInterface({ input, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const text = line.trim();
    if (!text) return;
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return error(null, -32700, 'Parse error');
    }
    if (Array.isArray(msg)) msg.forEach(handle);
    else handle(msg);
  });
  rl.on('close', () => (onClose ? onClose() : process.exit(0)));
  return rl;
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = path.join(ROOT, 'cli', 'devstory.js');

export function tmpDir(name = 'devstory-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), name));
}

/** Spawn the MCP server against a temp project and talk JSON-RPC to it. */
export function mcpClient(projectDir, home, extraEnv = {}) {
  const { DEVSTORY_AGENT, DEVSTORY_TICKET, ...baseEnv } = process.env; // tests choose their own identity
  const child = spawn(process.execPath, [BIN, 'mcp'], {
    cwd: projectDir,
    env: { ...baseEnv, DEVSTORY_ROOT: projectDir, CLAUDE_PROJECT_DIR: projectDir, DEVSTORY_HOME: home, DEVSTORY_NO_HUB: '1', DEVSTORY_AUTO_OPEN: '0', ...extraEnv },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  let stderr = '';
  const pending = new Map();
  let nextId = 1;
  child.stderr.on('data', (d) => (stderr += d));
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line); // throws if anything non-JSON leaks onto stdout
      pending.get(msg.id)?.(msg);
      pending.delete(msg.id);
    }
  });
  const request = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => reject(new Error(`timeout waiting for ${method}; stderr: ${stderr}`)), 10_000);
      pending.set(id, (msg) => {
        clearTimeout(timer);
        resolve(msg);
      });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  const call = async (name, args = {}) => {
    const r = await request('tools/call', { name, arguments: args });
    return { text: r.result.content.map((c) => c.text).join('\n'), isError: Boolean(r.result.isError) };
  };
  const close = () =>
    new Promise((resolve) => {
      // If the server already died (e.g. it crashed on startup), 'exit' has fired and won't fire again.
      if (child.exitCode !== null || child.signalCode !== null) return resolve(child.exitCode);
      child.once('exit', resolve);
      child.stdin.end();
    });
  return { request, call, close, child };
}

/** Run a hook script with a JSON payload on stdin. */
export function runHook(script, payload, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'hooks', script)], {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('exit', (code) => resolve({ code, out, err }));
    child.stdin.end(JSON.stringify(payload));
  });
}

export const TTS_RESEARCH = {
  use_case: 'A voicebot that speaks replies on live phone calls; first audio must start within ~300 ms',
  questions: ['Stream or buffer?', 'How do vendors differ?'],
  findings: [
    { topic: 'Latency', insight: 'Both vendors stream audio chunks; time to first chunk dominates perceived latency.', source: 'https://elevenlabs.io/docs' },
    { topic: 'Formats', insight: 'Vendors return different codecs, so a conversion step is needed.' },
  ],
  options: [{ name: 'ports & adapters', verdict: 'chosen', why: 'two vendors behind one contract' }, { name: 'call SDKs directly', verdict: 'rejected' }],
  recommendation: 'One TTSProvider contract, one adapter per vendor, picked by config.',
  stack: ['Python', 'HTTP APIs'],
};

export const TTS_PLAN = {
  goal: 'Write a voicebot TTS adapter with ElevenLabs and Azure providers',
  stack: ['Python', 'HTTP APIs'],
  summary: 'A TTSProvider contract with one adapter per vendor, a registry that picks one from config, and contract tests every adapter must pass.',
  architecture: {
    style: 'ports & adapters',
    modules: [
      { name: 'config', responsibility: 'Load and validate provider credentials' },
      { name: 'tts', responsibility: 'The TTS contract, shared types, errors and registry', depends_on: ['config'] },
      { name: 'tts-elevenlabs', responsibility: 'ElevenLabs adapter', depends_on: ['tts'] },
      { name: 'tts-azure', responsibility: 'Azure adapter', depends_on: ['tts'] },
    ],
    decisions: [{ title: 'Streaming first', choice: 'stream() is the primary API', alternatives: ['buffer whole clips'], why: 'first-word latency' }],
  },
  tickets: [
    { key: 'config', title: 'Load provider credentials from env', type: 'foundation', module: 'config', acceptance: ['missing keys fail fast'], estimate: 'S', skills: ['Python'] },
    { key: 'base', title: 'Define TTSProvider base class', type: 'interface', module: 'tts', acceptance: ['abstract stream()'], concepts: ['abstract base class'], skills: ['Python'] },
    { key: 'eleven', title: 'Implement ElevenLabs provider', type: 'implementation', module: 'tts-elevenlabs', depends_on: ['config', 'base'], acceptance: ['streams chunks'], skills: ['Python', 'HTTP APIs'] },
    { key: 'azure', title: 'Implement Azure provider', type: 'implementation', module: 'tts-azure', depends_on: ['config', 'base'], acceptance: ['streams chunks'], skills: ['Python', 'HTTP APIs'] },
    { key: 'registry', title: 'Provider registry selected by config', type: 'integration', module: 'tts', depends_on: ['eleven', 'azure'], acceptance: ['unknown name raises'] },
    { key: 'contract-tests', title: 'Contract tests for every provider', type: 'test', module: 'tts', depends_on: ['registry'], acceptance: ['both providers pass'] },
  ],
};

// Runs `devstory run` from the board. The hub owns at most one run per project and executes it
// in its own process: runBoard() takes an AbortController's signal, and aborting it kills every
// agent it launched (launch.js kills whole process trees, taskkill /T on Windows). A separate
// `devstory run` child process couldn't be stopped that cleanly: Windows has no SIGINT to send it.
//
// Output: runBoard reports progress through out(line). Each line goes into a ring buffer, so a
// board opened mid-run can catch up, and out to every open board over the project's SSE stream.
// Ticket progress needs nothing extra: the runner writes events to the log, which the hub
// already watches and streams.
//
//   const runs = createRunManager({ broadcast })
//   runs.preview(entry, opts) -> { lines }           who would get each ready ticket; changes nothing
//   runs.start(entry, opts)   -> status              throws RunError if already running / no agents
//   runs.stop(entry)          -> status
//   runs.status(entry)        -> { state, options, startedAt, finishedAt, result, error, lines }
//   runs.active()             -> how many runs are going (the hub stays awake while > 0)
//   runs.stopAll()                                   on hub shutdown

export const MAX_LINES = 500;
export const LIMITS = { maxParallel: [1, 8], timeoutMinutes: [1, 240], maxAttempts: [1, 20] };

export class RunError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Options from the browser, checked: anything missing gets runBoard's default. */
export function parseRunOptions(body = {}) {
  const opts = { maxParallel: 1, review: Boolean(body.review) };
  for (const [key, [lo, hi]] of Object.entries(LIMITS)) {
    const v = body[key];
    if (v == null || v === '') continue;
    const n = Number(v);
    if (!Number.isInteger(n) || n < lo || n > hi) throw new RunError(`${key} must be a whole number from ${lo} to ${hi}, got ${JSON.stringify(v)}.`);
    opts[key] = n;
  }
  return opts;
}

/** The real dependencies, loaded lazily so a hub that never runs anything doesn't import the runner. */
async function realDeps() {
  const [{ runBoard }, { loadProfiles }, { makeReviewer }, { Store }] = await Promise.all([
    import('./run.js'),
    import('./agent-profiles.js'),
    import('./review.js'),
    import('./store.js'),
    import('./adapters/all.js'), // registers the CLI adapters
  ]);
  return { runBoard, loadProfiles, makeReviewer, Store };
}

/**
 * @param {object} o
 * @param {(entry, event: string, data) => void} o.broadcast   send an SSE event to a project's boards
 * @param {() => Promise<object>} [o.deps]                       replaceable in tests
 */
export function createRunManager({ broadcast, deps = realDeps }) {
  const runs = new Map(); // project id -> run record

  const record = (entry) => {
    if (!runs.has(entry.id)) runs.set(entry.id, { state: 'idle', options: null, startedAt: null, finishedAt: null, result: null, error: null, lines: [], ac: null });
    return runs.get(entry.id);
  };

  const status = (entry) => {
    const r = record(entry);
    return { state: r.state, options: r.options, startedAt: r.startedAt, finishedAt: r.finishedAt, result: r.result, error: r.error, lines: r.lines };
  };

  const changed = (entry) => {
    const { lines, ...rest } = status(entry);
    broadcast(entry, 'run', { kind: 'state', ...rest });
  };

  /** out() for one run: split multi-line messages, keep the last MAX_LINES, tell open boards. */
  const writer = (entry, r) => (text) => {
    for (const line of String(text).split(/\r?\n/)) {
      r.lines.push(line);
      if (r.lines.length > MAX_LINES) r.lines.splice(0, r.lines.length - MAX_LINES);
      broadcast(entry, 'run', { kind: 'line', line });
    }
  };

  async function loadAgents(d) {
    const loaded = d.loadProfiles();
    if (!loaded.profiles.some((p) => p.cli)) {
      throw new RunError(`No launchable agents. Add agents with a "cli" to ${loaded.file || '~/.devstory/agents.json'} (run \`devstory agents init\`).`, 409);
    }
    return loaded;
  }

  async function preview(entry, body) {
    const opts = parseRunOptions(body);
    const d = await deps();
    const loaded = await loadAgents(d);
    const lines = loaded.errors.map((e) => `agents.json: ${e}`);
    await d.runBoard({ root: entry.root, profiles: loaded.profiles, dryRun: true, maxParallel: opts.maxParallel, out: (l) => lines.push(...String(l).split(/\r?\n/)) });
    return { lines };
  }

  async function start(entry, body) {
    const r = record(entry);
    if (r.state !== 'idle') throw new RunError('A run is already going for this project. Stop it first.', 409);
    const opts = parseRunOptions(body);
    const d = await deps();
    const loaded = await loadAgents(d);
    if (r.state !== 'idle') throw new RunError('A run is already going for this project. Stop it first.', 409); // started while we loaded

    const ac = new AbortController();
    Object.assign(r, { state: 'running', options: opts, startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null, lines: [], ac });
    const out = writer(entry, r);
    for (const e of loaded.errors) out(`agents.json: ${e}`);
    const timeoutMs = opts.timeoutMinutes ? opts.timeoutMinutes * 60_000 : undefined;
    const review = opts.review
      ? d.makeReviewer({ root: entry.root, store: new d.Store(entry.root), profiles: loaded.profiles, timeoutMs, out })
      : null;
    changed(entry);

    // Not awaited: the HTTP request returns at once and the run carries on in the background.
    d.runBoard({ root: entry.root, profiles: loaded.profiles, review, maxParallel: opts.maxParallel, maxAttempts: opts.maxAttempts, timeoutMs, signal: ac.signal, out })
      .then((result) => {
        r.result = result;
      })
      .catch((err) => {
        r.error = err.message;
        out(`devstory run failed: ${err.message}`);
      })
      .finally(() => {
        Object.assign(r, { state: 'idle', ac: null, finishedAt: new Date().toISOString() });
        changed(entry);
      });
    return status(entry);
  }

  function stop(entry) {
    const r = record(entry);
    if (r.state !== 'running') return status(entry);
    r.state = 'stopping';
    writer(entry, r)('Stopping: killing running agents...');
    r.ac.abort();
    changed(entry);
    return status(entry);
  }

  return {
    preview,
    start,
    stop,
    status,
    active: () => [...runs.values()].filter((r) => r.state !== 'idle').length,
    stopAll: () => runs.forEach((r) => r.ac?.abort()),
  };
}

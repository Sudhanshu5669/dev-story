// Measuring how big an edit was, and keeping a short snippet of it for the story's code tour.

const SNIPPET_CHARS = 2400;
const SNIPPET_LINES = 60;

const lines = (s) => (typeof s === 'string' && s.length ? s.replace(/\n$/, '').split('\n') : []);

/** Line-level change size for replacing `a` with `b`: trim the common head and tail, count the rest. */
export function diffSize(a, b) {
  const x = lines(a);
  const y = lines(b);
  let head = 0;
  while (head < x.length && head < y.length && x[head] === y[head]) head++;
  let tail = 0;
  while (tail < x.length - head && tail < y.length - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  return { added: y.length - head - tail, removed: x.length - head - tail };
}

function fromPatch(patch) {
  let added = 0, removed = 0;
  for (const hunk of patch || []) {
    for (const l of hunk.lines || []) {
      if (l.startsWith('+')) added++;
      else if (l.startsWith('-')) removed++;
    }
  }
  return { added, removed };
}

function clip(text) {
  if (!text) return '';
  const ls = text.split('\n');
  let out = ls.slice(0, SNIPPET_LINES).join('\n');
  if (out.length > SNIPPET_CHARS) out = out.slice(0, SNIPPET_CHARS);
  return out.length < text.length ? `${out}\nâ€¦` : out;
}

export function measure(toolName, input = {}, response = {}) {
  const patch = response && Array.isArray(response.structuredPatch) && response.structuredPatch.length ? fromPatch(response.structuredPatch) : null;
  switch (toolName) {
    case 'Write':
      return {
        ...(patch || { added: lines(input.content).length, removed: 0 }),
        created: response?.type === 'create',
        snippet: clip(input.content),
      };
    case 'Edit':
      return { ...(patch || diffSize(input.old_string, input.new_string)), snippet: clip(input.new_string) };
    case 'MultiEdit': {
      const edits = Array.isArray(input.edits) ? input.edits : [];
      const sum = edits.map((e) => diffSize(e.old_string, e.new_string)).reduce((a, b) => ({ added: a.added + b.added, removed: a.removed + b.removed }), { added: 0, removed: 0 });
      return { ...(patch || sum), snippet: clip(edits.map((e) => e.new_string).filter(Boolean).join('\n// â€¦\n')) };
    }
    case 'NotebookEdit':
      return { added: lines(input.new_source).length, removed: 0, snippet: clip(input.new_source) };
    default:
      return { added: 0, removed: 0, snippet: '' };
  }
}

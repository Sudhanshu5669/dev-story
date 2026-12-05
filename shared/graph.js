// Dependency-graph helpers. Pure functions, shared by the server, the hooks and the browser UI.

/** How "low" in the stack a ticket type sits. Lower ranks are built first when dependencies allow. */
export const TYPE_RANK = {
  primer: -1, // a lesson on a skill the learner is new to, taught before the project first uses it
  foundation: 0,
  infra: 0,
  spike: 1,
  interface: 2,
  implementation: 3,
  feature: 3,
  fix: 3,
  refactor: 3,
  integration: 4,
  test: 5,
  docs: 6,
  chore: 6,
};

export const TICKET_TYPES = Object.keys(TYPE_RANK);

/**
 * Find one dependency cycle.
 * @param {string[]} ids
 * @param {(id: string) => string[] | undefined} depsOf
 * @returns {string[] | null} e.g. ["A","B","A"] meaning A depends on B depends on A
 */
export function findCycle(ids, depsOf) {
  const WHITE = 0, GREY = 1, BLACK = 2;
  const color = new Map(ids.map((id) => [id, WHITE]));
  for (const start of ids) {
    if (color.get(start) !== WHITE) continue;
    const stack = [[start, 0]];
    color.set(start, GREY);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const deps = (depsOf(top[0]) || []).filter((d) => color.has(d));
      if (top[1] < deps.length) {
        const next = deps[top[1]++];
        if (color.get(next) === GREY) {
          const path = stack.map(([n]) => n);
          return [...path.slice(path.indexOf(next)), next];
        }
        if (color.get(next) === WHITE) {
          color.set(next, GREY);
          stack.push([next, 0]);
        }
      } else {
        color.set(top[0], BLACK);
        stack.pop();
      }
    }
  }
  return null;
}

/**
 * Topological order (dependencies first). Among tickets that are ready at the same time,
 * lower rank wins, then original position. Nodes caught in a cycle are appended at the end.
 */
export function topoOrder(ids, depsOf, rankOf = () => 0) {
  const idSet = new Set(ids);
  const index = new Map(ids.map((id, i) => [id, i]));
  const indeg = new Map(ids.map((id) => [id, 0]));
  const dependents = new Map(ids.map((id) => [id, []]));
  for (const id of ids) {
    for (const d of new Set(depsOf(id) || [])) {
      if (!idSet.has(d) || d === id) continue;
      indeg.set(id, indeg.get(id) + 1);
      dependents.get(d).push(id);
    }
  }
  const cmp = (a, b) => rankOf(a) - rankOf(b) || index.get(a) - index.get(b);
  const ready = ids.filter((id) => indeg.get(id) === 0);
  const out = [];
  while (ready.length) {
    ready.sort(cmp);
    const id = ready.shift();
    out.push(id);
    for (const dep of dependents.get(id)) {
      indeg.set(dep, indeg.get(dep) - 1);
      if (indeg.get(dep) === 0) ready.push(dep);
    }
  }
  if (out.length < ids.length) {
    const seen = new Set(out);
    for (const id of ids) if (!seen.has(id)) out.push(id);
  }
  return out;
}

/** Longest-path depth from the roots, used to lay the dependency graph out in columns. */
export function depths(ids, depsOf) {
  const set = new Set(ids);
  const depth = new Map();
  for (const id of topoOrder(ids, depsOf)) {
    let d = 0;
    for (const dep of depsOf(id) || []) {
      if (set.has(dep) && depth.has(dep)) d = Math.max(d, depth.get(dep) + 1);
    }
    depth.set(id, d);
  }
  return depth;
}

/** True when `from` depends (directly or transitively) on `to`. */
export function reaches(from, to, depsOf) {
  const seen = new Set();
  const stack = [...(depsOf(from) || [])];
  while (stack.length) {
    const id = stack.pop();
    if (id === to) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    stack.push(...(depsOf(id) || []));
  }
  return false;
}

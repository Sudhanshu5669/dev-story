// The build orb: the project drawn as a sphere sliced into one band per step, in build order
// (first step at the top). Finished steps glow, hottest at the top like a cooling ember; the step
// being built pulses; steps still waiting are a faint outline of what is left to build.

const HEAT = [
  [255, 236, 214], // cream
  [255, 181, 71], // flare
  [255, 91, 31], // ember
  [200, 50, 30], // blood
  [120, 22, 26], // deep
];

function heat(t) {
  const x = Math.min(1, Math.max(0, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(x));
  const f = x - i;
  const c = HEAT[i].map((v, k) => Math.round(v + (HEAT[i + 1][k] - v) * f));
  return `rgb(${c.join(' ')})`;
}

const seen = new Set();
const MAX_BANDS = 40;

/**
 * @param {string[]} steps  board column of each step in build order: backlog | ready | in_progress | blocked | done
 * @param {{ size?: number, key?: string, label?: string }} opts  `key` plays the entrance animation once per orb
 */
export function orb(steps, { size = 120, key = '', label = '' } = {}) {
  let list = steps.length ? steps : ['backlog'];
  if (list.length > MAX_BANDS) {
    // squeeze long plans: each band summarises a run of steps, showing its least finished state
    const per = list.length / MAX_BANDS;
    const order = ['in_progress', 'blocked', 'ready', 'backlog', 'done'];
    list = Array.from({ length: MAX_BANDS }, (_, b) => {
      const run = list.slice(Math.floor(b * per), Math.floor((b + 1) * per));
      return order.find((o) => run.includes(o)) || 'done';
    });
  }
  const n = list.length;
  const r = size / 2;
  const pad = size * 0.03;
  const slot = (size - pad * 2) / n;
  const thick = Math.max(1, slot * (n > 20 ? 0.72 : 0.6));
  const enter = key && !seen.has(key);
  if (enter) seen.add(key);

  const bands = list.map((st, i) => {
    const cy = pad + slot * (i + 0.5);
    const dy = cy - r;
    const half = Math.sqrt(Math.max(0, r * r - dy * dy)) * 0.94;
    const drift = Math.sin(i * 1.9) * size * 0.018; // the slight sideways shear of a sliced sphere
    const fill = st === 'done' ? heat(n === 1 ? 0.25 : (i / (n - 1)) * 0.85) : '';
    return `<ellipse class="orb-b b-${st}" style="--i:${i}" cx="${(r + drift).toFixed(2)}" cy="${cy.toFixed(2)}" rx="${Math.max(0.5, half).toFixed(2)}" ry="${(thick / 2).toFixed(2)}"${fill ? ` fill="${fill}"` : ''}/>`;
  });

  const id = `orb-smear-${Math.round(size)}`;
  const blur = `${(size * 0.022).toFixed(2)} ${(size * 0.0035).toFixed(2)}`;
  return `<svg class="orb${enter ? ' orb-enter' : ''}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" ${label ? `role="img" aria-label="${label}"` : 'aria-hidden="true"'}>
    <defs><filter id="${id}" x="-15%" y="-40%" width="130%" height="180%"><feGaussianBlur stdDeviation="${blur}"/></filter></defs>
    <g filter="url(#${id})">${bands.join('')}</g>
  </svg>`;
}

/** Plain-language summary for screen readers and tooltips. */
export function orbLabel(steps) {
  const done = steps.filter((s) => s === 'done').length;
  return `${done} of ${steps.length} steps built`;
}

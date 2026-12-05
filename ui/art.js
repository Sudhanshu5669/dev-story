// Cover art: a grainy, blurred flowing shape per project, generated from a seed.
// Real SVG artwork (blur + film grain inside the image), used for project covers and the story cover.

const PALETTES = [
  { bg: '#120C0D', a: '#C8A8F0', b: '#FF8A3D', c: '#FF4D1A' },
  { bg: '#0E0B0C', a: '#FFD9A8', b: '#FF6A2B', c: '#9E2418' },
  { bg: '#EFE8DE', a: '#3B4FD8', b: '#FF5A3C', c: '#FFC24A' },
  { bg: '#100D12', a: '#7C6CF0', b: '#E8483A', c: '#FFB347' },
  { bg: '#ECE5DA', a: '#1C1416', b: '#E86A2E', c: '#F4C06A' },
];

function rng(seed) {
  let h = 2166136261;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let n = 0;

/** A full-bleed SVG: one or two thick blurred ribbons on a flat ground, with grain baked in. */
export function cover(seed, { width = 400, height = 300, palette } = {}) {
  const r = rng(seed);
  const p = palette != null ? PALETTES[palette] : PALETTES[Math.floor(r() * PALETTES.length)];
  const id = `cv${++n}`;
  const W = width, H = height;
  const pt = (x, y) => `${(x * W).toFixed(1)},${(y * H).toFixed(1)}`;
  // an S-shaped ribbon crossing the frame, different for every seed
  const x0 = 0.1 + r() * 0.3, x1 = 0.55 + r() * 0.35;
  const ribbon = `M${pt(x0 - 0.2, -0.1)} C${pt(x1 + 0.2, 0.25 + r() * 0.1)} ${pt(x0 - 0.15, 0.55 + r() * 0.15)} ${pt(x1, 1.1)}`;
  const wisp = `M${pt(-0.1, 0.3 + r() * 0.4)} C${pt(0.3, r() * 0.3)} ${pt(0.6, 0.7 + r() * 0.3)} ${pt(1.1, 0.2 + r() * 0.5)}`;
  const thick = Math.min(W, H) * (0.28 + r() * 0.12);
  const blur = Math.min(W, H) * 0.09;
  return `<svg class="cover" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${p.a}"/><stop offset=".55" stop-color="${p.b}"/><stop offset="1" stop-color="${p.c}"/>
      </linearGradient>
      <filter id="${id}b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="${blur.toFixed(1)}"/></filter>
      <filter id="${id}n" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch" result="noise"/>
        <feColorMatrix in="noise" type="saturate" values="0" result="mono"/>
        <feComponentTransfer in="mono" result="grain"><feFuncA type="table" tableValues="0 .55"/></feComponentTransfer>
        <feBlend in="SourceGraphic" in2="grain" mode="overlay"/>
      </filter>
    </defs>
    <g filter="url(#${id}n)">
      <rect width="${W}" height="${H}" fill="${p.bg}"/>
      <g filter="url(#${id}b)" fill="none" stroke-linecap="round">
        <path d="${wisp}" stroke="${p.a}" stroke-width="${(thick * 0.35).toFixed(1)}" opacity=".55"/>
        <path d="${ribbon}" stroke="url(#${id}g)" stroke-width="${thick.toFixed(1)}"/>
      </g>
    </g>
  </svg>`;
}

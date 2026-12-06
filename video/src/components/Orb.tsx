import { useCurrentFrame } from 'remotion';
import { HEAT } from '../theme';
import { clamp, ease } from '../lib';
import { interpolate } from 'remotion';

function heat(t: number) {
  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = Math.min(1, Math.max(0, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(x));
  const a = hex(HEAT[i]);
  const b = hex(HEAT[i + 1]);
  const k = x - i;
  return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`;
}

/**
 * The build orb from the board (ui/orb.js): a sphere sliced into one band per step, finished steps
 * glowing hottest at the top. Bands sweep in from alternating sides starting at `start`.
 */
export const Orb: React.FC<{ size: number; bands?: number; start?: number; stagger?: number; glow?: number }> = ({
  size,
  bands = 12,
  start = 0,
  stagger = 2.2,
  glow = 1,
}) => {
  const f = useCurrentFrame();
  const r = size / 2;
  const pad = size * 0.03;
  const slot = (size - pad * 2) / bands;
  const thick = slot * 0.6;
  const breathe = 1 + Math.sin(f / 22) * 0.012;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible', transform: `scale(${breathe})` }}>
      <defs>
        <filter id={`smear-${size}`} x="-20%" y="-50%" width="140%" height="200%">
          <feGaussianBlur stdDeviation={`${size * 0.022} ${size * 0.0035}`} />
        </filter>
        <filter id={`bloom-${size}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation={size * 0.08} />
        </filter>
      </defs>
      {[0, 1].map((layer) => (
        <g key={layer} filter={`url(#${layer ? `smear-${size}` : `bloom-${size}`})`} opacity={layer ? 1 : 0.55 * glow}>
          {Array.from({ length: bands }, (_, i) => {
            const p = interpolate(f, [start + i * stagger, start + i * stagger + 18], [0, 1], { ...clamp, easing: ease });
            const cy = pad + slot * (i + 0.5);
            const dy = cy - r;
            const half = Math.sqrt(Math.max(0, r * r - dy * dy)) * 0.94;
            const drift = Math.sin(i * 1.9) * size * 0.018;
            const side = i % 2 ? 1 : -1;
            return (
              <ellipse
                key={i}
                cx={r + drift + side * (1 - p) * size * 0.6}
                cy={cy}
                rx={Math.max(0.5, half * (0.4 + 0.6 * p))}
                ry={thick / 2}
                fill={heat((i / (bands - 1)) * 0.85)}
                opacity={p}
              />
            );
          })}
        </g>
      ))}
    </svg>
  );
};

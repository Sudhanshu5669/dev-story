import { interpolate, useCurrentFrame } from 'remotion';
import { clamp, easeInOut } from '../lib';

/** A pointer that glides between waypoints [frame, x, y, click?] and ripples when it clicks. */
export const Cursor: React.FC<{ path: [number, number, number, boolean?][]; start?: number }> = ({ path, start = 0 }) => {
  const f = useCurrentFrame();
  if (f < start) return null;
  let x = path[0][1];
  let y = path[0][2];
  for (let i = 1; i < path.length; i++) {
    const [t, px, py] = path[i];
    const [t0] = path[i - 1];
    const travel = Math.min(16, t - t0);
    const p = interpolate(f, [t - travel, t], [0, 1], { ...clamp, easing: easeInOut });
    x += (px - path[i - 1][1]) * p;
    y += (py - path[i - 1][2]) * p;
  }
  const clicks = path.filter((w) => w[3]);
  const press = clicks.reduce((m, [t]) => Math.max(m, f >= t && f < t + 8 ? 1 - (f - t) / 8 : 0), 0);
  return (
    <>
      {clicks.map(([t, cx, cy]) =>
        f >= t && f < t + 26 ? (
          <div
            key={t}
            style={{
              position: 'absolute',
              left: cx - 30,
              top: cy - 30,
              width: 60,
              height: 60,
              borderRadius: 30,
              border: '2px solid rgba(255,255,255,.7)',
              transform: `scale(${0.3 + ((f - t) / 26) * 1.2})`,
              opacity: 1 - (f - t) / 26,
              zIndex: 40,
            }}
          />
        ) : null,
      )}
      <svg width="34" height="34" viewBox="0 0 24 24" style={{ position: 'absolute', left: x - 4, top: y - 2, zIndex: 41, transform: `scale(${1 - press * 0.12})`, filter: 'drop-shadow(0 4px 8px rgba(0,0,0,.6))' }}>
        <path d="M4 2l15 11-6.5 1.2L16 21l-3 1.4-3.4-6.9L5 19.5z" fill="#fff" stroke="#111" strokeWidth="1.2" strokeLinejoin="round" />
      </svg>
    </>
  );
};

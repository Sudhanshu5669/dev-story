import { useCurrentFrame } from 'remotion';
import { C, F } from '../theme';
import { prog, rise } from '../lib';
import { Spectral, split } from './Glass';

/** Section label + headline, top-left, the same in every feature scene. */
export const Kicker: React.FC<{ n: string; label: string; title: string; at?: number; top?: number }> = ({ n, label, title, at = 0, top = 90 }) => {
  const f = useCurrentFrame();
  const a = prog(f, at, 16);
  const b = prog(f, at + 4, 18);
  return (
    <div style={{ position: 'absolute', left: 120, top, zIndex: 10 }}>
      <div style={{ ...rise(a, 14), display: 'flex', alignItems: 'center', gap: 14, fontFamily: F.mono, fontSize: 19, letterSpacing: 2.4, color: C.text3, textTransform: 'uppercase' }}>
        <Spectral style={{ fontWeight: 600 }}>{n}</Spectral>
        <span style={{ width: 28, height: 1, background: C.line2 }} />
        <span>{label}</span>
      </div>
      <div
        style={{
          ...rise(b, 22),
          textShadow: split(b, 10),
          marginTop: 16,
          fontFamily: F.sans,
          fontWeight: 620,
          fontSize: 58,
          letterSpacing: -2,
          lineHeight: 1.05,
          color: C.text,
          maxWidth: 1600,
        }}
      >
        {title}
      </div>
    </div>
  );
};


import { C, F } from '../theme';
import { prog, rise, useLayout, useSceneFrame } from '../lib';
import { Spectral, split } from './Glass';

/** Section label + headline, top-left, the same in every feature scene. */
export const Kicker: React.FC<{ n: string; label: string; title: string; at?: number; top?: number }> = ({ n, label, title, at = 0, top = 90 }) => {
  const f = useSceneFrame();
  const a = prog(f, at, 16);
  const b = prog(f, at + 4, 18);
  // on a phone the headline sits in the band above the stage, big
  const L = useLayout();
  const v = L.vertical ? L.toStage(70, 250, 74) : null;
  const k = v ? 1.35 / L.s : 1; // label scale
  return (
    <div style={{ position: 'absolute', left: v ? v.left : 120, top: v ? v.top : top, width: v ? v.width : undefined, zIndex: 10 }}>
      <div style={{ ...rise(a, 14), display: 'flex', alignItems: 'center', gap: 14, fontFamily: F.mono, fontSize: 19 * k, letterSpacing: 2.4 * k, color: C.text3, textTransform: 'uppercase' }}>
        <Spectral style={{ fontWeight: 600 }}>{n}</Spectral>
        <span style={{ width: 28, height: 1, background: C.line2 }} />
        <span>{label}</span>
      </div>
      <div
        style={{
          ...rise(b, 22),
          textShadow: split(b, 10),
          marginTop: 16 * k,
          fontFamily: F.sans,
          fontWeight: 620,
          fontSize: v ? v.fontSize : 58,
          letterSpacing: v ? -2.4 / L.s : -2,
          lineHeight: 1.05,
          color: C.text,
          maxWidth: v ? undefined : 1600,
        }}
      >
        {title}
      </div>
    </div>
  );
};

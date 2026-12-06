import { AbsoluteFill, interpolate } from 'remotion';
import { Spectral, split } from '../components/Glass';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, ease, prog, useSceneFrame, useLayout } from '../lib';

const Word: React.FC<{ at: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ at, children, style }) => {
  const f = useSceneFrame();
  const p = prog(f, at, 13);
  return (
    <span
      style={{
        display: 'inline-block',
        opacity: p,
        transform: `translateY(${(1 - p) * 30}px)`,
        filter: p < 1 ? `blur(${(1 - p) * 10}px)` : undefined,
        textShadow: split(p, 18),
        marginRight: '0.24em',
        ...style,
      }}
    >
      {children}
    </span>
  );
};

export const Question = () => {
  const f = useSceneFrame();
  const count = Math.round(interpolate(f, [beat(1), beat(2.75)], [0, 2184], { ...clamp, easing: ease }));
  const dim = prog(f, beat(3.75), 18);
  const zoom = interpolate(f, [0, beat(16)], [1, 1.045], clamp);
  const sweep = prog(f, beat(6.5), 26);
  const { vertical } = useLayout();
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', fontFamily: F.sans }}>
      <div style={{ textAlign: 'center', transform: `scale(${zoom})`, maxWidth: vertical ? 1150 : undefined }}>
        <div style={{ fontSize: 58, fontWeight: 500, letterSpacing: -1.6, color: C.text2, opacity: 1 - dim * 0.22 }}>
          {['Your', 'agent', 'wrote'].map((w, i) => (
            <Word key={w} at={beat(i * 0.33)}>
              {w}
            </Word>
          ))}
          <Word at={beat(1)} style={{ color: C.text, fontVariantNumeric: 'tabular-nums' }}>
            {count.toLocaleString('en-US')}
          </Word>
          <Word at={beat(1.33)}>lines.</Word>
        </div>
        <div style={{ marginTop: 30, fontSize: 124, fontWeight: 650, letterSpacing: -5, lineHeight: 1.04, color: C.text }}>
          {['How', 'many', 'could', 'you'].map((w, i) => (
            <Word key={w} at={beat(4 + i * 0.5)}>
              {w}
            </Word>
          ))}
          <Word at={beat(6)} style={{ position: 'relative', marginRight: 0 }}>
            <Spectral speed={1.6}>explain?</Spectral>
            <span
              style={{
                position: 'absolute',
                left: 0,
                bottom: -10,
                height: 5,
                borderRadius: 3,
                width: `${sweep * 100}%`,
                backgroundImage: 'linear-gradient(90deg, #FF8A4C, #F4568F, #7B7BFF, #4FE0D0)',
                boxShadow: '0 0 24px rgba(123,123,255,.6)',
              }}
            />
          </Word>
        </div>
      </div>
    </AbsoluteFill>
  );
};

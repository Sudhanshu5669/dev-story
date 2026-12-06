import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { split } from '../components/Glass';
import { Orb } from '../components/Orb';
import { C, F } from '../theme';
import { beat } from '../timing';
import { prog, rise } from '../lib';

export const Logo = () => {
  const f = useCurrentFrame();
  const word = 'devstory';
  const tag = prog(f, beat(3.5), 20);
  const drift = f * 0.06;
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 44, transform: `scale(${1 + drift * 0.0012})` }}>
        <Orb size={190} bands={12} start={0} stagger={1.4} />
        <div style={{ fontFamily: F.sans, fontWeight: 650, fontSize: 170, letterSpacing: -7.5, color: C.text, display: 'flex' }}>
          {word.split('').map((ch, i) => {
            const p = prog(f, beat(0.75) + i * 2.2, 16);
            return (
              <span key={i} style={{ display: 'inline-block', opacity: p, transform: `translateY(${(1 - p) * 50}px)`, filter: p < 1 ? `blur(${(1 - p) * 12}px)` : undefined, textShadow: split(p, 22) }}>
                {ch}
              </span>
            );
          })}
        </div>
      </div>
      <div style={{ ...rise(tag, 18), position: 'absolute', top: 700, fontFamily: F.sans, fontSize: 36, color: C.text2, letterSpacing: -0.5 }}>
        A planning and learning layer for coding agents.
      </div>
    </AbsoluteFill>
  );
};

import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Glass, Spectral, split } from '../components/Glass';
import { Orb } from '../components/Orb';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, prog, rise } from '../lib';

const CMD = 'npx @sudhanshu5669/devstory demo --live';

export const End = () => {
  const f = useCurrentFrame();
  const typed = Math.floor(interpolate(f, [beat(3), beat(6.5)], [0, CMD.length], clamp));
  const out = interpolate(f, [beat(11.5), beat(15.6)], [0, 1], clamp);
  const caret = Math.floor(f / 14) % 2 === 0;
  const word = prog(f, beat(0.25), 18);
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', fontFamily: F.sans, opacity: 1 - out, transform: `scale(${1 + out * 0.03})` }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 36, transform: 'translateY(-110px)' }}>
        <Orb size={150} bands={12} start={0} stagger={1.2} />
        <div style={{ ...rise(word, 30), textShadow: split(word, 20), fontWeight: 650, fontSize: 136, letterSpacing: -6, color: C.text }}>devstory</div>
      </div>
      <div style={{ ...rise(prog(f, beat(1.5), 18), 20), position: 'absolute', top: 575, fontSize: 42, color: C.text2, letterSpacing: -1 }}>
        Your agent builds it. <Spectral speed={1.4} style={{ fontWeight: 600 }}>You learn how.</Spectral>
      </div>
      <Glass
        radius={16}
        style={{
          ...rise(prog(f, beat(2.5), 16), 16),
          position: 'absolute',
          top: 680,
          padding: '20px 34px',
          fontFamily: F.mono,
          fontSize: 32,
          color: C.text,
          minWidth: 920,
        }}
      >
        <span style={{ color: '#9DB4FF' }}>$</span> {CMD.slice(0, typed)}
        <span style={{ display: 'inline-block', width: 15, height: 34, marginLeft: 4, verticalAlign: -6, background: caret ? C.text : 'transparent' }} />
      </Glass>
      <div style={{ ...rise(prog(f, beat(7), 16), 12), position: 'absolute', top: 812, fontFamily: F.mono, fontSize: 24, color: C.text3 }}>github.com/Sudhanshu5669/dev-story</div>
    </AbsoluteFill>
  );
};

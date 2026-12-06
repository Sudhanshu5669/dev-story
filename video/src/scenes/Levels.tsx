import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Cursor } from '../components/Cursor';
import { Glass, Spectral, Window } from '../components/Glass';
import { Kicker } from '../components/Kicker';
import { Orb } from '../components/Orb';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, easeInOut, pop, prog, rise } from '../lib';

const ASK = 'Before I plan: how comfortable are you with each of these?';
const LEVELS = ['Beginner', 'Intermediate', 'Advanced'];
const SKILLS: [string, number, number][] = [
  // name, chosen level, beat of the click
  ['Python', 1, 3],
  ['async Python', 0, 4.25],
  ['HTTP APIs', 2, 5.5],
  ['pytest', 1, 6.75],
];
const CONFIRM = 8.25;

// window-local layout
const WX = 110;
const WY = 230;
const ROW_Y = (i: number) => 250 + i * 92;
const SEG_X = 330;
const SEG_W = 150;

const PLAN_BEFORE = ['Load provider settings', 'Define the TTS contract', 'Shared HTTP client', 'ElevenLabs provider', 'Azure provider', 'Provider registry'];

export const Levels = () => {
  const f = useCurrentFrame();
  const typed = Math.floor(interpolate(f, [beat(0.5), beat(2)], [0, ASK.length], clamp));
  const cam = interpolate(f, [0, beat(16)], [0, 1], { ...clamp, easing: easeInOut });
  const primerAt = beat(SKILLS[1][2]) + 6;
  const primer = pop(f, primerAt);
  const confirmed = f >= beat(CONFIRM);
  const toast = prog(f, beat(CONFIRM) + 8, 14) * (1 - prog(f, beat(14), 14));

  // cursor path in screen space (window offset applied)
  // cursor path in window coordinates
  const segX = (k: number) => 30 + SEG_X + 4 + k * (SEG_W - 8) + (SEG_W - 8) / 2;
  const path: [number, number, number, boolean?][] = [[0, 1400, 760]];
  SKILLS.forEach(([, lvl, b], i) => path.push([beat(b), segX(lvl), 46 + ROW_Y(i) - 4, true]));
  path.push([beat(CONFIRM), 590, 46 + 639, true]);
  path.push([beat(11.5), 1300, 46 + 420]);

  return (
    <AbsoluteFill>
      <Kicker n="02" label="Paced to you" title="It asks what you already know." top={70} />
      <AbsoluteFill style={{ perspective: 2600 }}>
        <div style={{ position: 'absolute', left: WX, top: WY, transform: `rotateX(${6 - cam * 4}deg) rotateY(${4 - cam * 6}deg) translateZ(${-40 + cam * 40}px)`, transformOrigin: '50% 30%' }}>
          <Window title="devstory · voicebot · planning" width={1700} height={790}>
            <div style={{ display: 'flex', height: '100%', fontFamily: F.sans }}>
              {/* conversation */}
              <div style={{ width: 1040, padding: '30px 30px', borderRight: `1px solid ${C.line}`, position: 'relative' }}>
                <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', opacity: prog(f, 0, 10) }}>
                  <div style={{ marginTop: 2 }}>
                    <Orb size={40} bands={8} start={0} stagger={1} glow={0.6} />
                  </div>
                  <div>
                    <div style={{ fontSize: 15, color: C.text3, fontFamily: F.mono, letterSpacing: 1.5 }}>AGENT</div>
                    <div style={{ marginTop: 6, fontSize: 30, color: C.text, letterSpacing: -0.5, lineHeight: 1.3 }}>{ASK.slice(0, typed)}</div>
                    <div style={{ marginTop: 8, fontSize: 19, color: C.text3, opacity: prog(f, beat(2), 12) }}>I'll pace the lessons to your answers, and remember them next time.</div>
                  </div>
                </div>
                {SKILLS.map(([name, lvl, b], i) => {
                  const p = prog(f, beat(1.75 + i * 0.25), 12);
                  const chosen = f >= beat(b);
                  const flash = chosen ? Math.exp(-(f - beat(b)) / 10) : 0;
                  return (
                    <div key={name} style={{ ...rise(p, 16), position: 'absolute', left: 30, top: ROW_Y(i) - 40, width: 980, height: 72, display: 'flex', alignItems: 'center', borderBottom: `1px solid ${C.line}` }}>
                      <div style={{ width: SEG_X, fontSize: 30, fontWeight: 560, color: C.text, letterSpacing: -0.6 }}>{name}</div>
                      <div style={{ display: 'flex', padding: 4, borderRadius: 12, background: 'rgba(255,255,255,.04)', boxShadow: `inset 0 0 0 1px ${C.line2}` }}>
                        {LEVELS.map((l, k) => {
                          const on = chosen && k === lvl;
                          return (
                            <div
                              key={l}
                              style={{
                                width: SEG_W - 8,
                                height: 48,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                borderRadius: 9,
                                fontSize: 19,
                                fontWeight: on ? 600 : 450,
                                color: on ? '#0A0A10' : C.text2,
                                background: on ? 'linear-gradient(100deg, #FFD9B8, #FF9C6A 30%, #F07AB0 60%, #9B9BFF)' : 'transparent',
                                boxShadow: on ? `0 0 ${20 + flash * 30}px rgba(244,86,143,${0.35 + flash * 0.4})` : 'none',
                                transform: `scale(${1 + flash * 0.06})`,
                              }}
                            >
                              {l}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
                <div
                  style={{
                    position: 'absolute',
                    left: 480,
                    top: 610,
                    width: 220,
                    height: 58,
                    borderRadius: 12,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 21,
                    fontWeight: 600,
                    color: confirmed ? '#0A0A10' : C.text,
                    background: confirmed ? '#EEEEF3' : 'rgba(255,255,255,.08)',
                    boxShadow: `inset 0 0 0 1px ${C.line2}`,
                    opacity: prog(f, beat(2.5), 12),
                  }}
                >
                  {confirmed ? '✓ Levels set' : 'Confirm levels'}
                </div>
              </div>
              {/* lesson plan */}
              <div style={{ flex: 1, padding: '30px 30px', position: 'relative' }}>
                <div style={{ fontSize: 15, color: C.text3, fontFamily: F.mono, letterSpacing: 1.5 }}>LESSON PLAN</div>
                <div style={{ marginTop: 18, position: 'relative' }}>
                  <div
                    style={{
                      height: 64 * primer,
                      overflow: 'hidden',
                      opacity: Math.min(1, primer),
                    }}
                  >
                    <Glass radius={12} style={{ height: 54, display: 'flex', alignItems: 'center', gap: 12, padding: '0 16px', boxShadow: `0 0 ${30 * Math.exp(-(f - primerAt) / 20)}px rgba(155,155,255,.6)` }}>
                      <Spectral style={{ fontFamily: F.mono, fontSize: 14, fontWeight: 600, letterSpacing: 1.2 }}>PRIMER</Spectral>
                      <span style={{ fontSize: 20, color: C.text }}>async Python, from await to iterators</span>
                    </Glass>
                  </div>
                  {PLAN_BEFORE.map((t, i) => {
                    const smaller = f >= primerAt + 10 && (i === 3 || i === 4);
                    return (
                      <div key={t} style={{ height: 56, display: 'flex', alignItems: 'center', gap: 14, borderBottom: `1px solid ${C.line}`, fontSize: 21, color: C.text2, opacity: prog(f, beat(0.5) + i * 3, 10) }}>
                        <span style={{ fontFamily: F.mono, fontSize: 15, color: C.text3 }}>{String(i + 2).padStart(2, '0')}</span>
                        {t}
                        {smaller ? (
                          <span style={{ marginLeft: 'auto', fontFamily: F.mono, fontSize: 13, color: '#9DB4FF', opacity: prog(f, primerAt + 10 + (i - 3) * 6, 10) }}>SMALLER STEPS</span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div style={{ position: 'absolute', left: 30, right: 30, bottom: 30, fontSize: 17, color: C.text3, lineHeight: 1.5, opacity: prog(f, beat(7.25), 14) }}>
                  Beginner: primer first, smaller steps
                  <br />
                  Intermediate: the why and the idioms
                  <br />
                  Advanced: trade-offs and edge cases
                </div>
              </div>
            </div>
          </Window>
          <Glass
            radius={12}
            style={{
              position: 'absolute',
              right: 40,
              bottom: -26,
              padding: '14px 20px',
              fontFamily: F.mono,
              fontSize: 16,
              color: C.text,
              opacity: toast,
              transform: `translateY(${(1 - toast) * 20}px)`,
            }}
          >
            <span style={{ color: C.green }}>✓</span> levels saved to ~/.devstory/learner.json
          </Glass>
          <Cursor path={path} start={beat(1.5)} />
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

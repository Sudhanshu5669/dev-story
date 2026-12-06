import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Kicker } from '../components/Kicker';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, easeInOut, prog, rise } from '../lib';

const CODE = [
  'class ElevenLabsTTS(TTSProvider):',
  '    async def stream(self, text, voice):',
  '        async with self.http.stream(',
  '            "POST", f"/v1/text-to-speech/{voice.id}/stream",',
  '            json={"text": text},',
  '        ) as res:',
  '            async for mp3 in res.aiter_bytes():',
  '                for pcm in self.decoder.feed(mp3):',
  '                    yield AudioChunk(pcm, rate=16_000)',
];

const KW = /\b(class|async|def|with|as|for|in|yield)\b/g;

function colour(line: string) {
  const out: React.ReactNode[] = [];
  const re = /("[^"]*"|f"[^"]*"|\b\d[\d_]*\b|\b(?:class|async|def|with|as|for|in|yield)\b|\b[A-Z]\w+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(line))) {
    if (m.index > last) out.push(line.slice(last, m.index));
    const t = m[0];
    const color = t.startsWith('"') || t.startsWith('f"') ? '#B7E4A8' : /^\d/.test(t) ? '#FFC077' : KW.test(t) ? '#FF8A6A' : '#9DB4FF';
    KW.lastIndex = 0;
    out.push(
      <span key={k++} style={{ color }}>
        {t}
      </span>,
    );
    last = m.index + t.length;
  }
  out.push(line.slice(last));
  return out;
}

const CONCEPTS: [string, string][] = [
  ['Adapter pattern', 'Translate between what the bot expects and what a vendor offers.'],
  ['Dependency injection', 'Hand the adapter its HTTP client so tests can fake it.'],
  ['Async iterators', 'Play the first chunk while the rest is still arriving.'],
];

export const Story = () => {
  const f = useCurrentFrame();
  const scroll = interpolate(f, [beat(6), beat(22)], [0, 1], { ...clamp, easing: easeInOut });
  const hl = Math.floor(interpolate(f, [beat(9), beat(17)], [0, CODE.length], clamp));
  const tryIt = prog(f, beat(16), 18);
  return (
    <AbsoluteFill>
      <Kicker n="05" label="The build story" title="Every ticket becomes a lesson, paced to you." />
      <AbsoluteFill
        style={{
          perspective: 2200,
          // the page scrolls up under the headline: fade it out before it reaches the text
          maskImage: 'linear-gradient(180deg, transparent 0px, transparent 300px, #000 420px)',
          WebkitMaskImage: 'linear-gradient(180deg, transparent 0px, transparent 300px, #000 420px)',
        }}
      >
        <div
          style={{
            position: 'absolute',
            left: 260,
            top: 360,
            width: 1400,
            transformOrigin: '50% 0%',
            transform: `rotateX(${14 - scroll * 4}deg) rotateY(${8 - scroll * 10}deg) translateY(${-scroll * 430}px)`,
            display: 'flex',
            gap: 40,
            fontFamily: F.sans,
          }}
        >
          <div style={{ width: 150, paddingTop: 10 }}>
            {Array.from({ length: 12 }, (_, i) => {
              const active = i === 5;
              return (
                <div
                  key={i}
                  style={{
                    opacity: prog(f, i * 1.5, 12),
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    height: 44,
                    fontFamily: F.mono,
                    fontSize: 19,
                    color: active ? C.text : i < 5 ? C.text2 : C.text3,
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: 4, background: active ? '#9DB4FF' : i < 5 ? C.done : C.line2 }} />
                  {String(i + 1).padStart(2, '0')}
                </div>
              );
            })}
          </div>
          <div style={{ flex: 1, background: 'linear-gradient(180deg, rgba(255,255,255,.06), rgba(255,255,255,.015) 30%), rgba(16,16,22,.8)', borderRadius: 20, boxShadow: `0 0 0 1px ${C.line2}, inset 0 1px 0 rgba(255,255,255,.12), 0 60px 120px -40px rgba(0,0,0,.9)`, padding: '44px 56px' }}>
            <div style={{ ...rise(prog(f, beat(1), 16)), fontFamily: F.mono, fontSize: 19, letterSpacing: 1.6, color: '#9DB4FF', textTransform: 'uppercase' }}>
              Step 6 · builds on 2, 3, 5
            </div>
            <div style={{ ...rise(prog(f, beat(1.5), 18)), marginTop: 12, fontFamily: F.sans, fontWeight: 650, fontSize: 56, lineHeight: 1.08, color: C.text, letterSpacing: -2 }}>
              ElevenLabs provider with streaming synthesis
            </div>
            <div style={{ ...rise(prog(f, beat(2.5), 18)), marginTop: 18, fontSize: 25, lineHeight: 1.45, color: C.text2, maxWidth: 1000 }}>
              Why now: the contract and the HTTP client exist, so this adapter only translates. The bot can speak through ElevenLabs, streaming PCM as it arrives.
            </div>
            <div style={{ display: 'flex', gap: 18, marginTop: 34 }}>
              {CONCEPTS.map(([name, text], i) => (
                <div key={name} style={{ ...rise(prog(f, beat(4 + i * 0.75), 16)), flex: 1, background: C.raised, borderRadius: 14, padding: '20px 22px', boxShadow: `0 0 0 1px ${C.line}` }}>
                  <div style={{ fontSize: 23, fontWeight: 650, color: C.text }}>{name}</div>
                  <div style={{ marginTop: 8, fontSize: 19, lineHeight: 1.4, color: C.text2 }}>{text}</div>
                </div>
              ))}
            </div>
            <div style={{ marginTop: 30, background: C.code, borderRadius: 14, padding: '24px 0', fontFamily: F.mono, fontSize: 21, lineHeight: '36px', boxShadow: `0 0 0 1px ${C.line}` }}>
              {CODE.map((line, i) => {
                const on = i < hl && i >= hl - 3;
                return (
                  <div
                    key={i}
                    style={{
                      whiteSpace: 'pre',
                      padding: '0 30px',
                      color: C.text2,
                      background: on ? 'linear-gradient(90deg, rgba(123,123,255,.18), rgba(79,224,208,.04))' : 'transparent',
                      boxShadow: on ? 'inset 3px 0 0 #9DB4FF' : 'none',
                    }}
                  >
                    <span style={{ color: C.text3, marginRight: 26 }}>{String(i + 1).padStart(2, ' ')}</span>
                    {colour(line)}
                  </div>
                );
              })}
            </div>
            <div
              style={{
                ...rise(tryIt, 24),
                marginTop: 30,
                borderRadius: 16,
                padding: '26px 30px',
                background: 'linear-gradient(120deg, rgba(255,138,76,.12), rgba(244,86,143,.08), rgba(123,123,255,.1))',
                boxShadow: `0 0 0 1.5px rgba(200,170,255,.45), 0 0 60px -10px rgba(123,123,255,${0.45 * tryIt})`,
              }}
            >
              <div style={{ fontFamily: F.mono, fontSize: 18, letterSpacing: 1.6, color: '#FFC9A8', textTransform: 'uppercase' }}>Try it yourself</div>
              <div style={{ marginTop: 8, fontSize: 27, color: C.text, lineHeight: 1.35 }}>
                Add a timeout to the stream. Success: a stalled response raises TTSTimeout within 5 seconds.
              </div>
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

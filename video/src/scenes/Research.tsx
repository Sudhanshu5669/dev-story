import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Glass, Spectral } from '../components/Glass';
import { Kicker } from '../components/Kicker';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, easeInOut, pop, prog, rise } from '../lib';

const QUERY = 'how are streaming text-to-speech layers built well?';
const FINDINGS = [
  { topic: 'Latency', text: 'Time to first audio is what a caller hears. The contract must be a stream.', src: 'elevenlabs.io/docs' },
  { topic: 'Formats', text: 'Telephony wants 16 kHz PCM. Decoding is its own stage.', src: 'learn.microsoft.com' },
  { topic: 'Structure', text: 'Voice pipelines put each vendor behind one small interface.', src: 'github.com/pipecat-ai' },
  { topic: 'Failures', text: 'Retry 429 and 5xx with backoff and jitter. Never retry 401.', src: 'aws.amazon.com/builders-library' },
];
const OPTIONS: [string, string, string][] = [
  ['Ports and adapters', 'chosen', C.green],
  ['Call vendor SDKs directly', 'rejected', C.blocked],
  ['A full media framework', 'later', C.ready],
];

export const Research = () => {
  const f = useCurrentFrame();
  const cam = interpolate(f, [0, beat(12)], [0, 1], { ...clamp, easing: easeInOut });
  const typed = Math.floor(interpolate(f, [beat(0.5), beat(2)], [0, QUERY.length], clamp));
  const scanning = f > beat(1.5) && f < beat(5);
  return (
    <AbsoluteFill>
      <Kicker n="01" label="Research first" title="It studies how systems like yours are built well." />
      <AbsoluteFill style={{ perspective: 2200 }}>
        <div
          style={{
            position: 'absolute',
            left: 170,
            top: 300,
            width: 1580,
            transformOrigin: '50% 0%',
            transform: `rotateX(${14 - cam * 6}deg) rotateY(${-9 + cam * 9}deg) translateZ(${-60 + cam * 70}px)`,
          }}
        >
          <Glass radius={14} style={{ ...rise(prog(f, 0, 14), 16), height: 64, display: 'flex', alignItems: 'center', gap: 16, padding: '0 24px', marginBottom: 22, fontFamily: F.mono, fontSize: 22, color: C.text }}>
            <span style={{ color: C.text3 }}>⌕</span>
            {QUERY.slice(0, typed)}
            <span style={{ marginLeft: 'auto', fontSize: 16, color: scanning ? '#9DB4FF' : C.green }}>
              {scanning ? `reading ${Math.min(14, Math.floor((f - beat(1.5)) / 5))} sources…` : f >= beat(5) ? '14 sources read' : ''}
            </span>
          </Glass>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
            {FINDINGS.map((x, i) => {
              const p = pop(f, beat(1.75 + i * 0.5));
              return (
                <Glass
                  key={x.topic}
                  style={{
                    opacity: Math.min(1, p * 1.4),
                    transform: `translateZ(${(1 - p) * -300}px) translateY(${(1 - p) * 40}px)`,
                    padding: '24px 30px',
                  }}
                >
                  <Spectral style={{ fontFamily: F.mono, fontSize: 16, letterSpacing: 2, textTransform: 'uppercase', fontWeight: 600 }}>{x.topic}</Spectral>
                  <div style={{ marginTop: 10, fontFamily: F.sans, fontSize: 27, lineHeight: 1.3, color: C.text, letterSpacing: -0.3 }}>{x.text}</div>
                  <div style={{ marginTop: 12, fontFamily: F.mono, fontSize: 16, color: C.text3 }}>↗ {x.src}</div>
                </Glass>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 14, marginTop: 22 }}>
            {OPTIONS.map(([name, verdict, color], i) => {
              const p = prog(f, beat(4.5 + i * 0.5), 14);
              return (
                <Glass key={name} radius={999} style={{ ...rise(p, 18), display: 'flex', alignItems: 'center', gap: 12, padding: '14px 24px', fontFamily: F.sans, fontSize: 22, color: verdict === 'chosen' ? C.text : C.text2 }}>
                  <span style={{ width: 10, height: 10, borderRadius: 5, background: color, boxShadow: `0 0 12px ${color}` }} />
                  {name}
                  <span style={{ fontFamily: F.mono, fontSize: 15, color, textTransform: 'uppercase', letterSpacing: 1.4 }}>{verdict}</span>
                </Glass>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

import { AbsoluteFill, interpolate, useCurrentFrame } from 'remotion';
import { Kicker } from '../components/Kicker';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, easeInOut, prog } from '../lib';

const LAYERS: string[][] = [
  ['Settings', 'Audio decode'],
  ['TTS contract', 'Primer: async'],
  ['HTTP client', 'FakeTTS'],
  ['ElevenLabs', 'Azure'],
  ['Registry', 'Metrics'],
  ['Contract tests', 'Guide'],
];
const EDGES: [string, string][] = [
  ['Settings', 'TTS contract'],
  ['TTS contract', 'HTTP client'],
  ['TTS contract', 'FakeTTS'],
  ['Primer: async', 'ElevenLabs'],
  ['HTTP client', 'ElevenLabs'],
  ['HTTP client', 'Azure'],
  ['Audio decode', 'ElevenLabs'],
  ['ElevenLabs', 'Registry'],
  ['Azure', 'Registry'],
  ['Registry', 'Metrics'],
  ['FakeTTS', 'Contract tests'],
  ['Registry', 'Contract tests'],
  ['Contract tests', 'Guide'],
];

const NW = 230;
const NH = 70;
const XG = 270;
const pos: Record<string, { x: number; y: number; layer: number }> = {};
LAYERS.forEach((names, l) =>
  names.forEach((n, i) => {
    pos[n] = { x: l * XG, y: i * 190 + (l % 2 ? 60 : 0), layer: l };
  }),
);

export const MapScene = () => {
  const f = useCurrentFrame();
  const litAt = (l: number) => beat(1 + l * 1);
  const cam = interpolate(f, [0, beat(16)], [0, 1], { ...clamp, easing: easeInOut });
  const W = (LAYERS.length - 1) * XG + NW;
  return (
    <AbsoluteFill>
      <Kicker n="04" label="Dependency map" title="Built in layers. Foundations first." />
      <AbsoluteFill style={{ perspective: 2000 }}>
        <div
          style={{
            position: 'absolute',
            left: (1920 - W) / 2,
            top: 440,
            width: W,
            height: 500,
            transform: `rotateX(${24 - cam * 8}deg) rotateY(${-14 + cam * 18}deg) translateZ(${-60 + cam * 80}px)`,
          }}
        >
          <svg width={W} height={500} style={{ position: 'absolute', overflow: 'visible' }}>
            {EDGES.map(([a, b]) => {
              const A = pos[a];
              const B = pos[b];
              const x1 = A.x + NW;
              const y1 = A.y + NH / 2;
              const x2 = B.x;
              const y2 = B.y + NH / 2;
              const mid = (x1 + x2) / 2;
              const d = `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}`;
              const p = prog(f, litAt(A.layer) + 8, 18);
              const len = Math.hypot(x2 - x1, y2 - y1) * 1.25;
              const seen = Math.min(prog(f, A.layer * 3, 14), prog(f, B.layer * 3, 14));
              return (
                <g key={a + b} opacity={seen}>
                  <path d={d} fill="none" stroke={C.line2} strokeWidth={2} />
                  <path d={d} fill="none" stroke="url(#edge)" strokeWidth={2.5} strokeDasharray={len} strokeDashoffset={len * (1 - p)} />
                  {p >= 1 ? (
                    <path
                      d={d}
                      fill="none"
                      stroke="#fff"
                      strokeWidth={4}
                      strokeLinecap="round"
                      strokeDasharray={`18 ${len}`}
                      strokeDashoffset={-((f * 6 + A.layer * 37 + y2) % (len + 18))}
                      style={{ filter: 'drop-shadow(0 0 6px rgba(160,170,255,.9))' }}
                    />
                  ) : null}
                </g>
              );
            })}
            <defs>
              <linearGradient id="edge" x1="0" x2="1">
                <stop offset="0" stopColor="#FF8A4C" />
                <stop offset=".5" stopColor="#F4568F" />
                <stop offset="1" stopColor="#7B7BFF" />
              </linearGradient>
            </defs>
          </svg>
          {Object.entries(pos).map(([name, p]) => {
            const lit = prog(f, litAt(p.layer), 12);
            const appear = prog(f, p.layer * 3, 14);
            const flash = f >= litAt(p.layer) ? Math.exp(-(f - litAt(p.layer)) / 10) : 0;
            return (
              <div
                key={name}
                style={{
                  position: 'absolute',
                  left: p.x,
                  top: p.y,
                  width: NW,
                  height: NH,
                  borderRadius: 14,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '0 20px',
                  background: lit > 0.5 ? 'linear-gradient(120deg, rgba(255,138,76,.16), rgba(123,123,255,.14)), rgba(20,20,28,.85)' : 'rgba(24,24,32,.75)',
                  boxShadow: `0 0 0 1.5px ${lit > 0.5 ? 'rgba(220,190,255,.55)' : C.line2}, 0 0 ${34 * lit}px -6px rgba(150,140,255,${0.45 * lit + flash * 0.5})`,
                  opacity: appear,
                  transform: `scale(${1 + flash * 0.05})`,
                  fontFamily: F.sans,
                  fontSize: 22,
                  fontWeight: 600,
                  color: lit > 0.5 ? C.text : C.text2,
                }}
              >
                <span style={{ width: 12, height: 12, borderRadius: 6, background: lit > 0.5 ? '#C9C2FF' : 'transparent', boxShadow: `inset 0 0 0 2px ${lit > 0.5 ? '#C9C2FF' : C.waiting}` }} />
                {name}
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

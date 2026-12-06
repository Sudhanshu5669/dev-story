import { AbsoluteFill, interpolate, spring, useCurrentFrame } from 'remotion';
import { Kicker } from '../components/Kicker';
import { C, F } from '../theme';
import { beat } from '../timing';
import { clamp, easeInOut, prog } from '../lib';

type Col = 'waiting' | 'ready' | 'working' | 'blocked' | 'done';
const COLS: [Col, string, string][] = [
  ['waiting', 'Waiting', C.waiting],
  ['ready', 'Ready', C.ready],
  ['working', 'In progress', C.working],
  ['blocked', 'Blocked', C.blocked],
  ['done', 'Done', C.done],
];

const CARDS: Record<string, [string, string]> = {
  'VOI-1': ['Load provider settings', 'foundation · config'],
  'VOI-12': ['Primer: async Python', 'lesson'],
  'VOI-11': ['Transcode MP3 to 16 kHz PCM', 'implementation · audio'],
  'VOI-2': ['Define the TTSProvider contract', 'interface · tts'],
  'VOI-3': ['Shared HTTP client with retry', 'foundation · tts'],
  'VOI-6': ['FakeTTS provider for tests', 'implementation · tts'],
  'VOI-4': ['ElevenLabs streaming provider', 'implementation · tts'],
  'VOI-5': ['Azure Speech provider', 'implementation · tts'],
  'VOI-7': ['Provider registry by config', 'integration · tts'],
  'VOI-9': ['Latency metrics per request', 'feature · observability'],
  'VOI-8': ['Contract test suite', 'test · tts'],
  'VOI-10': ['Guide: add a TTS provider', 'docs · tts'],
};

// [beat, card, column]. The plan lands first, then work moves across the board on the beat.
const EVENTS: [number, string, Col][] = [
  ...(['VOI-1', 'VOI-12', 'VOI-11'] as const).map((id, i) => [1 + i * 0.25, id, 'ready'] as [number, string, Col]),
  ...['VOI-2', 'VOI-3', 'VOI-6', 'VOI-4', 'VOI-5', 'VOI-7', 'VOI-9', 'VOI-8', 'VOI-10'].map((id, i) => [1.75 + i * 0.25, id, 'waiting'] as [number, string, Col]),
  [5, 'VOI-1', 'working'],
  [6, 'VOI-1', 'done'], [6, 'VOI-12', 'working'],
  [7, 'VOI-12', 'done'], [7, 'VOI-2', 'ready'],
  [8, 'VOI-2', 'working'], [8, 'VOI-11', 'working'],
  [9, 'VOI-2', 'done'], [9, 'VOI-3', 'ready'], [9, 'VOI-6', 'ready'],
  [10, 'VOI-3', 'working'],
  [11, 'VOI-11', 'done'],
  [12, 'VOI-3', 'done'], [12, 'VOI-4', 'ready'], [12, 'VOI-5', 'ready'],
  [13, 'VOI-6', 'working'],
  [14, 'VOI-6', 'done'], [14, 'VOI-4', 'working'],
  [15, 'VOI-5', 'blocked'],
  [16, 'VOI-4', 'done'], [16, 'VOI-7', 'ready'],
  [17, 'VOI-7', 'working'],
  [18, 'VOI-5', 'working'],
  [19, 'VOI-7', 'done'], [19, 'VOI-9', 'ready'],
  [20, 'VOI-5', 'done'], [20, 'VOI-8', 'ready'],
  [21, 'VOI-9', 'working'],
  [22, 'VOI-8', 'working'],
  [23, 'VOI-9', 'done'],
  [24, 'VOI-8', 'done'], [24, 'VOI-10', 'ready'],
  [25, 'VOI-10', 'working'],
  [27, 'VOI-10', 'done'],
];

const CW = 300; // column width
const CG = 18; // column gap
const HEAD = 62;
const CH = 84; // card height
const GAP = 10;

type Snap = { t: number; col: Record<string, Col>; slot: Record<string, [number, number]> };

// Board snapshots after each beat that has events; card positions are derived from them.
const SNAPS: Snap[] = (() => {
  const times = [...new Set(EVENTS.map((e) => e[0]))].sort((a, b) => a - b);
  const col: Record<string, Col> = {};
  const since: Record<string, number> = {};
  return times.map((t) => {
    for (const [bt, id, c] of EVENTS) if (bt === t) {
      col[id] = c;
      since[id] = t * 100 + Object.keys(since).length / 100;
    }
    const slot: Record<string, [number, number]> = {};
    COLS.forEach(([c], ci) => {
      const ids = Object.keys(col).filter((id) => col[id] === c);
      ids.sort((a, b) => (c === 'done' ? since[b] - since[a] : since[a] - since[b]));
      ids.forEach((id, k) => (slot[id] = [ci * (CW + CG), HEAD + k * (CH + GAP)]));
    });
    return { t, col: { ...col }, slot };
  });
})();

const spr = (f: number) => spring({ frame: f, fps: 60, config: { damping: 19, stiffness: 190, mass: 0.75 } });

function cardAt(id: string, f: number) {
  let pos: [number, number] | null = null;
  let firstT = -1;
  let x = 0;
  let y = 0;
  for (const s of SNAPS) {
    const target = s.slot[id];
    if (!target) continue;
    const at = beat(s.t);
    if (!pos) {
      pos = target;
      firstT = at;
      x = target[0];
      y = target[1];
      continue;
    }
    if (target[0] !== pos[0] || target[1] !== pos[1]) {
      const p = f >= at ? spr(f - at) : 0;
      x += (target[0] - pos[0]) * p;
      y += (target[1] - pos[1]) * p;
      pos = target;
    }
  }
  return { x, y, enter: firstT < 0 ? 0 : f < firstT ? 0 : spr(f - firstT), firstT };
}

function stateAt(f: number): Snap | null {
  let cur: Snap | null = null;
  for (const s of SNAPS) if (f >= beat(s.t)) cur = s;
  return cur;
}

function changedAt(id: string, f: number) {
  let last = -1;
  let prev: Col | undefined;
  for (const s of SNAPS) {
    if (beat(s.t) > f) break;
    if (s.col[id] !== prev) {
      last = beat(s.t);
      prev = s.col[id];
    }
  }
  return last;
}

export const Board = () => {
  const f = useCurrentFrame();
  const snap = stateAt(f);
  const doneCount = snap ? Object.values(snap.col).filter((c) => c === 'done').length : 0;
  const cam = interpolate(f, [0, beat(32)], [0, 1], { ...clamp, easing: easeInOut });
  const W = COLS.length * CW + (COLS.length - 1) * CG;
  const head = prog(f, 0, 18);
  return (
    <AbsoluteFill>
      <Kicker n="03" label="A live board" title="Then it plans the work and you watch it move." />
      <div
        style={{
          position: 'absolute',
          right: 120,
          top: 120,
          fontFamily: F.mono,
          fontSize: 26,
          color: C.text2,
          opacity: head,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <span style={{ color: C.done }}>{doneCount}</span> of 12 done
      </div>
      <AbsoluteFill style={{ perspective: 2400 }}>
        <div
          style={{
            position: 'absolute',
            left: (1920 - W) / 2,
            top: 360,
            width: W,
            height: 1000,
            transformOrigin: '50% 0%',
            transform: `translateY(${-cam * 40}px) translateZ(${-120 + cam * 140}px) rotateX(${30 - cam * 12}deg) rotateZ(${-5 + cam * 3}deg) translateX(${(0.5 - cam) * 60}px)`,
          }}
        >
          {COLS.map(([c, label, color], ci) => {
            const n = snap ? Object.values(snap.col).filter((x) => x === c).length : 0;
            return (
              <div
                key={c}
                style={{
                  position: 'absolute',
                  left: ci * (CW + CG),
                  top: 0,
                  width: CW,
                  height: 940,
                  borderRadius: 16,
                  background: 'linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,.01) 20%), rgba(12,12,18,.86)',
                  boxShadow: `0 0 0 1px ${C.line2}, inset 0 1px 0 rgba(255,255,255,.1)`,
                  opacity: prog(f, ci * 3, 16),
                }}
              >
                <div style={{ height: HEAD, display: 'flex', alignItems: 'center', gap: 12, padding: '0 20px', fontFamily: F.sans, fontSize: 21, fontWeight: 600, color: C.text }}>
                  <span style={{ width: 13, height: 13, borderRadius: 7, boxShadow: `inset 0 0 0 2.5px ${color}` }} />
                  {label}
                  <span style={{ marginLeft: 'auto', fontFamily: F.mono, fontSize: 18, color: C.text3 }}>{n}</span>
                </div>
              </div>
            );
          })}
          {Object.keys(CARDS).map((id) => {
            const { x, y, enter, firstT } = cardAt(id, f);
            if (firstT < 0 || f < firstT) return null;
            const col = snap?.col[id] ?? 'waiting';
            const since = f - changedAt(id, f);
            const flash = Math.exp(-since / 10);
            const accent = col === 'working' ? C.working : col === 'blocked' ? C.blocked : col === 'done' ? C.done : col === 'ready' ? C.ready : C.line2;
            const pulse = col === 'working' ? 0.5 + 0.5 * Math.sin(f / 6) : 0;
            const fadeLow = interpolate(y, [700, 900], [1, 0], clamp);
            return (
              <div
                key={id}
                style={{
                  position: 'absolute',
                  left: x + 10,
                  top: y,
                  width: CW - 20,
                  height: CH,
                  borderRadius: 12,
                  background: col === 'working' ? 'rgba(48,30,26,.9)' : 'rgba(30,30,40,.85)',
                  boxShadow: `0 0 0 1px ${col === 'waiting' || col === 'done' ? C.line2 : accent}, 0 0 ${24 + pulse * 18}px -4px ${col === 'working' ? `rgba(242,106,46,${0.35 + pulse * 0.25})` : 'transparent'}, 0 0 0 ${flash * 6}px ${accent}33`,
                  opacity: Math.min(1, enter * 1.3) * fadeLow,
                  transform: `translateY(${(1 - enter) * -70}px) scale(${0.92 + 0.08 * enter})`,
                  padding: '12px 16px',
                  fontFamily: F.sans,
                }}
              >
                <div style={{ fontSize: 13.5, color: C.text3 }}>{CARDS[id][1]}</div>
                <div
                  style={{
                    marginTop: 4,
                    fontSize: 18.5,
                    fontWeight: 600,
                    lineHeight: '23px',
                    color: col === 'done' ? C.text2 : C.text,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {col === 'done' ? <span style={{ color: C.done }}>✓ </span> : null}
                  {CARDS[id][0]}
                </div>
                <div style={{ position: 'absolute', right: 14, bottom: 10, fontFamily: F.mono, fontSize: 13, color: C.text3 }}>{id}</div>
              </div>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

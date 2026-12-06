import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { BAR, BEAT, SCENES, SceneId } from '../timing';
import { Flow, FlowState } from './Flow';

type Preset = Pick<FlowState, 'focus' | 'gain' | 'spread' | 'angle'> & { spark: number; scrim?: 'center' | 'top' };

// Where the light sits in each scene. Calm scenes get more light and sparkle behind them.
const PRESETS: Record<SceneId, Preset> = {
  hook: { focus: [0.55, -0.35], gain: 0.55, spread: 1.4, angle: 0.5, spark: 0.4 },
  question: { focus: [0.0, -0.32], gain: 0.95, spread: 0.75, angle: -0.2, spark: 0.9, scrim: 'center' },
  logo: { focus: [0.0, -0.3], gain: 0.85, spread: 0.8, angle: 0.15, spark: 1.0, scrim: 'center' },
  research: { focus: [-0.5, -0.1], gain: 0.6, spread: 1.3, angle: -0.6, spark: 0.6, scrim: 'top' },
  levels: { focus: [0.6, -0.1], gain: 0.6, spread: 1.4, angle: 0.4, spark: 0.6, scrim: 'top' },
  board: { focus: [0.0, -0.45], gain: 0.55, spread: 1.1, angle: -0.15, spark: 0.5, scrim: 'top' },
  map: { focus: [0.3, -0.15], gain: 0.8, spread: 0.85, angle: 0.3, spark: 0.9, scrim: 'top' },
  story: { focus: [-0.6, -0.3], gain: 0.6, spread: 1.3, angle: -0.4, spark: 0.6, scrim: 'top' },
  team: { focus: [0.25, -0.42], gain: 0.6, spread: 1.15, angle: 0.1, spark: 0.6, scrim: 'top' },
  end: { focus: [0.0, -0.32], gain: 0.95, spread: 0.75, angle: -0.2, spark: 1.0, scrim: 'center' },
};

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The shader background: scene presets blend across cuts, the light surges on each beat, ribs flare at cuts. */
export const Backdrop = () => {
  const f = useCurrentFrame();
  const { width, height } = useVideoConfig();
  let i = SCENES.findIndex((s) => f < s.from + s.frames);
  if (i < 0) i = SCENES.length - 1;
  const cur = PRESETS[SCENES[i].id];
  const next = SCENES[i + 1] ? PRESETS[SCENES[i + 1].id] : cur;
  const toNext = SCENES[i + 1] ? interpolate(f, [SCENES[i + 1].from - 30, SCENES[i + 1].from + 10], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }) : 0;
  const ease = toNext * toNext * (3 - 2 * toNext);
  const p: Preset = {
    focus: [mix(cur.focus[0], next.focus[0], ease), mix(cur.focus[1], next.focus[1], ease)],
    gain: mix(cur.gain, next.gain, ease),
    spread: mix(cur.spread, next.spread, ease),
    angle: mix(cur.angle ?? 0, next.angle ?? 0, ease),
    spark: mix(cur.spark, next.spark, ease),
  };

  // time surges forward a little on every beat, so the ribbons move with the music
  const beats = f / BEAT;
  const nb = Math.floor(beats);
  const frac = beats - nb;
  const surge = nb * 0.16 + 0.16 * (1 - Math.pow(1 - Math.min(1, frac * 2.2), 3));
  const time = f / 60 * 0.9 + surge;
  const pulse = Math.exp(-(f % BAR) / 12) * 0.8 + Math.exp(-(f % BEAT) / 6) * 0.25;

  // ribbed-glass refraction flares at every cut
  const rib = SCENES.slice(1).reduce((m, s) => Math.max(m, Math.exp(-Math.abs(f - s.from) / 7)), 0);

  // light streaks on the drop, on the multi-agent section and on the end card
  const at = (id: SceneId) => SCENES.find((s) => s.id === id)!.from;
  const burstAt = (s: number, len: number, k = 1) => (f >= s - 3 ? (f < s ? (f - s + 3) / 3 : Math.exp(-(f - s) / len)) * k : 0);
  const burst = Math.max(burstAt(at('logo'), 50), burstAt(at('team'), 30, 0.45), burstAt(at('end'), 40, 0.7));

  // soft dark backing behind text so it reads over bright light
  const scrimOf = (pr: Preset, kind: 'center' | 'top') => (pr.scrim === kind ? 1 : 0);
  const center = mix(scrimOf(cur, 'center'), scrimOf(next, 'center'), ease);
  const top = mix(scrimOf(cur, 'top'), scrimOf(next, 'top'), ease);
  return (
    <AbsoluteFill style={{ background: '#050507' }}>
      <Flow width={width} height={height} focus={p.focus} gain={p.gain} spread={p.spread} angle={p.angle} spark={p.spark} time={time} pulse={pulse} rib={rib} burst={burst} />
      <AbsoluteFill style={{ opacity: center, background: 'radial-gradient(48% 30% at 50% 47%, rgba(4,4,8,.72), rgba(4,4,8,.35) 60%, transparent 100%)' }} />
      <AbsoluteFill style={{ opacity: top, background: 'radial-gradient(60% 26% at 28% 12%, rgba(4,4,8,.78), rgba(4,4,8,.3) 65%, transparent 100%)' }} />
    </AbsoluteFill>
  );
};

/** A soft vignette above everything (grain now comes from the shader). */
export const Finish = () => (
  <AbsoluteFill style={{ pointerEvents: 'none', background: 'radial-gradient(120% 95% at 50% 45%, transparent 60%, rgba(0,0,0,.55) 100%)' }} />
);

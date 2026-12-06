import { Easing, interpolate, spring } from 'remotion';
import { FPS } from './timing';

export const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' } as const;
export const ease = Easing.bezier(0.2, 0.8, 0.2, 1);
export const easeInOut = Easing.bezier(0.65, 0, 0.35, 1);

/** 0 → 1 over `dur` frames from `start`, eased. */
export const prog = (f: number, start: number, dur = 14, easing = ease) =>
  interpolate(f, [start, start + dur], [0, 1], { ...clamp, easing });

/** A snappy spring that starts at `start`. */
export const pop = (f: number, start: number, config: Partial<{ damping: number; stiffness: number; mass: number }> = {}) =>
  spring({ frame: f - start, fps: FPS, config: { damping: 18, stiffness: 170, mass: 0.7, ...config } });

/** A calm spring with no overshoot. */
export const glide = (f: number, start: number) => spring({ frame: f - start, fps: FPS, config: { damping: 200, stiffness: 120 } });

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Entrance used by most text: rise, unblur, fade. */
export const rise = (p: number, dist = 28) => ({
  opacity: p,
  transform: `translateY(${(1 - p) * dist}px)`,
  filter: `blur(${(1 - p) * 10}px)`,
});

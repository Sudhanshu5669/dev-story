import { createContext, useContext } from 'react';
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { FPS } from './timing';

/** How fast the current scene plays its own animation (set per scene in timing.ts). */
export const SceneSpeed = createContext(1);

/**
 * The frame a scene animates by: useCurrentFrame() (0 on the scene's first downbeat) times the scene's
 * speed. Scenes and the components inside them use this instead of useCurrentFrame(), so speeding a
 * scene up moves every cue in it together. The backdrop and transitions keep real frames.
 */
export const useSceneFrame = () => useCurrentFrame() * useContext(SceneSpeed);

/**
 * Every scene is drawn on a 1920x1080 stage. In a landscape video the stage is the frame. In a tall one
 * (the 1080x1920 Shorts cut) the stage is scaled down to fit the width and placed mid-frame, and the
 * headline and captions move out of it into the top and bottom bands at phone-readable sizes.
 * toStage(x, y, size) converts a spot and a font size on the real frame into stage units.
 */
/**
 * How much of the stage's width a scene needs on a phone (the rest is cropped), and whether the stage is
 * centred (title scenes) or sits under the headline (feature scenes). Set per scene in Launch.tsx.
 */
export const StageFit = createContext<{ w: number; center: boolean }>({ w: 1800, center: false });

export const useLayout = () => {
  const { width, height } = useVideoConfig();
  const fit = useContext(StageFit);
  const vertical = height > width;
  const s = vertical ? width / fit.w : 1; // stage scale
  const x = vertical ? (width - 1920 * s) / 2 : 0;
  const y = vertical ? (fit.center ? (height - 1080 * s) / 2 - 60 : 600) : 0; // stage top on the real frame
  const toStage = (fx: number, fy: number, size: number) => ({ left: (fx - x) / s, top: (fy - y) / s, fontSize: size / s, width: (width - 2 * fx) / s });
  return { vertical, width, height, s, x, y, toStage };
};

/** Style for a scene's one-line caption: under the headline in landscape, under the stage on a phone. */
export const useCaption = () => {
  const L = useLayout();
  if (!L.vertical) return { position: 'absolute', left: 120, top: 246, fontSize: 30 } as const;
  const p = L.toStage(70, L.y + 1080 * L.s + 50, 44);
  return { position: 'absolute', left: p.left, top: p.top, fontSize: p.fontSize, width: p.width, lineHeight: 1.25 } as const;
};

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

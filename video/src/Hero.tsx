// The README's hero: a silent ~7.5 s loop of the Team scene's board on a flat background.
// Flat because a GIF stores at most 256 colours per frame: the shader gradient would dither into noise
// and multiply the file size. Render: npm run hero
import { AbsoluteFill, Freeze, interpolate, useCurrentFrame } from 'remotion';
import { Team } from './scenes/Team';
import { beat } from './timing';
import { C } from './theme';
import { clamp } from './lib';

// The part of the 1920x1080 stage to show: spend counter, caption, roster and board.
const CROP = { x: 64, y: 92, w: 1792, h: 940 };
const WIDTH = 1200;
const HOLD = beat(17.2); // the last card has landed in Done; freeze here
const OUT = HOLD + 60; // after a second on the finished board, fade to empty...
export const HERO = { width: WIDTH, height: Math.round((CROP.h * WIDTH) / CROP.w / 2) * 2, frames: Math.round(OUT + 30) };

export const Hero = () => {
  const f = useCurrentFrame();
  const s = WIDTH / CROP.w;
  // ...and frame 0 starts from empty too (columns and roster fade in), so the loop has no jump
  const fade = interpolate(f, [OUT, OUT + 24], [1, 0], clamp);
  const stage = (
    <div style={{ position: 'absolute', width: 1920, height: 1080, transform: `scale(${s}) translate(${-CROP.x}px, ${-CROP.y}px)`, transformOrigin: '0 0' }}>
      <Team bare />
    </div>
  );
  return (
    <AbsoluteFill style={{ background: C.bg }}>
      <AbsoluteFill style={{ opacity: fade }}>{f >= HOLD ? <Freeze frame={HOLD}>{stage}</Freeze> : stage}</AbsoluteFill>
    </AbsoluteFill>
  );
};

// Everything is timed in musical bars so cuts land on the beat.
// MANIA - Time Of Our Lives: 174 BPM, 4/4.
export const FPS = 60;
export const BPM = 174;
export const BEAT = (FPS * 60) / BPM; // 20.69 frames
export const BAR = BEAT * 4; // 82.76 frames

// Seconds into the track where the video starts: 8 bars before the final drop (157.17 s), so the drop
// lands on the logo reveal and the song's own ending lands on the end card. From `node analyze.mjs`:
// first downbeat 1.303 s, bar 1.379 s, final drop at bar 113 → start at bar 105.
export const AUDIO_START = 1.303 + 105 * ((60 / BPM) * 4);

export type SceneId = 'hook' | 'question' | 'logo' | 'research' | 'levels' | 'board' | 'map' | 'story' | 'agents' | 'end';

const PLAN: [SceneId, number][] = [
  ['hook', 4],
  ['question', 4],
  ['logo', 2],
  ['research', 3],
  ['levels', 4],
  ['board', 8],
  ['map', 4],
  ['story', 6],
  ['agents', 3],
  ['end', 4],
];

let bars = 0;
export const SCENES = PLAN.map(([id, len]) => {
  const s = { id, bar: bars, bars: len, from: Math.round(bars * BAR), frames: Math.round((bars + len) * BAR) - Math.round(bars * BAR) };
  bars += len;
  return s;
});

export const TOTAL = Math.round(bars * BAR);

/** Frame of beat n within a scene (beats can be fractional). */
export const beat = (n: number) => Math.round(n * BEAT);

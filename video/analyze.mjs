// Find where the 174 BPM grid sits in the track and where the drop is, so the video can start on a downbeat
// with the drop landing on the logo reveal. Usage: node analyze.mjs public/toul-instrumental.mp3
import { execFileSync } from 'node:child_process';

const file = process.argv[2];
const RATE = 11025;
const BPM = 174;
const LOGO_BAR = 8; // the logo appears 8 bars into the video (hook 4 + question 4)

const raw = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 'f32le', 'pipe:1'], { maxBuffer: 1 << 30 });
const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);

// Onset envelope: positive change in short-window energy, 5.8 ms hops.
const HOP = 64;
const WIN = 512;
const env = [];
let prev = 0;
for (let i = 0; i + WIN < pcm.length; i += HOP) {
  let e = 0;
  for (let j = 0; j < WIN; j++) e += pcm[i + j] * pcm[i + j];
  e = Math.log1p(e);
  env.push(Math.max(0, e - prev));
  prev = e;
}
const hopSec = HOP / RATE;
const beatSec = 60 / BPM;
const barSec = beatSec * 4;

// Phase: the offset whose beat grid collects the most onset energy.
let best = { phase: 0, score: -1 };
for (let p = 0; p < beatSec; p += 0.001) {
  let s = 0;
  for (let t = p; t < pcm.length / RATE; t += beatSec) {
    const k = Math.round(t / hopSec);
    for (let d = -1; d <= 1; d++) s += env[k + d] || 0;
  }
  if (s > best.score) best = { phase: p, score: s };
}

// Downbeat: of the 4 beat positions, the one whose beats are strongest (kick on 1).
const beatStrength = [0, 0, 0, 0];
for (let n = 0, t = best.phase; t < pcm.length / RATE; n++, t += beatSec) beatStrength[n % 4] += env[Math.round(t / hopSec)] || 0;
const down = beatStrength.indexOf(Math.max(...beatStrength));
const first = best.phase + down * beatSec;

// Loudness per bar from the first downbeat.
const bars = [];
for (let t = first; t + barSec < pcm.length / RATE; t += barSec) {
  let e = 0;
  const a = Math.floor(t * RATE);
  const b = Math.floor((t + barSec) * RATE);
  for (let i = a; i < b; i++) e += pcm[i] * pcm[i];
  bars.push(10 * Math.log10(e / (b - a) + 1e-12));
}

// Drop: the biggest bar-to-bar jump in loudness (averaged over 2 bars after vs 2 before), after the intro.
let drop = { bar: 0, jump: -Infinity };
for (let i = 8; i < bars.length - 2; i++) {
  const jump = (bars[i] + bars[i + 1]) / 2 - (bars[i - 1] + bars[i - 2]) / 2;
  if (jump > drop.jump) drop = { bar: i, jump };
}

const start = first + (drop.bar - LOGO_BAR) * barSec;
console.log(`grid phase ${best.phase.toFixed(3)} s, first downbeat ${first.toFixed(3)} s`);
console.log(`bar loudness (dB):\n${bars.map((v, i) => `${String(i).padStart(3)} ${(first + i * barSec).toFixed(2).padStart(7)}s ${'#'.repeat(Math.max(0, Math.round(v + 45)))}`).join('\n')}`);
console.log(`drop at bar ${drop.bar} (${(first + drop.bar * barSec).toFixed(3)} s, +${drop.jump.toFixed(1)} dB)`);
console.log(`AUDIO_START = ${Math.max(0, start).toFixed(3)}`);

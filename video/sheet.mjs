// Render a contact sheet: one still per given bar (fractional ok), tiled into out/sheet.png.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
const BAR = (60 * 60 / 174) * 4;
const bars = process.argv.slice(2).map(Number);
fs.mkdirSync('out/sheet', { recursive: true });
for (const f of fs.readdirSync('out/sheet')) fs.unlinkSync(`out/sheet/${f}`);
bars.forEach((b, i) => {
  const frame = Math.round(b * BAR);
  execFileSync('npx', ['remotion', 'still', 'Launch', `out/sheet/${String(i).padStart(2, '0')}.png`, `--frame=${frame}`, '--scale=0.5', '--log=error'], { stdio: 'inherit', shell: true });
});
const cols = 3;
const rows = Math.ceil(bars.length / cols);
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', 'out/sheet/%02d.png', '-vf', `tile=${cols}x${rows}:padding=6:color=white`, 'out/sheet.png']);
console.log('out/sheet.png');

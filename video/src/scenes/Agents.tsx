import { AbsoluteFill, useCurrentFrame } from 'remotion';
import { Spectral, split } from '../components/Glass';
import { C, F } from '../theme';
import { beat } from '../timing';
import { prog, rise } from '../lib';

const NAMES = ['Claude Code', 'Codex', 'Cursor', 'Gemini CLI', 'Antigravity', 'any MCP client'];

export const Agents = () => {
  const f = useCurrentFrame();
  const head = prog(f, 0, 14);
  const step = beat(1);
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', fontFamily: F.sans }}>
      <div style={{ ...rise(head, 20), fontSize: 44, color: C.text2, letterSpacing: -0.8 }}>Works with</div>
      <div style={{ position: 'relative', height: 180, width: 1700, marginTop: 6, overflow: 'hidden' }}>
        {NAMES.map((n, i) => {
          const at = beat(0.75) + i * step;
          const pin = prog(f, at, 11);
          const pout = i < NAMES.length - 1 ? prog(f, at + step, 11) : 0;
          if (f < at - 2 || pout >= 1) return null;
          const last = i === NAMES.length - 1;
          return (
            <div
              key={n}
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                justifyContent: 'center',
                alignItems: 'center',
                fontSize: 148,
                fontWeight: 650,
                letterSpacing: -6,
                color: C.text,
                opacity: pin * (1 - pout),
                transform: `translateY(${(1 - pin) * 120 - pout * 120}px)`,
                filter: pin < 1 || pout > 0 ? `blur(${(1 - pin) * 8 + pout * 8}px)` : undefined,
                textShadow: last ? undefined : split(pin * (1 - pout), 20),
              }}
            >
              {last ? <Spectral speed={2}>{n}</Spectral> : n}
            </div>
          );
        })}
      </div>
      <div style={{ ...rise(prog(f, beat(6.5), 16), 16), marginTop: 26, fontFamily: F.mono, fontSize: 24, color: C.text3 }}>one MCP server · no dependencies · MIT</div>
    </AbsoluteFill>
  );
};

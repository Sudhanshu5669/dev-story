// The Team scene's closing beat. The board steps back, the Run panel from the real board (ui/views/run.js)
// starts `devstory run` and streams its output, then the scoreboard shows how each agent did.
import { Cursor } from '../components/Cursor';
import { Glass } from '../components/Glass';
import { C, F } from '../theme';
import { beat } from '../timing';
import { prog, rise, useCaption, useLayout, useSceneFrame } from '../lib';
import { AgentBadge } from './Team';

export const RUN_AT = 18; // beat the panel takes over
const CLICK = 19.5; // Start run
const SCORES_AT = 25.5;

// The runner's own output lines, with the markers the panel colours (▶ started, ✓ merged, ✕ failed).
const LINES: [number, string][] = [
  [20, '▶ VOI-4 → codex: needs tier 2; codex is the cheapest tier that fits'],
  [20.5, '▶ VOI-9 → gemini: needs tier 1; gemini is the cheapest tier that fits'],
  [21.5, '✕ VOI-9 failed (gemini, 4 min, plan): latency test flaky'],
  [22, '▶ VOI-9 → codex: escalated after 2 failures'],
  [23, '✓ VOI-4 merged (codex, 6 min, ~$0.38, 3 files)'],
  [24, '✓ VOI-9 merged (codex, 3 min, ~$0.21, 2 files)'],
  [24.5, 'Finished: 2 merged, 1 failed attempt, 0 blocked.'],
];
const lineColor = (l: string) => (l.startsWith('✓') ? C.done : l.startsWith('✕') ? C.blocked : l.startsWith('Finished') ? C.text : C.text2);

const SCORES: { id: 'claude' | 'codex' | 'gemini'; passed: string; first: string; cost: string; per: string }[] = [
  { id: 'codex', passed: '5/6', first: '80%', cost: '~$1.05', per: '~$0.21' },
  { id: 'claude', passed: '4/4', first: '100%', cost: '$2.18', per: '$0.55' },
  { id: 'gemini', passed: '3/6', first: '50%', cost: 'plan', per: 'plan' },
];

const PX_WIDE = 1010; // panel left
const PY = 300;
const PW = 790;

export const RunBeat = () => {
  const f = useSceneFrame();
  const capStyle = useCaption();
  const PX = useLayout().vertical ? 930 : PX_WIDE; // a phone crops the stage's outer 60 px
  if (f < beat(RUN_AT) - 2) return null;
  const inP = prog(f, beat(RUN_AT), 20);
  const scores = prog(f, beat(SCORES_AT), 18);
  const running = f >= beat(CLICK) && f < beat(24.5);
  const cap = f >= beat(SCORES_AT) ? 'And see how each agent really did.' : 'Start it from the board. Stop it any time.';
  const capAt = f >= beat(SCORES_AT) ? SCORES_AT : RUN_AT;
  const btn = (label: string, kind: 'primary' | 'sub' | 'danger') => (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        height: 44,
        padding: '0 22px',
        borderRadius: 9,
        fontSize: 19,
        fontWeight: 600,
        background: kind === 'primary' ? C.text : kind === 'danger' ? C.blocked : 'rgba(255,255,255,.07)',
        color: kind === 'primary' ? '#111' : '#fff',
        boxShadow: kind === 'sub' ? `inset 0 0 0 1px ${C.line2}` : undefined,
      }}
    >
      {label}
    </span>
  );
  const field = (label: string, value: string) => (
    <div style={{ flex: 1 }}>
      <div style={{ fontSize: 16, color: C.text2, marginBottom: 6 }}>{label}</div>
      <div style={{ height: 42, borderRadius: 8, background: 'rgba(255,255,255,.06)', boxShadow: `inset 0 0 0 1px ${C.line}`, display: 'flex', alignItems: 'center', padding: '0 12px', fontFamily: F.mono, fontSize: 18, color: value ? C.text : C.text3 }}>{value || 'default'}</div>
    </div>
  );

  return (
    <>
      <div key={capAt} style={{ ...rise(prog(f, beat(capAt), 14), 12), ...capStyle, fontFamily: F.sans, color: C.text2, letterSpacing: -0.4 }}>
        {cap}
      </div>

      {/* the Run panel */}
      <Glass
        radius={18}
        rim={0.6}
        style={{
          position: 'absolute',
          left: PX,
          top: PY,
          width: PW,
          padding: '26px 30px 28px',
          fontFamily: F.sans,
          opacity: inP * (1 - scores),
          transform: `translateY(${(1 - inP) * 60 - scores * 30}px) scale(${1 - scores * 0.04})`,
          filter: scores > 0 ? `blur(${scores * 8}px)` : undefined,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontSize: 26, fontWeight: 650, color: C.text }}>Run agents</span>
          <span style={{ fontSize: 18, color: running ? C.done : C.text3 }}>{running ? `Running · ${Math.max(1, Math.round((f - beat(CLICK)) / 60))} s` : f >= beat(24.5) ? 'Finished: 2 merged' : 'Idle'}</span>
        </div>
        <div style={{ display: 'flex', gap: 16, marginTop: 20 }}>
          {field('Agents at once', '2')}
          {field('Minutes per attempt', '')}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 14, fontSize: 18, color: C.text }}>
          <span style={{ width: 20, height: 20, borderRadius: 5, background: C.ready, display: 'grid', placeItems: 'center', fontSize: 14, color: '#fff' }}>✓</span>
          Review each ticket by an agent from another vendor
        </div>
        <div style={{ display: 'flex', gap: 12, marginTop: 20 }}>
          {running ? btn('Stop', 'danger') : (
            <>
              {btn('Preview', 'sub')}
              {btn('Start run', 'primary')}
            </>
          )}
        </div>
        <div
          style={{
            marginTop: 20,
            height: 268,
            borderRadius: 10,
            background: 'rgba(6,6,10,.7)',
            boxShadow: `inset 0 0 0 1px ${C.line}`,
            padding: '14px 16px',
            fontFamily: F.mono,
            fontSize: 16.5,
            lineHeight: '33px',
            overflow: 'hidden',
          }}
        >
          {LINES.map(([at, l]) => {
            const p = prog(f, beat(at), 8);
            if (p <= 0) return null;
            return (
              <div key={at} style={{ opacity: p, transform: `translateX(${(1 - p) * 14}px)`, color: lineColor(l), fontWeight: l.startsWith('Finished') ? 700 : 400, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {l}
              </div>
            );
          })}
        </div>
      </Glass>

      {/* the scoreboard */}
      {scores > 0 ? (
        <Glass radius={18} rim={0.6} style={{ position: 'absolute', left: PX - 60, top: PY + 40, width: PW + 120, padding: '28px 34px', fontFamily: F.sans, opacity: scores, transform: `translateY(${(1 - scores) * 50}px)` }}>
          <div style={{ fontSize: 26, fontWeight: 650, color: C.text, marginBottom: 18 }}>Scores</div>
          <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr 1fr 1fr 1fr', rowGap: 18, alignItems: 'center', fontFamily: F.mono, fontSize: 20, color: C.text2 }}>
            {['Agent', 'Passed', 'First try', 'Cost', 'Per pass'].map((h) => (
              <div key={h} style={{ fontFamily: F.sans, fontSize: 16, color: C.text3, textAlign: h === 'Agent' ? 'left' : 'right' }}>{h}</div>
            ))}
            {SCORES.map((r, i) => {
              const p = prog(f, beat(SCORES_AT + 0.75 + i * 0.5), 12);
              const cells = [r.passed, r.first, r.cost, r.per];
              return [
                <div key={`${r.id}-a`} style={{ ...rise(p, 10) }}>
                  <AgentBadge id={r.id} size={1.2} />
                </div>,
                ...cells.map((c, k) => (
                  <div key={`${r.id}-${k}`} style={{ ...rise(p, 10), textAlign: 'right', color: k === 3 ? C.text : C.text2 }}>
                    {c}
                  </div>
                )),
              ];
            })}
          </div>
          <div style={{ marginTop: 22, fontFamily: F.mono, fontSize: 15, color: C.text3, opacity: prog(f, beat(SCORES_AT + 2.5), 14) }}>
            routing uses this record to pick between agents on the same tier
          </div>
        </Glass>
      ) : null}

      <Cursor
        start={beat(RUN_AT) + 10}
        path={[
          [beat(RUN_AT) + 10, 1620, 980],
          [beat(CLICK), PX + 236, PY + 244, true],
          [beat(22), PX + 520, PY + 560],
        ]}
      />
    </>
  );
};

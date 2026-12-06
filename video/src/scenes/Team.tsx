// 06 · Many agents: Claude, Codex and Gemini share one board. Each ticket goes to the cheapest agent
// strong enough for its tier; a failing ticket escalates; another vendor reviews before a merge; every
// card shows who built it and what it cost. Colours, badges and cost notation match the real board
// (ui/views/board.js): an agent's hue is a hash of its id, ~ means estimated, "plan" a subscription.
import { AbsoluteFill, spring } from 'remotion';
import { Glass } from '../components/Glass';
import { Kicker } from '../components/Kicker';
import { C, F } from '../theme';
import { beat } from '../timing';
import { prog, rise, useCaption, useSceneFrame } from '../lib';
import { RunBeat, RUN_AT } from './TeamRun';

// ---------- agents ----------

type AgentId = 'claude' | 'codex' | 'gemini';
// hue = the board's agentHue(id): claude 22, codex 291, gemini 93
export const AGENTS: { id: AgentId; vendor: string; tier: number; price: string; hue: number }[] = [
  { id: 'claude', vendor: 'Anthropic', tier: 3, price: 'reported by the CLI', hue: 22 },
  { id: 'codex', vendor: 'OpenAI', tier: 2, price: '$1.25 / $10 per MTok', hue: 291 },
  { id: 'gemini', vendor: 'Google', tier: 1, price: 'subscription', hue: 93 },
];
export const hueOf = (id: AgentId) => AGENTS.find((a) => a.id === id)!.hue;

export const AgentBadge: React.FC<{ id: AgentId; size?: number }> = ({ id, size = 1 }) => {
  const h = hueOf(id);
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 7 * size,
        padding: `0 ${11 * size}px 0 ${3 * size}px`,
        height: 26 * size,
        borderRadius: 999,
        background: `hsl(${h} 55% 50% / .16)`,
        color: `hsl(${h} 62% 66%)`,
        fontFamily: F.sans,
        fontSize: 16 * size,
        fontWeight: 550,
        whiteSpace: 'nowrap',
      }}
    >
      <i style={{ display: 'grid', placeItems: 'center', width: 20 * size, height: 20 * size, borderRadius: 99, background: `hsl(${h} 60% 55%)`, color: '#fff', fontStyle: 'normal', fontFamily: F.mono, fontSize: 11 * size, fontWeight: 700 }}>
        {id[0].toUpperCase()}
      </i>
      {id}
    </span>
  );
};

// ---------- the story, on the beat ----------

type Col = 'ready' | 'working' | 'done';
type Card = {
  col: Col;
  agent: AgentId | null; // holder while open, finisher when done
  tried: AgentId[]; // earlier agents, for the trail
  tier: number;
  up: boolean; // tier raised by failures
  fails: number;
  note: { text: string; color: string } | null;
  cost: string | null;
};

const TICKETS: Record<string, { title: string; meta: string; tier: number }> = {
  'VOI-2': { title: 'Define the TTS contract', meta: 'interface · tts', tier: 3 },
  'VOI-3': { title: 'Shared HTTP client with retry', meta: 'feature · tts', tier: 2 },
  'VOI-8': { title: 'Contract test suite', meta: 'test · tts', tier: 1 },
  'VOI-10': { title: 'Guide: add a TTS provider', meta: 'docs · tts', tier: 1 },
  'VOI-4': { title: 'ElevenLabs streaming provider', meta: 'feature · tts', tier: 2 },
};

type Ev = [number, string, Partial<Card> | ((c: Card) => Partial<Card>)];
const red = C.blocked;
const EVENTS: Ev[] = [
  // the plan lands, every ticket tagged with the tier of agent it needs
  ...Object.keys(TICKETS).map((id, i): Ev => [1.5 + i * 0.25, id, { col: 'ready' }]),
  // each goes to the cheapest agent strong enough
  [3, 'VOI-2', { col: 'working', agent: 'claude' }],
  [3.5, 'VOI-3', { col: 'working', agent: 'codex' }],
  [4, 'VOI-8', { col: 'working', agent: 'gemini' }],
  // gemini fails the tests twice: the ticket now needs a tier 2 agent
  [5.5, 'VOI-8', { col: 'ready', agent: null, fails: 1, note: { text: '✕ failed: 3 tests red', color: red } }],
  [6, 'VOI-8', { col: 'working', agent: 'gemini', note: null }],
  [7.5, 'VOI-8', { col: 'ready', agent: null, fails: 2, tier: 2, up: true, tried: ['gemini'], note: { text: '✕ failed again → needs tier 2', color: red } }],
  [8, 'VOI-2', { col: 'done', cost: '$0.84' }],
  [9, 'VOI-8', { col: 'working', agent: 'claude', note: null }],
  // codex finishes; a reviewer from another vendor sends it back once
  [10, 'VOI-3', { note: { text: 'in review · gemini', color: 'hsl(93 62% 66%)' } }],
  [11.5, 'VOI-3', { note: { text: '✕ rejected: no test for 429', color: red } }],
  [13.5, 'VOI-3', { note: { text: '✓ approved by gemini', color: C.green } }],
  [12.5, 'VOI-8', { col: 'done', cost: '$0.52' }],
  [13, 'VOI-10', { col: 'working', agent: 'gemini' }],
  [14.5, 'VOI-3', { col: 'done', cost: '~$0.46', note: null }],
  [15, 'VOI-4', { col: 'working', agent: 'codex' }],
  [16, 'VOI-10', { col: 'done', cost: 'plan' }],
];
// running total in the header, from the done tickets above
const SPEND: [number, number][] = [[8, 0.84], [12.5, 1.36], [14.5, 1.82]];

const CAPTIONS: [number, string][] = [
  [2.5, 'Each ticket goes to the cheapest agent strong enough for it.'],
  [5.5, 'Two failures? It escalates to a stronger agent.'],
  [10, 'Before anything merges, an agent from another vendor reviews it.'],
  [14.5, 'Every card shows who built it, and what it cost.'],
];

const blank = (id: string): Card => ({ col: 'ready', agent: null, tried: [], tier: TICKETS[id].tier, up: false, fails: 0, note: null, cost: null });

/** The board after every event at or before beat t. Events are applied in beat order. */
function boardAt(t: number) {
  const cards: Record<string, Card> = {};
  const order: Record<string, number> = {}; // when a card entered its current column, for stacking
  [...EVENTS].sort((a, b) => a[0] - b[0]).forEach(([bt, id, ch], i) => {
    if (bt > t) return;
    const prev = cards[id] ?? blank(id);
    const next = { ...prev, ...(typeof ch === 'function' ? ch(prev) : ch) };
    if (next.col === 'done' && !next.agent) next.agent = prev.agent;
    if (!cards[id] || next.col !== prev.col) order[id] = bt * 100 + i;
    cards[id] = next;
  });
  return { cards, order };
}

const TIMES = [...new Set(EVENTS.map((e) => e[0]))].sort((a, b) => a - b);

// ---------- layout ----------

const COLS: [Col, string, string][] = [
  ['ready', 'Ready', C.ready],
  ['working', 'In progress', C.working],
  ['done', 'Done', C.done],
];
export const BX = 640; // board left
export const BY = 330; // board top
const CW = 370;
const CG = 20;
const HEAD = 58;
const CH = 128;
const GAP = 12;

function slotsAt(t: number) {
  const { cards, order } = boardAt(t);
  const slot: Record<string, [number, number]> = {};
  COLS.forEach(([c], ci) => {
    const ids = Object.keys(cards).filter((id) => cards[id].col === c);
    ids.sort((a, b) => (c === 'done' ? order[b] - order[a] : order[a] - order[b]));
    ids.forEach((id, k) => (slot[id] = [ci * (CW + CG), HEAD + k * (CH + GAP)]));
  });
  return slot;
}
const SLOTS = TIMES.map((t) => ({ t, slot: slotsAt(t) }));
const spr = (f: number) => spring({ frame: f, fps: 60, config: { damping: 19, stiffness: 190, mass: 0.75 } });

/** Where a card is at frame f: springs from slot to slot as the board changes. */
function placeOf(id: string, f: number) {
  let pos: [number, number] | null = null;
  let x = 0;
  let y = 0;
  let enterAt = -1;
  for (const s of SLOTS) {
    const target = s.slot[id];
    if (!target) continue;
    const at = beat(s.t);
    if (!pos) {
      [x, y] = target;
      pos = target;
      enterAt = at;
      continue;
    }
    if (target[0] !== pos[0] || target[1] !== pos[1]) {
      const p = f >= at ? spr(f - at) : 0;
      x += (target[0] - pos[0]) * p;
      y += (target[1] - pos[1]) * p;
      pos = target;
    }
  }
  return { x, y, enterAt };
}

/** Frame of the last event that touched this card, for the flash. */
const touchedAt = (id: string, f: number) => EVENTS.filter(([bt, e]) => e === id && beat(bt) <= f).reduce((m, [bt]) => Math.max(m, beat(bt)), -999);

// ---------- scene ----------

/** bare: no headline, for the README hero loop. */
export const Team: React.FC<{ bare?: boolean }> = ({ bare }) => {
  const f = useSceneFrame();
  const capStyle = useCaption();
  const t = f / beat(1); // beats into the scene
  const { cards } = boardAt(t);
  const runIn = prog(f, beat(RUN_AT), 22); // the Run beat (TeamRun.tsx) takes over the right side
  const spent = SPEND.reduce((v, [bt, usd]) => (t >= bt ? usd : v), 0);
  const spentFlash = Math.exp(-(f - SPEND.reduce((m, [bt]) => (t >= bt ? beat(bt) : m), -999)) / 12);
  const cap = CAPTIONS.reduce<[number, string] | null>((c, x) => (t >= x[0] ? x : c), null);

  return (
    <AbsoluteFill style={{ fontFamily: F.sans }}>
      {bare ? null : <Kicker n="06" label="Many agents" title="Or hand it to a team of agents." />}
      {/* caption: what this beat shows, so it reads with the sound off */}
      {cap ? (
        <div key={cap[0]} style={{ ...rise(prog(f, beat(cap[0]), 14), 12), ...capStyle, color: C.text2, letterSpacing: -0.4, opacity: prog(f, beat(cap[0]), 14) * Math.max(0, 1 - runIn * 3) }}>
          {cap[1]}
        </div>
      ) : null}
      <div style={{ position: 'absolute', right: 120, top: 120, fontFamily: F.mono, fontSize: 26, color: C.text2, opacity: prog(f, beat(1), 18) * (1 - runIn), fontVariantNumeric: 'tabular-nums' }}>
        <span style={{ color: C.done, textShadow: `0 0 ${spentFlash * 22}px ${C.done}` }}>${spent.toFixed(2)}</span> spent
      </div>

      {/* roster: who is on the team, their tier and how they're priced */}
      <div style={{ position: 'absolute', left: 120, top: BY, width: 470, opacity: 1 - runIn * 0.85, transform: `translateX(${-runIn * 40}px)` }}>
        {AGENTS.map((a, i) => {
          const p = prog(f, beat(0.5 + i * 0.25), 14);
          const busy = Object.values(cards).some((c) => c.col === 'working' && c.agent === a.id);
          return (
            <Glass key={a.id} radius={14} rim={0.35} style={{ ...rise(p, 18), marginBottom: 14, padding: '18px 22px', display: 'flex', alignItems: 'center', gap: 16 }}>
              <AgentBadge id={a.id} size={1.15} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 17, color: C.text2 }}>{a.vendor}</div>
                <div style={{ fontFamily: F.mono, fontSize: 14.5, color: C.text3, marginTop: 2 }}>{a.price}</div>
              </div>
              <span style={{ fontFamily: F.mono, fontSize: 16, padding: '3px 9px', borderRadius: 6, background: 'rgba(255,255,255,.06)', color: a.tier === 3 ? C.ready : C.text2 }}>T{a.tier}</span>
              <span style={{ width: 10, height: 10, borderRadius: 5, background: busy ? C.working : 'rgba(255,255,255,.18)', boxShadow: busy ? `0 0 12px ${C.working}` : undefined }} />
            </Glass>
          );
        })}
        <div style={{ ...rise(prog(f, beat(2), 16), 10), marginTop: 18, fontFamily: F.mono, fontSize: 16.5, lineHeight: 1.6, color: C.text3 }}>
          works with Claude Code · Codex · Gemini CLI
          <br />
          Antigravity · Cursor · any MCP client
        </div>
      </div>

      {/* the board */}
      <div style={{ position: 'absolute', left: BX, top: BY, width: 3 * CW + 2 * CG, height: 700, opacity: 1 - runIn * 0.75, transform: `translateX(${-runIn * 470}px) scale(${1 - runIn * 0.06})`, transformOrigin: '0 0' }}>
        {COLS.map(([c, label, color], ci) => (
          <div
            key={c}
            style={{
              position: 'absolute',
              left: ci * (CW + CG),
              top: 0,
              width: CW,
              height: 660,
              borderRadius: 16,
              background: 'linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,.01) 20%), rgba(12,12,18,.86)',
              boxShadow: `0 0 0 1px ${C.line2}, inset 0 1px 0 rgba(255,255,255,.1)`,
              opacity: prog(f, ci * 3, 16),
            }}
          >
            <div style={{ height: HEAD, display: 'flex', alignItems: 'center', gap: 12, padding: '0 20px', fontSize: 21, fontWeight: 600, color: C.text }}>
              <span style={{ width: 13, height: 13, borderRadius: 7, boxShadow: `inset 0 0 0 2.5px ${color}` }} />
              {label}
              <span style={{ marginLeft: 'auto', fontFamily: F.mono, fontSize: 18, color: C.text3 }}>{Object.values(cards).filter((x) => x.col === c).length}</span>
            </div>
          </div>
        ))}
        {Object.keys(TICKETS).map((id) => {
          const card = cards[id];
          const { x, y, enterAt } = placeOf(id, f);
          if (!card || enterAt < 0) return null;
          const enter = spr(f - enterAt);
          const flash = Math.exp(-(f - touchedAt(id, f)) / 10);
          const failing = card.note?.color === red;
          const accent = failing ? red : card.col === 'working' ? C.working : card.col === 'done' ? C.done : C.ready;
          const pulse = card.col === 'working' ? 0.5 + 0.5 * Math.sin(f / 6) : 0;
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
                background: failing ? 'rgba(52,22,20,.92)' : card.col === 'working' ? 'rgba(48,30,26,.9)' : 'rgba(30,30,40,.88)',
                boxShadow: `0 0 0 1px ${card.col === 'done' && !failing ? C.line2 : accent}, 0 0 ${24 + pulse * 18}px -4px ${card.col === 'working' ? `rgba(242,106,46,${0.3 + pulse * 0.25})` : 'transparent'}, 0 0 0 ${flash * 7}px ${accent}40`,
                opacity: Math.min(1, enter * 1.3),
                transform: `translateY(${(1 - enter) * -60}px) scale(${0.92 + 0.08 * enter}) translateX(${failing ? Math.sin(f * 1.3) * flash * 6 : 0}px)`,
                padding: '12px 16px',
              }}
            >
              <div style={{ fontSize: 16, color: card.note ? card.note.color : C.text3, fontWeight: card.note ? 600 : 400, whiteSpace: 'nowrap' }}>{card.note ? card.note.text : TICKETS[id].meta}</div>
              <div style={{ marginTop: 5, fontSize: 21.5, fontWeight: 600, lineHeight: '27px', color: card.col === 'done' ? C.text2 : C.text, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {card.col === 'done' ? <span style={{ color: C.done }}>✓ </span> : null}
                {TICKETS[id].title}
              </div>
              <div style={{ position: 'absolute', left: 16, right: 14, bottom: 12, display: 'flex', alignItems: 'center', gap: 10, fontFamily: F.mono, fontSize: 16, color: C.text3 }}>
                {card.col !== 'done' ? (
                  <span style={{ padding: '1px 7px', borderRadius: 5, background: card.up ? `${red}26` : 'rgba(255,255,255,.07)', color: card.up ? red : card.tier === 3 ? C.ready : C.text3 }}>
                    {card.up ? '↑' : ''}T{card.tier}
                  </span>
                ) : null}
                {card.fails ? <span style={{ color: red }}>✕{card.fails}</span> : null}
                {card.cost ? <span style={{ color: C.text2 }}>{card.cost}</span> : null}
                <span style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {card.tried.filter((a) => a !== card.agent).map((a) => (
                    <i key={a} style={{ width: 9, height: 9, borderRadius: 5, background: `hsl(${hueOf(a)} 60% 55%)` }} />
                  ))}
                  {card.tried.length && card.agent ? <span style={{ color: C.text3, margin: '0 2px' }}>→</span> : null}
                  {card.agent ? <AgentBadge id={card.agent} /> : null}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <RunBeat />
    </AbsoluteFill>
  );
};

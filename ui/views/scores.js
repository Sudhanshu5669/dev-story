// Scores: how each agent has actually done on this project. Computed in the browser from the
// same events as every other view (shared/scoreboard.js), so it updates live and follows replay.

import { esc, plural } from '../lib.js';
import { scoreboard, SCORE_COLUMNS, fmtTok, fmtUsd, fmtPct } from '/shared/scoreboard.js';
import { agentHue } from './board.js';

const NUMERIC = new Set(SCORE_COLUMNS.map(([h]) => h).filter((h) => h !== 'Agent'));
const TIP = {
  'First try': 'Tickets this agent passed on its first attempt without a later review rejection, out of the tickets it tried.',
  Failed: 'Attempts that failed, timed out or errored.',
  Rejected: 'Passed attempts a reviewer from another vendor sent back.',
  'Handed off': 'Tickets this agent failed that another agent later finished.',
  Cost: 'Reported by the CLI, or ~estimated from tokens and the price in agents.json. "plan" means a subscription.',
  'Per pass': 'All spending, failed attempts included, divided by passed attempts.',
};

export function renderScores(el, { s, app }) {
  const board = scoreboard(s, app.agents || []);
  if (board.empty) {
    el.innerHTML = `<div class="empty"><h1>No scores yet</h1><p>Each time an agent finishes, fails or times out on a ticket, it shows up here with what it cost. Run <code>devstory scores</code> for the same table in a terminal.</p></div>`;
    return;
  }
  const t = board.totals;
  const head = SCORE_COLUMNS.map(([h]) => `<th scope="col" class="${NUMERIC.has(h) ? 'num' : ''}"${TIP[h] ? ` title="${esc(TIP[h])}"` : ''}>${h}</th>`).join('');
  const rows = board.agents
    .map((a, i) => {
      const cells = SCORE_COLUMNS.map(([h, f]) =>
        h === 'Agent'
          ? `<th scope="row"><span class="agent-badge" style="--hue:${agentHue(a.agent)}"><i>${esc(a.agent.slice(0, 1).toUpperCase())}</i>${esc(a.agent)}</span></th>`
          : `<td class="num">${esc(f(a))}</td>`
      ).join('');
      const types = Object.entries(a.byType)
        .sort((x, y) => y[1].attempts - x[1].attempts)
        .map(([type, v]) => `${esc(type)} ${v.passed}/${v.attempts}`)
        .join(' · ');
      return `<tr style="--i:${i}">${cells}</tr><tr class="by-type"><td></td><td colspan="${SCORE_COLUMNS.length - 1}">${types}</td></tr>`;
    })
    .join('');
  el.innerHTML = `
    <header class="board-bar"><div class="bar-text"><h1>Scores</h1>
      <p class="bar-meta">${plural(board.agents.length, 'agent')} · ${t.passed} passed of ${plural(t.attempts, 'attempt')} · ${fmtTok(t.inputTokens)} in / ${fmtTok(t.outputTokens)} out · ${fmtUsd(t.costUsd)} known cost${
        app.cursor !== null ? ' · as of this point in the replay' : ''
      }</p></div></header>
    <div class="sheet scores-wrap">
      <table class="scores">
        <thead><tr>${head}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="muted small">~ estimated from the price table in agents.json · plan = subscription · ? = no price set. Hover a column name for what it counts. First-try rate across all agents: ${fmtPct(
        board.agents.reduce((n, a) => n + a.firstTryPasses, 0) / Math.max(1, board.agents.reduce((n, a) => n + a.tickets, 0))
      )}.</p>
    </div>`;
}

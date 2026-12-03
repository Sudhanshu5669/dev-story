// Story: how the project was built, step by step, in the order a developer would build it.
// Practice mode hides how each step was done so the reader can try it first.

import { buildStory } from '/shared/story.js';
import { esc, inline, paras, diff, span, plural, label, ICON, NOTE_LABEL } from '../lib.js';

const bound = new WeakSet();

export function renderStory(el, { s, app, actions }) {
  const story = buildStory(s);
  if (!story.chapters.length) {
    el.innerHTML = `<div class="empty"><h1>No story yet</h1><p>Each ticket the agent finishes becomes a step here, written so you can follow along and build it yourself.</p></div>`;
    return;
  }
  const stepOf = new Map();
  for (const ch of story.chapters) for (const x of ch.steps) stepOf.set(x.ticket.id, x.n);
  const st = story.stats;
  const built = story.chapters.flatMap((c) => c.steps).filter((x) => x.done).length;

  el.innerHTML = `
    <div class="reader ${app.practice ? 'practice' : ''}">
      <nav class="toc" aria-label="Steps">
        ${story.chapters.map((ch) => `
          <p class="toc-title">${esc(ch.plan.goal)}</p>
          <ol>${ch.steps.map((x) => `
            <li><a href="#step-${x.n}" data-goto="step-${x.n}" class="${x.done ? 'done' : `s-${x.ticket.status}`}"><span class="n">${x.n}</span>${esc(x.ticket.title)}</a></li>`).join('')}
          </ol>`).join('')}
        ${story.glossary.length ? `<a class="toc-extra" href="#glossary" data-goto="glossary">Concepts (${story.glossary.length})</a>` : ''}
      </nav>

      <article class="sheet">
        <header class="story-head">
          <div>
            <h1>How ${esc(story.title)} was built</h1>
            <p class="muted">${built} of ${plural(st.steps, 'step')} built · ${plural(st.concepts, 'concept')} · ${plural(st.files, 'file')} ${diff(st.added, st.removed)}${st.startedAt && st.lastAt ? ` · ${span(st.startedAt, st.lastAt)}` : ''}</p>
          </div>
          <div class="story-tools">
            <label class="switch-toggle"><input type="checkbox" data-practice ${app.practice ? 'checked' : ''}><span class="track"></span>Practice mode</label>
            <a class="btn-sub" href="/api/projects/${app.route.projectId}/story.md" download="${esc(story.title)}-story.md">${ICON.download}Markdown</a>
          </div>
        </header>
        ${app.practice ? '<p class="hint-bar">Practice mode: each step shows the goal first. Try building it, then reveal how it was done.</p>' : ''}
        ${story.chapters.map((ch) => chapter(ch, stepOf, app)).join('')}
        ${glossary(story.glossary)}
      </article>
    </div>`;

  if (bound.has(el)) return;
  bound.add(el);
  el.addEventListener('click', (e) => {
    if (app.route.view !== 'story') return;
    const go = e.target.closest('[data-goto]');
    if (go) {
      e.preventDefault();
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById(go.dataset.goto)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
      return;
    }
    const reveal = e.target.closest('[data-reveal]');
    if (reveal) {
      const id = reveal.dataset.reveal;
      app.revealed.has(id) ? app.revealed.delete(id) : app.revealed.add(id);
      return actions.rerender();
    }
    const hint = e.target.closest('[data-hint]');
    if (hint) {
      app.hints.set(hint.dataset.hint, (app.hints.get(hint.dataset.hint) || 0) + 1);
      return actions.rerender();
    }
  });
  el.addEventListener('change', (e) => {
    if (e.target.matches('[data-practice]')) {
      app.practice = e.target.checked;
      actions.rerender();
    }
  });
}

function chapter(ch, stepOf, app) {
  const { plan } = ch;
  const a = plan.architecture;
  return `
    <section class="chapter" id="ch-${ch.index}">
      <h2>${esc(plan.goal)}</h2>
      ${paras(plan.summary)}
      ${a.style ? `<p><b>Approach:</b> ${inline(a.style)}</p>` : ''}
      ${a.modules.length ? `
        <h3>Modules</h3>
        <ul class="modules">${a.modules.map((m) => `<li><code>${esc(m.name)}</code><span>${inline(m.responsibility)}</span></li>`).join('')}</ul>` : ''}
      ${a.decisions.length ? `
        <h3>Key decisions</h3>
        <ul class="decisions">${a.decisions.map((d) => `
          <li><b>${esc(d.title)}.</b> ${inline(d.choice)}.${d.why ? ` ${inline(d.why)}` : ''}${d.alternatives.length ? ` <span class="muted">Ruled out: ${d.alternatives.map(inline).join(', ')}.</span>` : ''}</li>`).join('')}
        </ul>` : ''}
    </section>
    ${ch.steps.map((x) => step(x, stepOf, app)).join('')}`;
}

function step(x, stepOf, app) {
  const t = x.ticket;
  const c = t.completion || {};
  const notes = [...x.decisions, ...x.problems, ...x.learnings, ...x.notes];
  const highlights = c.highlights || [];
  const explained = new Set(highlights.map((h) => h.file));
  const code = x.files.find((f) => f.snippet && explained.has(f.path)) || x.files.find((f) => f.snippet);
  const hidden = app.practice && x.done && !app.revealed.has(t.id);
  const shown = app.hints.get(t.id) || 0;
  const ex = c.exercise;
  const chip = (d) => `<a class="chip" href="#step-${stepOf.get(d.id)}" data-goto="step-${stepOf.get(d.id)}"><span>${stepOf.get(d.id)}</span>${esc(d.title)}</a>`;

  const exercise = ex?.task ? `
    <div class="box exercise">
      <h4>Try it yourself</h4>
      <p>${inline(ex.task)}</p>
      ${ex.success ? `<p><b>You’re done when</b> ${inline(ex.success)}</p>` : ''}
      ${ex.hints?.length ? `<ol class="hints">${ex.hints.slice(0, shown).map((h) => `<li>${inline(h)}</li>`).join('')}</ol>
        ${shown < ex.hints.length ? `<button class="btn-sub" data-hint="${t.id}">Show hint ${shown + 1} of ${ex.hints.length}</button>` : ''}` : ''}
    </div>` : '';

  return `
    <section class="step ${x.done ? 'done' : ''}" id="step-${x.n}">
      <header class="step-head">
        <span class="step-n">${x.n}</span>
        <div>
          <h3>${esc(t.title)}</h3>
          <div class="step-meta">${label(t.type)}<button class="link" data-open="${t.id}">${t.id}</button>${x.done ? '' : `<span class="muted">${t.status === 'in_progress' ? 'being built now' : t.status === 'blocked' ? 'blocked' : 'not built yet'}</span>`}</div>
        </div>
      </header>

      ${x.builtOn.length ? `<div class="chips"><span class="muted small">Builds on</span>${x.builtOn.map(chip).join('')}</div>` : ''}
      ${hidden || !x.done || !(c.narrative && c.walkthrough?.length) ? paras(t.description) : ''}

      ${hidden ? `
        <div class="box practice-box">
          <h4>Your turn</h4>
          ${t.acceptance.length ? `<p>It’s done when:</p><ul>${t.acceptance.map((a) => `<li>${inline(a)}</li>`).join('')}</ul>` : ''}
          ${exercise}
          <button class="btn" data-reveal="${t.id}">Show how it was built</button>
        </div>` : x.done ? `
        ${c.narrative ? `<div class="narrative">${paras(c.narrative)}</div>` : paras(c.summary)}
        ${x.concepts.length ? `<h4>Concepts</h4><dl class="concepts">${x.concepts.map((k) => `
          <dt>${esc(k.name)}</dt>
          <dd>
            ${paras(k.explanation)}
            ${k.theory ? `<p class="concept-label">How it works</p>${paras(k.theory)}` : ''}
            ${k.example ? `<p class="concept-label">Worked example</p>${paras(k.example)}` : ''}
          </dd>`).join('')}</dl>` : ''}
        ${notes.length ? `<h4>Along the way</h4>${notes.map((n) => `<div class="note n-${n.kind}"><span class="note-kind">${NOTE_LABEL[n.kind] || 'Note'}</span><p>${inline(n.text)}</p></div>`).join('')}` : ''}
        ${highlights.length || code ? `<h4>Code</h4>
          ${highlights.length ? `<ul class="code-notes">${highlights.map((h) => `<li><code>${esc(h.file)}</code>${h.symbol ? ` · <code>${esc(h.symbol)}</code>` : ''}${h.explanation ? ` — ${inline(h.explanation)}` : ''}</li>`).join('')}</ul>` : ''}
          ${code ? `<figure class="code"><figcaption>${esc(code.path)}</figcaption><pre><code>${esc(dedent(code.snippet))}</code></pre></figure>` : ''}` : ''}
        ${c.walkthrough?.length ? `<h4>Follow the code</h4><ol class="walkthrough">${c.walkthrough.map((part) => `<li>${inline(part)}</li>`).join('')}</ol>` : ''}
        ${c.verify ? `<div class="box verify"><h4>Check it works</h4><p>${inline(c.verify)}</p></div>` : ''}
        ${app.practice ? '' : exercise}
        ${app.practice ? `<button class="btn-sub" data-reveal="${t.id}">Hide again</button>` : ''}` : `
        ${t.acceptance.length ? `<p class="muted">It’s done when:</p><ul class="muted">${t.acceptance.map((a) => `<li>${inline(a)}</li>`).join('')}</ul>` : ''}
        ${t.status === 'blocked' && t.statusReason ? `<div class="alert red"><b>Blocked:</b> ${inline(t.statusReason)}</div>` : ''}`}
    </section>`;
}

/** Strip the indentation every non-blank line shares, so a fragment from inside a class reads cleanly. */
function dedent(code) {
  const lines = code.replace(/\s+$/, '').split('\n');
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(Math.min(cut, l.match(/^[ \t]*/)[0].length))).join('\n');
}

function glossary(items) {
  if (!items.length) return '';
  return `
    <section class="chapter" id="glossary">
      <h2>Concepts</h2>
      <dl class="concepts">${items.map((g) => `
        <dt>${esc(g.name)} <span class="muted small">${g.steps.map((n) => `<a href="#step-${n}" data-goto="step-${n}">step ${n}</a>`).join(', ')}</span></dt>
        <dd>${g.explanation ? inline(g.explanation) : ''}</dd>`).join('')}
      </dl>
    </section>`;
}

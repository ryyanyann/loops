import { S, save } from '../db.js';
import { esc, fmtDur, statusLabel } from '../ui.js';
import { go } from '../router.js';
import { projectHost, patternOf, projectProgress } from '../models.js';
import { bump } from '../counter.js';
import * as sessions from '../sessions.js';
import { weekSeconds, streakDays } from './stats.js';
import { thumbHTML, newProjectSheet, hydrate } from './projects.js';

export function home() {
  const active = S.projects.filter((p) => p.status === 'active').sort((a, b) => b.updatedAt - a.updatedAt);
  const queued = S.projects.filter((p) => p.status === 'queued');
  const h = new Date().getHours();
  const hello = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const rowsWeek = S.sessions.filter((s) => s.start > Date.now() - 7 * 864e5).reduce((a, s) => a + (s.rows || 0), 0);
  return {
    tab: 'home',
    html: `
    <header class="page-head">
      <div><p class="muted small">${hello}</p><h1>Loops</h1></div>
      <a class="icon-btn" href="#/settings" aria-label="Settings">⚙︎</a>
    </header>
    <div class="stat-strip">
      <div><b>${fmtDur(weekSeconds())}</b><span>this week</span></div>
      <div><b>${rowsWeek}</b><span>rows this week</span></div>
      <div><b>${streakDays()}🔥</b><span>day streak</span></div>
    </div>
    <div class="quick-row">
      <a class="quick" href="#/counter"><span>⊕</span>Quick counter</a>
      <button class="quick" data-act="new-project"><span>✦</span>New project</button>
      <a class="quick" href="#/patterns"><span>▤</span>Add pattern</a>
    </div>
    <section>
      <h2>On the needles</h2>
      ${active.length ? `<div class="cards">${active.map(card).join('')}</div>` : `
        <div class="empty"><p>No projects in progress yet.</p><button class="btn primary" data-act="new-project">Start a project</button></div>`}
    </section>
    ${queued.length ? `<section><h2>Up next</h2><ul class="list">${queued.map((p) => `
      <li><a class="list-item" href="#/project/${p.id}/info">${thumbHTML(p, 'xs')}<span class="grow">${esc(p.name)}</span><span class="muted small">${statusLabel(p.status)}</span></a></li>`).join('')}</ul></section>` : ''}
    `,
    mount: hydrate,
    actions: {
      'new-project': () => newProjectSheet(),
      'home-plus': async (b) => {
        const p = S.projects.find((x) => x.id === b.dataset.id);
        await bump(projectHost(p), p.counters[0], +1);
        const card = b.closest('.pcard');
        card.querySelector('.pc-count').textContent = p.counters[0].count;
        const pr = projectProgress(p);
        if (pr != null) card.querySelector('.bar i').style.width = `${pr * 100}%`;
      },
    },
  };
}

function card(p) {
  const pat = patternOf(p);
  const pr = projectProgress(p);
  const c = p.counters[0];
  const running = sessions.active()?.projectId === p.id;
  return `<div class="pcard">
    <a href="#/project/${p.id}/counter" class="pc-main">
      ${thumbHTML(p, 'md')}
      <div class="pc-body">
        <b>${esc(p.name)}</b>
        <span class="muted small">${pat ? esc(pat.name) : esc(p.craft === 'crochet' ? 'Crochet' : 'Knitting')} · ${fmtDur(sessions.projectSeconds(p.id))}${running ? ' · <span class="live">● live</span>' : ''}</span>
        <span class="pc-ctr">${esc(c.name)} <b class="pc-count">${c.count}</b>${c.target ? ` / ${c.target}` : ''}</span>
        ${pr != null ? `<span class="bar"><i style="width:${pr * 100}%"></i></span>` : ''}
      </div>
    </a>
    <button class="round-btn primary" data-act="home-plus" data-id="${p.id}" aria-label="Add a row">＋</button>
  </div>`;
}

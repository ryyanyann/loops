import { S } from '../db.js';
import { esc, fmtDur } from '../ui.js';
import * as sessions from '../sessions.js';

const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
const startOfDay = (ts = Date.now()) => { const d = new Date(ts); d.setHours(0, 0, 0, 0); return d.getTime(); };

export function weekSeconds() {
  const since = startOfDay() - 6 * 864e5;
  let s = S.sessions.filter((x) => x.start >= since).reduce((a, x) => a + x.seconds, 0);
  if (sessions.active()) s += sessions.elapsed();
  return s;
}
export function streakDays() {
  const days = new Set(S.sessions.map((s) => dayKey(s.start)));
  if (sessions.active()) days.add(dayKey(Date.now()));
  let n = 0, t = startOfDay();
  if (!days.has(dayKey(t))) t -= 864e5; // today not started yet still keeps yesterday's streak
  while (days.has(dayKey(t))) { n++; t -= 864e5; }
  return n;
}

export function stats() {
  const all = S.sessions;
  const total = all.reduce((a, s) => a + s.seconds, 0) + (sessions.active() ? sessions.elapsed() : 0);
  const rows = all.reduce((a, s) => a + (s.rows || 0), 0) + (sessions.active()?.rows || 0);
  const year = new Date().getFullYear();
  const finished = S.projects.filter((p) => p.status === 'done' && p.finishedAt && new Date(p.finishedAt).getFullYear() === year);
  // last 14 days
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d0 = startOfDay() - i * 864e5;
    const secs = all.filter((s) => s.start >= d0 && s.start < d0 + 864e5).reduce((a, s) => a + s.seconds, 0);
    days.push({ d0, secs });
  }
  const max = Math.max(1800, ...days.map((d) => d.secs));
  const W = 340, H = 140, bw = W / 14;
  const bars = days.map((d, i) => {
    const h = (d.secs / max) * (H - 24);
    const lbl = new Date(d.d0).toLocaleDateString(undefined, { weekday: 'narrow' });
    return `<rect x="${i * bw + 3}" y="${H - 18 - h}" width="${bw - 6}" height="${Math.max(h, d.secs ? 2 : 0)}" rx="3" class="${i === 13 ? 'today' : ''}"><title>${fmtDur(d.secs)}</title></rect>
      <text x="${i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${lbl}</text>`;
  }).join('');
  const perProject = S.projects.map((p) => ({ p, secs: sessions.projectSeconds(p.id), rows: all.filter((s) => s.projectId === p.id).reduce((a, s) => a + (s.rows || 0), 0) }))
    .filter((x) => x.secs > 0).sort((a, b) => b.secs - a.secs);
  const topSecs = perProject[0]?.secs || 1;
  const finishedTimes = S.projects.filter((p) => p.status === 'done').map((p) => ({ p, secs: sessions.projectSeconds(p.id), days: p.finishedAt && p.startedAt ? Math.max(1, Math.round((p.finishedAt - p.startedAt) / 864e5)) : null }));

  return {
    tab: 'stats',
    html: `
      <header class="page-head"><h1>Stats</h1></header>
      <div class="stat-grid">
        <div><b>${fmtDur(total)}</b><span>crafting, all time</span></div>
        <div><b>${fmtDur(weekSeconds())}</b><span>last 7 days</span></div>
        <div><b>${rows.toLocaleString()}</b><span>rows counted</span></div>
        <div><b>${streakDays()} 🔥</b><span>day streak</span></div>
        <div><b>${finished.length}</b><span>finished in ${year}</span></div>
        <div><b>${all.length ? fmtDur(total / all.length) : '—'}</b><span>avg session</span></div>
      </div>
      <div class="card"><h4>Last 14 days</h4><svg class="bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutes crafted per day">${bars}</svg></div>
      <div class="card"><h4>Time per project</h4>
        ${perProject.length ? `<ul class="list">${perProject.map(({ p, secs, rows }) => `
          <li><a class="list-item col" href="#/project/${p.id}/info"><span class="row-between"><b>${esc(p.name)}</b><span>${fmtDur(secs)}</span></span>
          <span class="bar"><i style="width:${(secs / topSecs) * 100}%"></i></span><span class="muted small">${rows} rows${p.status === 'done' ? ' · finished' : ''}</span></a></li>`).join('')}</ul>`
          : '<p class="muted small">Start counting in a project — sessions are timed automatically.</p>'}
      </div>
      ${finishedTimes.length ? `<div class="card"><h4>How long things took</h4><ul class="list">${finishedTimes.map(({ p, secs, days }) => `
        <li class="list-item"><span class="grow">${esc(p.name)}</span><span class="muted small">${fmtDur(secs)} knitting${days ? ` over ${days} day${days > 1 ? 's' : ''}` : ''}</span></li>`).join('')}</ul></div>` : ''}
    `,
  };
}

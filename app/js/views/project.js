import { S, save, remove, byId, putFile, delFile, fileURL, getFile, uid, setKV } from '../db.js';
import { esc, fmtDur, fmtClock, fmtDate, toast, formSheet, confirmSheet, sheet, pickFile, resizeImage, hydrateImages,
  CRAFTS, STATUSES, YARN_WEIGHTS, SIZES, sizeLabel, statusLabel, toDateInput, fromDateInput } from '../ui.js';
import { go, refresh } from '../router.js';
import { projectHost, patternOf, sizesOf, metersNeeded, metersAssigned, ownedTools, newProject, patternYarns } from '../models.js';
import { counterHTML, miniBarHTML, counterActions, bump } from '../counter.js';
import { parseGuide, forSize, stepRepeat, isRowStep, applySizeHTML } from '../guide.js';
import { gridHTML, readingDir, newChart } from '../chart.js';
import { mountViewer } from '../pdfview.js';
import { keepAwake } from '../wakelock.js';
import * as sessions from '../sessions.js';

const activeCounter = new Map();
const activeChart = new Map();
let chartZoom = 1;
let showAllSizes = false;

const TABS = [['counter', 'Counter'], ['guide', 'Guide'], ['pattern', 'Pattern'], ['chart', 'Chart'], ['info', 'Info']];

export function project(id, tab = 'counter') {
  const p = byId('projects', id);
  if (!p) return { html: '<div class="empty"><p>Project not found.</p><a class="btn" href="#/projects">Back</a></div>' };
  if (!TABS.some(([k]) => k === tab)) tab = 'counter';
  const host = projectHost(p);
  const pat = () => patternOf(p);
  let viewer = null, timerInt = null, offSess = null;

  const getActive = () => activeCounter.get(p.id) || p.counters[0].id;
  const setActive = (cid) => activeCounter.set(p.id, cid);

  // ---------- partial renderers ----------
  const body = () => document.getElementById('tabbody');
  const mini = () => document.getElementById('minibar');
  function paint() {
    if (tab === 'counter') body().innerHTML = counterHTML(host, getActive());
    else if (tab === 'guide') body().innerHTML = guideHTML();
    else if (tab === 'chart') body().innerHTML = chartHTML();
    else if (tab === 'info') { body().innerHTML = infoHTML(); hydrateImages(body(), fileURL); }
    if (mini()) mini().innerHTML = miniBarHTML(host);
    paintTimer();
  }
  function paintTimer() {
    const t = document.getElementById('timer');
    if (!t) return;
    const a = sessions.active();
    const live = a && a.projectId === p.id;
    t.classList.toggle('live', !!live);
    t.innerHTML = live ? `● ${fmtClock(sessions.elapsed())}` : `⏱ ${fmtDur(sessions.projectSeconds(p.id))}`;
  }

  // ---------- guide ----------
  function guideState() {
    const pt = pat();
    const sizes = sizesOf(pt);
    const steps = forSize(parseGuide(pt?.guideText), sizes, p.sizeIdx || 0);
    const n = sizes.length;
    const g = (p.guide ||= { pos: 0, rep: 0, sync: true });
    g.pos = Math.min(Math.max(0, g.pos || 0), Math.max(0, steps.length - 1));
    return { pt, steps, n, g, si: p.sizeIdx || 0 };
  }
  function guideHTML() {
    const { pt, steps, n, g, si } = guideState();
    if (!pt) return emptyLink('A guide walks you through your pattern one step at a time.', 'Create a pattern for this project', 'make-pattern');
    if (!steps.length) return `<div class="empty"><p>No guide for <b>${esc(pt.name)}</b> yet.</p><p class="muted small">Paste the pattern text (or pull it straight from the PDF) and it's split into tappable steps — showing only the numbers for your size.</p><a class="btn primary" href="#/pattern/${pt.id}/guide">Build the guide</a></div>`;
    const step = steps[g.pos];
    const reps = stepRepeat(step, si, n);
    const prev = steps[g.pos - 1], next = steps[g.pos + 1];
    const doneFrac = (g.pos + (reps > 1 ? g.rep / reps : 0)) / steps.length;
    const sizes = sizesOf(pt);
    return `<div class="guide">
      <div class="g-top">
        <span class="bar"><i style="width:${doneFrac * 100}%"></i></span>
        <span class="muted small">Step ${g.pos + 1} / ${steps.length}</span>
        ${sizes.length > 1 ? `<button class="pill" data-act="pick-size">Size ${esc(sizes[si] || '?')}</button>` : ''}
      </div>
      ${step.section ? `<p class="g-section">${esc(step.section)}</p>` : ''}
      ${prev ? `<p class="g-prev">${applySizeHTML(prev.text, si, n, showAllSizes)}</p>` : ''}
      <button class="g-card" data-act="g-next">
        <span class="g-text">${applySizeHTML(step.text, si, n, showAllSizes)}</span>
        ${reps > 1 ? `<span class="g-rep">${g.rep + 1} <small>of ${reps}</small></span>` : ''}
        <span class="muted small">tap to continue</span>
      </button>
      ${next ? `<p class="g-nextline"><span class="muted">Next:</span> ${applySizeHTML(next.text, si, n, showAllSizes)}</p>` : '<p class="g-nextline muted">Last step 🎉</p>'}
      <div class="btn-row"><button class="btn ghost" data-act="g-prev">◀ Back</button><button class="btn primary grow" data-act="g-next">Next ▶</button></div>
      <div class="g-tools">
        <label class="check"><input type="checkbox" data-act="g-sync" ${g.sync ? 'checked' : ''}> <span>Row steps move the row counter</span></label>
        ${n > 1 ? `<label class="check"><input type="checkbox" data-act="g-all" ${showAllSizes ? 'checked' : ''}> <span>Show all sizes</span></label>` : ''}
        <div class="btn-row"><button class="btn small" data-act="g-list">All steps</button><a class="btn small" href="#/pattern/${pt.id}/guide">Edit guide</a></div>
      </div>
    </div>`;
  }
  async function guideMove(dir) {
    const { steps, n, g, si } = guideState();
    if (!steps.length) return;
    sessions.touch(p.id);
    if (dir > 0) {
      const step = steps[g.pos];
      const reps = stepRepeat(step, si, n);
      if (g.rep + 1 < reps) g.rep++;
      else if (g.pos < steps.length - 1) { g.pos++; g.rep = 0; }
      else { toast('🎉 You reached the end of the pattern!', 3500); return; }
      if (g.sync && isRowStep(step, si, n)) await bump(host, p.counters[0], +1);
    } else {
      if (g.rep > 0) g.rep--;
      else if (g.pos > 0) { g.pos--; g.rep = stepRepeat(steps[g.pos], si, n) - 1; }
      else return;
      if (g.sync && isRowStep(steps[g.pos], si, n)) await bump(host, p.counters[0], -1);
    }
    await save('projects', p);
    paint();
  }

  // ---------- chart ----------
  function chartHTML() {
    const pt = pat();
    if (!pt) return emptyLink('Follow colourwork & stitch charts row by row.', 'Create a pattern for this project', 'make-pattern');
    const charts = pt.charts || [];
    if (!charts.length) return `<div class="empty"><p>No charts yet.</p><p class="muted small">Draw the chart once, then follow it row by row — it can follow your row counter automatically.</p><button class="btn primary" data-act="chart-new">Add a chart</button></div>`;
    const ch = charts.find((c) => c.id === activeChart.get(p.id)) || charts[0];
    const rs = (p.chartRows[ch.id] ||= { row: 1, follow: true });
    const main = p.counters[0];
    const current = rs.follow ? (main.count % ch.rows) + 1 : rs.row;
    const fit = Math.floor((Math.min(window.innerWidth, 720) - 64) / (ch.cols + 1.5));
    const cell = Math.max(10, Math.min(40, Math.round(fit * chartZoom)));
    return `<div class="chartview">
      ${charts.length > 1 ? `<div class="chips scroll-x">${charts.map((c) => `<button class="chip ${c.id === ch.id ? 'on' : ''}" data-act="chart-sel" data-id="${c.id}">${esc(c.name)}</button>`).join('')}</div>` : ''}
      <div class="row-between"><div><b>Row ${current}</b> <span class="muted small">of ${ch.rows} · ${readingDir(ch, current)}</span></div>
        <div class="btn-row tight"><button class="round-btn sm" data-act="chart-row" data-d="-1">−</button><button class="round-btn sm" data-act="chart-row" data-d="1">＋</button></div></div>
      <div class="chart-scroll">${gridHTML(ch, { current, cellPx: cell })}</div>
      <div class="g-tools">
        <label class="check"><input type="checkbox" data-act="chart-follow" ${rs.follow ? 'checked' : ''}> <span>Follow the row counter${rs.follow && main.count >= ch.rows ? ` (repeat #${Math.floor(main.count / ch.rows) + 1})` : ''}</span></label>
        <div class="btn-row"><button class="btn small" data-act="chart-zoom" data-z="0.8">－ Zoom</button><button class="btn small" data-act="chart-zoom" data-z="1.25">＋ Zoom</button>
        <a class="btn small" href="#/pattern/${pt.id}/chart/${ch.id}">Edit chart</a><button class="btn small" data-act="chart-new">＋ New</button></div>
        <p class="muted small">Tap any row to jump to it.</p>
      </div>
    </div>`;
  }

  // ---------- info ----------
  function infoHTML() {
    const pt = pat();
    const sizes = sizesOf(pt);
    const need = metersNeeded(p), have = metersAssigned(p);
    const kind = p.craft === 'crochet' ? 'hook' : 'needle';
    const owned = p.needleMm ? ownedTools(p.needleMm, kind) : [];
    const ps = S.sessions.filter((s) => s.projectId === p.id).sort((a, b) => b.start - a.start);
    const live = sessions.active();
    const rows = ps.reduce((a, s) => a + (s.rows || 0), 0) + (live?.projectId === p.id ? live.rows || 0 : 0);
    const weights = new Set([p.yarnWeight, ...patternYarns(pt).map((y) => y.weight)].filter(Boolean));
    const suggestions = need && have < need ? S.yarn.filter((y) => (!weights.size || weights.has(y.weight)) && (y.metersPerSkein || 0) * (y.skeins || 0) >= need - have && !(p.yarns || []).some((a) => a.yarnId === y.id)) : [];
    return `<div class="info">
      <div class="card">
        <div class="row-between"><h3>${esc(p.name)}</h3><button class="btn small" data-act="edit">Edit</button></div>
        <div class="seg small">${STATUSES.map(([k, l]) => `<button class="${p.status === k ? 'on' : ''}" data-act="status" data-s="${k}">${l}</button>`).join('')}</div>
        <dl class="facts">
          <dt>Pattern</dt><dd>${pt ? `<a href="#/pattern/${pt.id}">${esc(pt.name)}</a>` : '<span class="muted">none</span>'}</dd>
          ${sizes.length ? `<dt>Size</dt><dd><button class="linkish" data-act="pick-size">${esc(sizes[p.sizeIdx] || '—')}</button></dd>` : ''}
          <dt>Craft</dt><dd>${esc((CRAFTS.find(([k]) => k === p.craft) || [, ''])[1])}</dd>
          <dt>${kind === 'hook' ? 'Hook' : 'Needles'}</dt><dd>${p.needleMm ? `${sizeLabel(p.needleMm, kind)} ${owned.length ? `<span class="ok">✓ you own ${owned.length}</span>` : `<span class="warn">not in your stash</span>`}` : '<span class="muted">—</span>'}</dd>
          ${p.yarnWeight ? `<dt>Yarn weight</dt><dd>${esc(p.yarnWeight)}</dd>` : ''}
          <dt>Started</dt><dd>${fmtDate(p.startedAt) || '—'}</dd>
          ${p.finishedAt ? `<dt>Finished</dt><dd>${fmtDate(p.finishedAt)}</dd>` : ''}
        </dl>
      </div>

      <div class="card">
        <div class="row-between"><h4>Yarn</h4><button class="btn small" data-act="yarn-add">＋ From stash</button></div>
        ${need ? `<div class="yarn-check ${have >= need ? 'good' : 'short'}">${have >= need ? `✓ Enough yarn: ${Math.round(have)} m assigned for ${Math.round(need)} m needed` : `${Math.round(have)} m of ${Math.round(need)} m — short by <b>${Math.round(need - have)} m</b>`}</div>` : `<p class="muted small">Set “meters needed” (Edit) or on the pattern to check whether you have enough.</p>`}
        ${(p.yarns || []).length ? `<ul class="list">${p.yarns.map((a, i) => {
          const y = byId('yarn', a.yarnId);
          if (!y) return '';
          return `<li class="list-item"><span class="swatch" style="background:${esc(y.colorHex || '#ccc')}"></span>
            <span class="grow col"><b>${esc(y.name)}</b><span class="muted small">${a.skeins} skein${a.skeins == 1 ? '' : 's'} · ${Math.round((y.metersPerSkein || 0) * a.skeins)} m</span></span>
            ${a.used ? '<span class="pill ok">used</span>' : `<button class="btn small" data-act="yarn-use" data-i="${i}">Mark used</button>`}
            <button class="icon-btn" data-act="yarn-del" data-i="${i}" aria-label="Remove">✕</button></li>`;
        }).join('')}</ul>` : ''}
        ${suggestions.length ? `<p class="muted small">In your stash that could work: ${suggestions.slice(0, 4).map((y) => `<b>${esc(y.name)}</b> (${Math.round(y.metersPerSkein * y.skeins)} m)`).join(', ')}</p>` : ''}
      </div>

      <div class="card">
        <div class="row-between"><h4>Time</h4><button class="btn small" data-act="log-time">＋ Log time</button></div>
        <div class="stat-strip in">
          <div><b>${fmtDur(sessions.projectSeconds(p.id))}</b><span>total</span></div>
          <div><b>${ps.length}</b><span>sessions</span></div>
          <div><b>${rows}</b><span>rows counted</span></div>
        </div>
        ${ps.length ? `<details><summary class="muted small">Session history</summary><ul class="list">${ps.slice(0, 40).map((s) => `
          <li class="list-item small"><span class="grow">${new Date(s.start).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><span>${fmtDur(s.seconds)}${s.rows ? ` · ${s.rows} rows` : ''}</span><button class="icon-btn" data-act="sess-del" data-id="${s.id}" aria-label="Delete session">✕</button></li>`).join('')}</ul></details>` : ''}
      </div>

      <div class="card">
        <div class="row-between"><h4>Photos</h4><button class="btn small" data-act="photo-add">＋ Photo</button></div>
        ${(p.photos || []).length ? `<div class="photos">${p.photos.map((fid) => `<button class="photo" data-act="photo-view" data-id="${fid}"><img data-file="${fid}" alt=""></button>`).join('')}</div>` : '<p class="muted small">Add progress shots and the finished make.</p>'}
      </div>

      <div class="card">
        <h4>Notes</h4>
        <textarea id="pnotes" rows="5" placeholder="Mods, gauge, who it's for…">${esc(p.notes || '')}</textarea>
      </div>

      <button class="btn danger ghost block" data-act="delete">Delete project</button>
    </div>`;
  }

  function emptyLink(text, label, act) {
    return `<div class="empty"><p>${text}</p><button class="btn primary" data-act="${act}">${label}</button></div>`;
  }

  async function ensurePattern() {
    let pt = pat();
    if (!pt) {
      pt = await save('patterns', { name: p.name, craft: p.craft, sizes: '', charts: [], guideText: '' });
      p.patternId = pt.id; await save('projects', p);
    }
    return pt;
  }

  async function setStatus(s) {
    const was = p.status;
    p.status = s;
    if (s === 'done' && was !== 'done') {
      p.finishedAt = Date.now();
      if (sessions.active()?.projectId === p.id) await sessions.end();
      toast('🎉 Finished! Well done.', 3000);
    }
    if (s === 'active' && !p.startedAt) p.startedAt = Date.now();
    if (s !== 'done') p.finishedAt = null;
    await save('projects', p);
    paint();
    if (s === 'done' && (p.yarns || []).some((a) => !a.used) && (await confirmSheet('Subtract the yarn assigned to this project from your stash?', { ok: 'Yes, update stash', danger: false, title: 'Update stash?' }))) {
      for (let i = 0; i < p.yarns.length; i++) if (!p.yarns[i].used) await useYarn(i, true);
      paint();
    }
  }

  async function useYarn(i, silent) {
    const a = p.yarns[i];
    const y = byId('yarn', a.yarnId);
    if (y) { y.skeins = Math.max(0, Math.round(((y.skeins || 0) - a.skeins) * 100) / 100); (y.usedIn ||= []).push({ projectId: p.id, skeins: a.skeins, at: Date.now() }); await save('yarn', y); }
    a.used = true;
    await save('projects', p);
    if (!silent) toast(`Stash updated: ${esc(y?.name || 'yarn')} now ${y?.skeins ?? 0} skeins`);
  }

  function pickSize() {
    const sizes = sizesOf(pat());
    sheet({
      title: 'Your size',
      body: `<div class="size-grid">${sizes.map((s, i) => `<button class="btn ${i === p.sizeIdx ? 'primary' : ''}" data-i="${i}">${esc(s)}</button>`).join('')}</div>`,
      onMount(el, api) { el.querySelectorAll('[data-i]').forEach((b) => b.onclick = async () => { p.sizeIdx = +b.dataset.i; await save('projects', p); api.close(); paint(); }); },
    });
  }

  function editDetails() {
    const pats = S.patterns.slice().sort((a, b) => a.name.localeCompare(b.name));
    formSheet({
      title: 'Edit project',
      values: { ...p, patternId: p.patternId || '', needleMm: p.needleMm ?? '', metersNeeded: p.metersNeeded ?? '', startedAt: toDateInput(p.startedAt), finishedAt: toDateInput(p.finishedAt) },
      fields: [
        { name: 'name', label: 'Name', full: true },
        { name: 'patternId', label: 'Pattern', type: 'select', full: true, options: [['', '— none —'], ...pats.map((x) => [x.id, x.name])] },
        { name: 'craft', label: 'Craft', type: 'select', options: CRAFTS },
        { name: 'needleMm', label: 'Needle / hook (mm)', type: 'select', options: [['', '—'], ...SIZES.map(([mm]) => [mm, `${mm} mm`])] },
        { name: 'yarnWeight', label: 'Yarn weight', type: 'select', options: [['', '—'], ...YARN_WEIGHTS.map((w) => [w, w])] },
        { name: 'metersNeeded', label: 'Meters needed', type: 'number', step: 1, placeholder: 'from pattern' },
        { name: 'startedAt', label: 'Started', type: 'date' },
        { name: 'finishedAt', label: 'Finished', type: 'date' },
      ],
      async onSubmit(v) {
        Object.assign(p, { name: v.name || p.name, patternId: v.patternId || null, craft: v.craft, needleMm: v.needleMm ? Number(v.needleMm) : null, yarnWeight: v.yarnWeight, metersNeeded: v.metersNeeded || null, startedAt: fromDateInput(v.startedAt), finishedAt: fromDateInput(v.finishedAt) });
        if (sizesOf(patternOf(p)).length <= p.sizeIdx) p.sizeIdx = 0;
        await save('projects', p); refresh();
      },
    });
  }

  // ---------- view ----------
  const showMini = tab === 'guide' || tab === 'pattern' || tab === 'chart';
  const ctrActions = counterActions(host, { getActive, setActive, rerender: paint });

  return {
    tab: 'projects',
    hideTabbar: true,
    className: `project-view tab-${tab}`,
    html: `
      <header class="topbar">
        <a class="icon-btn" href="#/projects" aria-label="Back">‹</a>
        <h2 class="grow ellipsis">${esc(p.name)}</h2>
        <button id="timer" class="timer" data-act="timer"></button>
      </header>
      <nav class="tabs">${TABS.map(([k, l]) => `<a href="#/project/${p.id}/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</nav>
      ${tab === 'pattern' ? `<div class="pdf-bar">
          <button class="btn small" data-act="pdf-zoom" data-z="0.8">－</button>
          <button class="btn small" data-act="pdf-zoom" data-z="1.25">＋</button>
          <button class="btn small" data-act="pdf-ruler" id="rulerbtn">Row ruler</button>
        </div><div id="pdfbox" class="pdf-box"></div>` : `<section id="tabbody" class="tabbody"></section>`}
      ${showMini ? '<div id="minibar"></div>' : ''}
    `,
    async mount() {
      keepAwake(tab !== 'info');
      paint();
      timerInt = setInterval(paintTimer, 1000);
      offSess = sessions.onSessionChange(paintTimer);
      if (tab === 'info') {
        const ta = document.getElementById('pnotes');
        ta?.addEventListener('change', () => { p.notes = ta.value; save('projects', p); });
      }
      if (tab === 'pattern') {
        const box = document.getElementById('pdfbox');
        const pt = pat();
        if (!pt?.fileId) {
          box.innerHTML = `<div class="empty"><p>No PDF attached${pt ? ` to <b>${esc(pt.name)}</b>` : ''}.</p><button class="btn primary" data-act="attach-pdf">Attach pattern PDF</button></div>`;
          document.querySelector('.pdf-bar').hidden = true;
          return;
        }
        const blob = await getFile(pt.fileId);
        let saveT;
        viewer = await mountViewer(box, blob, {
          ...(p.pdf || {}),
          onState(st) { p.pdf = JSON.parse(JSON.stringify(st)); clearTimeout(saveT); saveT = setTimeout(() => save('projects', p), 500); },
        });
        document.getElementById('rulerbtn').classList.toggle('primary', !!p.pdf?.ruler?.on);
      }
      if (tab === 'chart') {
        body().addEventListener('click', async (e) => {
          const cell = e.target.closest('.chart-grid [data-row]');
          if (!cell) return;
          const ch = (pat().charts || []).find((c) => c.id === activeChart.get(p.id)) || pat().charts[0];
          p.chartRows[ch.id] = { row: +cell.dataset.row, follow: false };
          sessions.touch(p.id);
          await save('projects', p); paint();
        });
      }
    },
    unmount() { clearInterval(timerInt); offSess?.(); viewer?.destroy(); keepAwake(false); },
    actions: {
      ...ctrActions,
      timer: async () => {
        const a = sessions.active();
        if (a && a.projectId === p.id) { await sessions.end(); toast('Session saved'); }
        else { await sessions.startFor(p.id); toast('Timer started — it pauses itself when you stop tapping'); }
        paintTimer();
      },
      'g-next': () => guideMove(+1),
      'g-prev': () => guideMove(-1),
      'g-sync': async (el) => { p.guide.sync = !p.guide.sync; await save('projects', p); paint(); },
      'g-all': () => { showAllSizes = !showAllSizes; paint(); },
      'g-list': () => {
        const { steps, n, si, g } = guideState();
        let lastSec = null;
        sheet({
          title: 'Jump to step', wide: true,
          body: `<ol class="steplist">${steps.map((s, i) => {
            const head = s.section && s.section !== lastSec ? `<li class="sec">${esc(s.section)}</li>` : '';
            lastSec = s.section;
            return `${head}<li><button class="${i === g.pos ? 'on' : ''} ${i < g.pos ? 'done' : ''}" data-i="${i}"><span class="n">${i + 1}</span>${applySizeHTML(s.text, si, n)}</button></li>`;
          }).join('')}</ol>`,
          onMount(el, api) {
            el.querySelector('.on')?.scrollIntoView({ block: 'center' });
            el.querySelectorAll('[data-i]').forEach((b) => b.onclick = async () => { g.pos = +b.dataset.i; g.rep = 0; await save('projects', p); api.close(); paint(); });
          },
        });
      },
      'pick-size': pickSize,
      'make-pattern': async () => { const pt = await ensurePattern(); go(`#/pattern/${pt.id}`); },
      'attach-pdf': async () => {
        const f = await pickFile('application/pdf');
        if (!f) return;
        const pt = await ensurePattern();
        const { importPdfInto } = await import('./patterns.js');
        await importPdfInto(pt, f);
        refresh();
      },
      'pdf-zoom': async (b) => { if (viewer) await viewer.setZoom(viewer.zoom * Number(b.dataset.z)); },
      'pdf-ruler': (b) => { if (viewer) b.classList.toggle('primary', viewer.toggleRuler()); },
      'chart-sel': (b) => { activeChart.set(p.id, b.dataset.id); paint(); },
      'chart-row': async (b) => {
        const pt = pat(); const ch = pt.charts.find((c) => c.id === activeChart.get(p.id)) || pt.charts[0];
        const rs = p.chartRows[ch.id];
        const cur = rs.follow ? (p.counters[0].count % ch.rows) + 1 : rs.row;
        p.chartRows[ch.id] = { row: Math.min(ch.rows, Math.max(1, cur + Number(b.dataset.d))), follow: false };
        sessions.touch(p.id);
        await save('projects', p); paint();
      },
      'chart-follow': async () => {
        const pt = pat(); const ch = pt.charts.find((c) => c.id === activeChart.get(p.id)) || pt.charts[0];
        p.chartRows[ch.id].follow = !p.chartRows[ch.id].follow;
        await save('projects', p); paint();
      },
      'chart-zoom': (b) => { chartZoom = Math.max(0.4, Math.min(3, chartZoom * Number(b.dataset.z))); paint(); },
      'chart-new': async () => {
        const pt = await ensurePattern();
        const ch = newChart(`Chart ${(pt.charts || []).length + 1}`);
        (pt.charts ||= []).push(ch);
        await save('patterns', pt);
        go(`#/pattern/${pt.id}/chart/${ch.id}`);
      },
      edit: editDetails,
      status: (b) => setStatus(b.dataset.s),
      'yarn-add': () => {
        if (!S.yarn.length) { toast('Add yarn to your stash first'); go('#/stash/yarn'); return; }
        formSheet({
          title: 'Assign yarn',
          fields: [
            { name: 'yarnId', label: 'Yarn', type: 'select', full: true, options: S.yarn.map((y) => [y.id, `${y.name}${y.colour ? ` – ${y.colour}` : ''} (${y.skeins || 0} sk)`]) },
            { name: 'skeins', label: 'Skeins for this project', type: 'number', full: true, default: 1 },
          ],
          async onSubmit(v) { (p.yarns ||= []).push({ yarnId: v.yarnId, skeins: v.skeins || 1, used: false }); await save('projects', p); paint(); },
        });
      },
      'yarn-use': async (b) => { await useYarn(+b.dataset.i); paint(); },
      'yarn-del': async (b) => { p.yarns.splice(+b.dataset.i, 1); await save('projects', p); paint(); },
      'log-time': () => formSheet({
        title: 'Log time manually',
        fields: [{ name: 'min', label: 'Minutes', type: 'number', full: true }, { name: 'rows', label: 'Rows (optional)', type: 'number', full: true }],
        async onSubmit(v) {
          if (!(v.min > 0)) return true;
          await save('sessions', { id: uid(), projectId: p.id, start: Date.now() - v.min * 60000, end: Date.now(), seconds: Math.round(v.min * 60), rows: v.rows || 0, manual: true });
          paint();
        },
      }),
      'sess-del': async (b) => { if (await confirmSheet('Delete this session?')) { await remove('sessions', b.dataset.id); paint(); } },
      'photo-add': async () => {
        const f = await pickFile('image/*');
        if (!f) return;
        const id = await putFile(await resizeImage(f));
        (p.photos ||= []).push(id);
        await save('projects', p); paint();
      },
      'photo-view': async (b) => {
        const url = await fileURL(b.dataset.id);
        sheet({
          title: 'Photo', wide: true,
          body: `<img src="${url}" class="photo-full" alt=""><div class="btn-row"><button class="btn small" data-cover>Use as cover</button><button class="btn danger ghost small" data-del>Delete</button></div>`,
          onMount(el, api) {
            el.querySelector('[data-cover]').onclick = async () => { p.photos = [b.dataset.id, ...p.photos.filter((x) => x !== b.dataset.id)]; await save('projects', p); api.close(); paint(); };
            el.querySelector('[data-del]').onclick = async () => { p.photos = p.photos.filter((x) => x !== b.dataset.id); await delFile(b.dataset.id); await save('projects', p); api.close(); paint(); };
          },
        });
      },
      delete: async () => {
        if (!(await confirmSheet(`Delete “${esc(p.name)}” and its counters, photos and time history? This can't be undone.`))) return;
        if (sessions.active()?.projectId === p.id) await setKV('activeSession', null);
        for (const fid of p.photos || []) await delFile(fid);
        for (const s of S.sessions.filter((x) => x.projectId === p.id)) await remove('sessions', s.id);
        await remove('projects', p.id);
        go('#/projects');
      },
    },
  };
}

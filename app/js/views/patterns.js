import { S, save, remove, byId, putFile, delFile, getFile, fileURL } from '../db.js';
import { esc, toast, formSheet, confirmSheet, sheet, pickFile, hydrateImages, CRAFTS, YARN_WEIGHTS, SIZES, sizeLabel } from '../ui.js';
import { go, refresh, back } from '../router.js';
import { parseSizes, parseGuide, forSize, stepRepeat, applySizeHTML, tidyExtractedText } from '../guide.js';
import { thumbnail, extractText, mountViewer } from '../pdfview.js';
import { newChart, gridHTML, paletteHTML, resize } from '../chart.js';
import { newProjectSheet } from './projects.js';
import { ownedTools, patternYarns, metersList } from '../models.js';
import { keepAwake } from '../wakelock.js';

const patThumb = (pt, size = 'md') => pt.thumbId ? `<img class="thumb ${size}" data-file="${pt.thumbId}" alt="">` : `<span class="thumb ${size} ph">${esc((pt.name || '?')[0].toUpperCase())}</span>`;

export async function importPdfInto(pt, file) {
  toast('Saving PDF…');
  if (pt.fileId) await delFile(pt.fileId);
  if (pt.thumbId) await delFile(pt.thumbId);
  pt.fileId = await putFile(file);
  pt.fileName = file.name;
  try { pt.thumbId = await putFile(await thumbnail(file)); } catch (e) { console.warn('thumb failed', e); pt.thumbId = null; }
  await save('patterns', pt);
  toast('PDF saved ✓');
}

// A pattern file: { app:'loops', kind:'pattern', pattern:{...}, files:[{id,type,b64}] }
export async function importPatternPack(file) {
  toast('Importing pattern…', 6000);
  let j;
  try { j = JSON.parse(await file.text()); } catch { throw new Error('That file isn’t a Loops pattern file'); }
  if (j.app !== 'loops' || j.kind !== 'pattern' || !j.pattern) throw new Error('That file isn’t a Loops pattern file');
  const idMap = {};
  for (const f of j.files || []) {
    const bin = atob(f.b64);
    const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    idMap[f.id] = await putFile(new Blob([buf], { type: f.type }));
  }
  const { id, createdAt, updatedAt, ...rest } = j.pattern;
  const pt = { ...rest, fileId: idMap[rest.fileId] || null, thumbId: idMap[rest.thumbId] || null };
  if (pt.fileId && !pt.thumbId) {
    try { pt.thumbId = await putFile(await thumbnail(await getFile(pt.fileId))); } catch { /* no thumb */ }
  }
  await save('patterns', pt);
  toast(`✓ ${esc(pt.name)} added`);
  return pt;
}

// ---------- list ----------
let q = '';
export function patterns() {
  const list = S.patterns.filter((p) => !q || `${p.name} ${p.designer || ''}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    tab: 'patterns',
    html: `
      <header class="page-head"><h1>Patterns</h1><button class="btn primary" data-act="add">＋ Add</button></header>
      ${S.patterns.length > 4 ? `<input class="search" type="search" placeholder="Search patterns" value="${esc(q)}" id="pq">` : ''}
      ${list.length ? `<div class="pat-grid">${list.map((p) => `
        <a class="pat" href="#/pattern/${p.id}">${patThumb(p, 'lg')}<b>${esc(p.name)}</b><span class="muted small">${esc(p.designer || (p.craft === 'crochet' ? 'Crochet' : 'Knitting'))}${p.guideText ? ' · guide' : ''}</span></a>`).join('')}</div>`
        : `<div class="empty"><p>Your pattern library is empty.</p><p class="muted small">Import a PDF from Files, or add a pattern by hand.</p><button class="btn primary" data-act="add">Add a pattern</button></div>`}
    `,
    mount(el) {
      hydrateImages(el, fileURL);
      const inp = el.querySelector('#pq');
      inp?.addEventListener('input', () => { q = inp.value; const pos = inp.selectionStart; refresh().then(() => { const n = document.querySelector('#pq'); n.focus(); n.setSelectionRange(pos, pos); }); });
    },
    actions: { add: () => addPatternSheet() },
  };
}

function addPatternSheet() {
  sheet({
    title: 'Add a pattern',
    body: `<div class="choice">
      <button class="btn primary block" data-pdf>📄 Import a PDF</button>
      <button class="btn block" data-manual>✍︎ Type / paste it in</button>
      <button class="btn block" data-pack>📦 Import a Loops pattern file</button>
    </div>`,
    onMount(el, api) {
      el.querySelector('[data-pdf]').onclick = async () => {
        api.close();
        const f = await pickFile('application/pdf');
        if (!f) return;
        const pt = await save('patterns', { name: f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' '), craft: 'knit', sizes: '', charts: [], guideText: '' });
        await importPdfInto(pt, f);
        go(`#/pattern/${pt.id}`);
        setTimeout(() => editPattern(pt), 300);
      };
      el.querySelector('[data-manual]').onclick = () => { api.close(); editPattern(null); };
      el.querySelector('[data-pack]').onclick = async () => {
        api.close();
        const f = await pickFile('application/json,.json');
        if (!f) return;
        try { const pt = await importPatternPack(f); go(`#/pattern/${pt.id}`); } catch (e) { toast(esc(e.message), 4000); }
      };
    },
  });
}

const yarnRowHTML = (y = {}) => `<div class="yarn-row full">
  <div class="row-between"><input type="text" data-y="name" value="${esc(y.name || '')}" placeholder="Yarn name (optional)" autocomplete="off">
  <button type="button" class="icon-btn" data-yarn-del aria-label="Remove yarn">✕</button></div>
  <div class="yarn-row-fields">
    <label>Weight<select data-y="weight">${[['', '—'], ...YARN_WEIGHTS.map((w) => [w, w])].map(([v, l]) => `<option value="${esc(v)}" ${v === (y.weight || '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
    <label>Meters per size<input type="text" data-y="meters" value="${esc(y.meters || '')}" placeholder="800, 900, 1000" autocomplete="off"></label>
  </div>
</div>`;

export function editPattern(pt) {
  const yarns = patternYarns(pt);
  formSheet({
    title: pt ? 'Pattern details' : 'New pattern',
    values: pt ? { ...pt, needleMm: pt.needleMm ?? '' } : { craft: 'knit' },
    fields: [
      { name: 'name', label: 'Name', full: true },
      { name: 'designer', label: 'Designer', full: true },
      { name: 'craft', label: 'Craft', type: 'select', options: CRAFTS },
      { name: 'needleMm', label: 'Needle / hook (mm)', type: 'select', options: [['', '—'], ...SIZES.map(([mm]) => [mm, `${mm} mm`])] },
      { name: 'sizes', label: 'Sizes (comma separated)', full: true, placeholder: 'XS, S, M, L, XL', hint: 'Lets the guide show only your size’s numbers — e.g. “CO 80 (88, 96)” becomes “CO 88” for size S.' },
      { type: 'html', html: `<div class="full yarns-field"><span class="field-label">Yarns</span>
        <div data-yarns>${(yarns.length ? yarns : [{}]).map(yarnRowHTML).join('')}</div>
        <button type="button" class="btn small" data-yarn-add>＋ Add another yarn</button>
        <small class="hint">Holding two yarns together (e.g. a fingering + a mohair) or using a contrast colour? Add each yarn with its own meters per size.</small></div>` },
      { name: 'gauge', label: 'Gauge', placeholder: '22 sts × 30 rows' },
      { name: 'link', label: 'Link (optional)', placeholder: 'https://…' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 3 },
    ],
    onMount(el) {
      const box = el.querySelector('[data-yarns]');
      el.querySelector('[data-yarn-add]').onclick = () => { box.insertAdjacentHTML('beforeend', yarnRowHTML()); box.lastElementChild.querySelector('input').focus(); };
      box.addEventListener('click', (e) => {
        if (!e.target.closest('[data-yarn-del]')) return;
        const row = e.target.closest('.yarn-row');
        if (box.children.length > 1) row.remove(); else row.querySelectorAll('input, select').forEach((i) => { i.value = ''; });
      });
    },
    async onSubmit(v, form) {
      const ys = [...form.querySelectorAll('.yarn-row')].map((r) => ({
        name: r.querySelector('[data-y=name]').value.trim(),
        weight: r.querySelector('[data-y=weight]').value,
        meters: r.querySelector('[data-y=meters]').value.trim(),
      })).filter((y) => y.name || y.weight || y.meters);
      const target = pt || { charts: [], guideText: '' };
      Object.assign(target, v, { name: v.name || 'Untitled pattern', needleMm: v.needleMm ? Number(v.needleMm) : null, yarns: ys, yarnWeight: ys[0]?.weight || '' });
      delete target.meters; // replaced by yarns[].meters
      await save('patterns', target);
      if (pt) refresh(); else go(`#/pattern/${target.id}`);
    },
  });
}

// ---------- detail ----------
export function pattern(id) {
  const pt = byId('patterns', id);
  if (!pt) return { html: '<div class="empty"><p>Pattern not found.</p><a class="btn" href="#/patterns">Back</a></div>' };
  const sizes = parseSizes(pt.sizes);
  const steps = forSize(parseGuide(pt.guideText), sizes, 0);
  const projs = S.projects.filter((p) => p.patternId === pt.id);
  const kind = pt.craft === 'crochet' ? 'hook' : 'needle';
  const owned = pt.needleMm ? ownedTools(pt.needleMm, kind) : [];
  // Per yarn: does the stash hold a single yarn of that weight with enough meters for the smallest size?
  const yarns = patternYarns(pt).map((y) => {
    const meters = metersList(y.meters);
    const minNeed = meters.length ? Math.min(...meters) : null;
    const enough = y.weight && minNeed ? S.yarn.filter((s) => s.weight === y.weight && (s.metersPerSkein || 0) * (s.skeins || 0) >= minNeed) : [];
    return { ...y, list: meters, minNeed, enough };
  });
  return {
    tab: 'patterns',
    html: `
      <header class="topbar"><a class="icon-btn" href="#/patterns" aria-label="Back">‹</a><h2 class="grow ellipsis">${esc(pt.name)}</h2><button class="btn small" data-act="edit">Edit</button></header>
      <div class="pat-hero">
        ${patThumb(pt, 'xl')}
        <div class="col">
          ${pt.designer ? `<p class="muted">by ${esc(pt.designer)}</p>` : ''}
          <dl class="facts">
            ${sizes.length ? `<dt>Sizes</dt><dd>${sizes.map(esc).join(' · ')}</dd>` : ''}
            ${yarns.map((y, i) => `<dt>${yarns.length > 1 ? `Yarn ${i + 1}` : 'Yarn'}</dt><dd>${[y.name, y.weight].filter(Boolean).map(esc).join(' · ')}${y.list.length ? `${y.name || y.weight ? ' · ' : ''}${y.list.join(' / ')} m` : ''}</dd>`).join('')}
            ${yarns.length > 1 ? `<dt></dt><dd class="muted small">${yarns.length} yarns used together</dd>` : ''}
            ${pt.needleMm ? `<dt>${kind === 'hook' ? 'Hook' : 'Needles'}</dt><dd>${sizeLabel(pt.needleMm, kind)} ${owned.length ? '<span class="ok">✓ owned</span>' : '<span class="warn">not owned</span>'}</dd>` : ''}
            ${pt.gauge ? `<dt>Gauge</dt><dd>${esc(pt.gauge)}</dd>` : ''}
            ${pt.link ? `<dt>Link</dt><dd><a href="${esc(pt.link)}" target="_blank" rel="noopener">open ↗</a></dd>` : ''}
          </dl>
        </div>
      </div>
      <button class="btn primary block" data-act="start">✦ Start a project from this</button>
      ${yarns.filter((y) => y.weight && y.minNeed).map((y) => {
        const label = esc(y.name || y.weight);
        return `<p class="yarn-check ${y.enough.length ? 'good' : 'short'}">${y.enough.length ? `✓ ${yarns.length > 1 ? `${label}: ` : ''}stash yarn that's enough: ${y.enough.slice(0, 3).map((s) => esc(s.name)).join(', ')}` : `${yarns.length > 1 ? `${label}: ` : ''}no single ${esc(y.weight)} yarn in your stash has ${y.minNeed} m+`}</p>`;
      }).join('')}
      <div class="card">
        <div class="row-between"><h4>PDF</h4>${pt.fileId ? `<button class="btn small" data-act="pdf-replace">Replace</button>` : ''}</div>
        ${pt.fileId ? `<a class="btn block" href="#/pattern/${pt.id}/pdf">📄 Open ${esc(pt.fileName || 'pattern')}</a>` : `<button class="btn block" data-act="pdf-replace">📄 Attach a PDF</button>`}
      </div>
      <div class="card">
        <div class="row-between"><h4>Step-by-step guide</h4><a class="btn small" href="#/pattern/${pt.id}/guide">${steps.length ? 'Edit' : 'Build'}</a></div>
        <p class="muted small">${steps.length ? `${steps.length} steps${sizes.length > 1 ? ` (size ${esc(sizes[0])})` : ''} · ${steps.reduce((a, s) => a + stepRepeat(s, 0, sizes.length), 0)} taps in total` : 'Turn the pattern into tappable steps that show only your size.'}</p>
      </div>
      <div class="card">
        <div class="row-between"><h4>Charts</h4><button class="btn small" data-act="chart-new">＋ Add</button></div>
        ${(pt.charts || []).length ? `<ul class="list">${pt.charts.map((c) => `<li><a class="list-item" href="#/pattern/${pt.id}/chart/${c.id}"><span class="grow">${esc(c.name)}</span><span class="muted small">${c.cols} × ${c.rows}</span></a></li>`).join('')}</ul>` : '<p class="muted small">Draw colourwork or stitch charts to follow row by row.</p>'}
      </div>
      ${projs.length ? `<div class="card"><h4>Projects</h4><ul class="list">${projs.map((p) => `<li><a class="list-item" href="#/project/${p.id}/info"><span class="grow">${esc(p.name)}</span><span class="muted small">${parseSizes(pt.sizes)[p.sizeIdx] || ''}</span></a></li>`).join('')}</ul></div>` : ''}
      ${pt.notes ? `<div class="card"><h4>Notes</h4><p class="pre">${esc(pt.notes)}</p></div>` : ''}
      <button class="btn danger ghost block" data-act="delete">Delete pattern</button>
    `,
    mount(el) { hydrateImages(el, fileURL); },
    actions: {
      edit: () => editPattern(pt),
      start: () => newProjectSheet({ patternId: pt.id, name: pt.name, craft: pt.craft }),
      'pdf-replace': async () => { const f = await pickFile('application/pdf'); if (f) { await importPdfInto(pt, f); refresh(); } },
      'chart-new': async () => { const ch = newChart(`Chart ${(pt.charts || []).length + 1}`); (pt.charts ||= []).push(ch); await save('patterns', pt); go(`#/pattern/${pt.id}/chart/${ch.id}`); },
      delete: async () => {
        if (!(await confirmSheet(`Delete “${esc(pt.name)}”, its PDF, guide and charts?${projs.length ? ` ${projs.length} project(s) will be unlinked but kept.` : ''}`))) return;
        for (const p of projs) { p.patternId = null; await save('projects', p); }
        await delFile(pt.fileId); await delFile(pt.thumbId);
        await remove('patterns', pt.id);
        go('#/patterns');
      },
    },
  };
}

// ---------- full-screen PDF ----------
export function patternPdf(id) {
  const pt = byId('patterns', id);
  let viewer;
  return {
    tab: 'patterns', hideTabbar: true, className: 'project-view tab-pattern',
    html: `<header class="topbar"><a class="icon-btn" href="#/pattern/${id}" aria-label="Back">‹</a><h2 class="grow ellipsis">${esc(pt?.name || '')}</h2></header>
      <div class="pdf-bar"><button class="btn small" data-act="z" data-z="0.8">－</button><button class="btn small" data-act="z" data-z="1.25">＋</button><button class="btn small" data-act="ruler" id="rulerbtn">Row ruler</button></div>
      <div id="pdfbox" class="pdf-box full"></div>`,
    async mount() {
      keepAwake(true);
      const blob = await getFile(pt?.fileId);
      if (!blob) { document.getElementById('pdfbox').innerHTML = '<div class="empty">No PDF.</div>'; return; }
      let t;
      viewer = await mountViewer(document.getElementById('pdfbox'), blob, { ...(pt.pdf || {}), onState(st) { pt.pdf = JSON.parse(JSON.stringify(st)); clearTimeout(t); t = setTimeout(() => save('patterns', pt), 500); } });
      document.getElementById('rulerbtn').classList.toggle('primary', !!pt.pdf?.ruler?.on);
    },
    unmount() { viewer?.destroy(); keepAwake(false); },
    actions: {
      z: (b) => viewer?.setZoom(viewer.zoom * Number(b.dataset.z)),
      ruler: (b) => viewer && b.classList.toggle('primary', viewer.toggleRuler()),
    },
  };
}

// ---------- guide editor ----------
const SAMPLE = `## Cast on
CO 80 (88, 96, 104) sts. Join to work in the round.
## Ribbing
Rnds 1-12: *k2, p2; rep from * to end.
## Body
Rnd 13: knit, increasing 4 (4, 6, 6) sts evenly.
Rnds 14-40 (14-44, 14-48, 14-52): knit.
Place markers for armholes || 1`;

export function guideEditor(id) {
  const pt = byId('patterns', id);
  if (!pt) return { html: '<div class="empty">Pattern not found.</div>' };
  const sizes = parseSizes(pt.sizes);
  let previewSize = 0;
  let dirty = false;
  const previewHTML = (text) => {
    const steps = forSize(parseGuide(text), sizes, previewSize);
    if (!steps.length) return '<p class="muted small">Steps will appear here.</p>';
    let lastSec = null;
    return `<ol class="steplist preview">${steps.map((s, i) => {
      const head = s.section && s.section !== lastSec ? `<li class="sec">${esc(s.section)}</li>` : '';
      lastSec = s.section;
      const r = stepRepeat(s, previewSize, sizes.length);
      return `${head}<li><div><span class="n">${i + 1}</span>${applySizeHTML(s.text, previewSize, sizes.length)}${r > 1 ? ` <span class="pill">×${r}</span>` : ''}</div></li>`;
    }).join('')}</ol>`;
  };
  return {
    tab: 'patterns', hideTabbar: true,
    html: `
      <header class="topbar"><a class="icon-btn" href="#/pattern/${id}" aria-label="Back">‹</a><h2 class="grow ellipsis">Guide · ${esc(pt.name)}</h2><button class="btn primary small" data-act="save">Save</button></header>
      <div class="card help">
        <p class="small"><b>One instruction per line.</b> <code>## Name</code> starts a section. Lines starting <code>Rows 5-20</code> become a repeating step (16 taps). End a line with <code>|| 6</code> to repeat it 6 times.</p>
        ${sizes.length > 1 ? `<p class="small">Sizes: write numbers like the pattern does — <code>80 (88, 96)</code> or <code>80 (88) 96</code> — and only your size shows. Start a line with <code>Size M:</code> to show it only for that size.</p>` : `<p class="small muted">Tip: add sizes on the pattern (Edit) so <code>80 (88, 96)</code> shows only your size.</p>`}
        <div class="btn-row">
          ${pt.fileId ? '<button class="btn small" data-act="extract">📄 Pull text from PDF</button>' : ''}
          <button class="btn small" data-act="sample">Example</button>
        </div>
      </div>
      <textarea id="gtext" class="guide-text" spellcheck="false" placeholder="Paste the pattern instructions here…">${esc(pt.guideText || '')}</textarea>
      <div class="row-between"><h4>Preview</h4>${sizes.length > 1 ? `<select id="psize">${sizes.map((s, i) => `<option value="${i}">${esc(s)}</option>`).join('')}</select>` : ''}</div>
      <div id="gprev"></div>
    `,
    mount() {
      const ta = document.getElementById('gtext'), pv = document.getElementById('gprev');
      const upd = () => { pv.innerHTML = previewHTML(ta.value); };
      let t; ta.addEventListener('input', () => { dirty = true; clearTimeout(t); t = setTimeout(upd, 250); });
      document.getElementById('psize')?.addEventListener('change', (e) => { previewSize = +e.target.value; upd(); });
      upd();
    },
    unmount() {
      // autosave on leave
      const ta = document.getElementById('gtext');
      if (dirty && ta) { pt.guideText = ta.value; save('patterns', pt); toast('Guide saved'); }
    },
    actions: {
      save: async () => { pt.guideText = document.getElementById('gtext').value; dirty = false; await save('patterns', pt); toast('Guide saved ✓'); back(`#/pattern/${id}`); },
      sample: () => { const ta = document.getElementById('gtext'); if (!ta.value.trim() || confirm('Replace the text with an example?')) { ta.value = SAMPLE; ta.dispatchEvent(new Event('input')); } },
      extract: async () => {
        toast('Reading PDF text…');
        try {
          const txt = tidyExtractedText(await extractText(await getFile(pt.fileId)));
          if (!txt.trim()) { toast('This PDF has no selectable text (it may be a scan).', 3500); return; }
          const ta = document.getElementById('gtext');
          ta.value = ta.value.trim() ? `${ta.value}\n\n${txt}` : txt;
          ta.dispatchEvent(new Event('input'));
          toast('Text added — delete the bits you don’t need (intro, abbreviations…)', 4000);
        } catch (e) { toast(`Couldn't read the PDF: ${esc(e.message)}`); }
      },
    },
  };
}

// ---------- chart editor ----------
export function chartEditor(pid, cid) {
  const pt = byId('patterns', pid);
  const ch = pt?.charts?.find((c) => c.id === cid);
  if (!ch) return { html: '<div class="empty">Chart not found.</div>' };
  let sel = 1, zoom = 1, painting = false;
  const cellPx = () => Math.max(10, Math.min(44, Math.round((Math.min(window.innerWidth, 720) - 64) / (ch.cols + 1.5) * zoom)));
  const persist = () => save('patterns', pt);
  const draw = () => { document.getElementById('cgrid').innerHTML = gridHTML(ch, { cellPx: cellPx(), editable: true }); };
  const drawPal = () => { document.getElementById('cpal').innerHTML = paletteHTML(ch, sel); };
  return {
    tab: 'patterns', hideTabbar: true,
    html: `
      <header class="topbar"><a class="icon-btn" href="#/pattern/${pid}" aria-label="Back">‹</a><h2 class="grow ellipsis">${esc(ch.name)}</h2><button class="btn small" data-act="settings">Size</button></header>
      <p class="muted small">Pick a colour/symbol, then tap or drag across cells. Row 1 is at the bottom.</p>
      <div id="cpal"></div>
      <div class="btn-row"><button class="btn small" data-act="pal-edit">Edit swatch</button><button class="btn small" data-act="zoom" data-z="0.8">－</button><button class="btn small" data-act="zoom" data-z="1.25">＋</button><button class="btn small" data-act="fill">Fill all</button></div>
      <div class="chart-scroll" id="cgrid"></div>
      <button class="btn danger ghost block" data-act="delete">Delete chart</button>
    `,
    mount() {
      drawPal(); draw();
      const grid = document.getElementById('cgrid');
      const paintAt = (x, y) => {
        const t = document.elementFromPoint(x, y);
        if (!t || t.tagName !== 'I' || !t.dataset.i || !grid.contains(t)) return;
        const i = +t.dataset.i;
        if (ch.cells[i] === sel) return;
        ch.cells[i] = sel;
        const p = ch.palette[sel];
        t.style.background = p.color; t.textContent = p.sym || '';
      };
      grid.addEventListener('pointerdown', (e) => { if (e.target.tagName !== 'I') return; painting = true; try { grid.setPointerCapture(e.pointerId); } catch {} paintAt(e.clientX, e.clientY); e.preventDefault(); });
      grid.addEventListener('pointermove', (e) => { if (painting) paintAt(e.clientX, e.clientY); });
      const stop = () => { if (painting) { painting = false; persist(); draw(); } };
      grid.addEventListener('pointerup', stop); grid.addEventListener('pointercancel', stop);
    },
    actions: {
      'pal-pick': (b) => { sel = +b.dataset.i; drawPal(); },
      'pal-add': async () => { ch.palette.push({ color: '#7c9a84', sym: '' }); sel = ch.palette.length - 1; await persist(); drawPal(); },
      'pal-edit': () => {
        const p = ch.palette[sel];
        formSheet({
          title: `Swatch ${sel + 1}${sel === 0 ? ' (background)' : ''}`,
          values: p,
          fields: [
            { name: 'color', label: 'Colour', type: 'color' },
            { name: 'sym', label: 'Symbol (optional)', placeholder: '• / o ×' },
            { type: 'html', html: '<p class="muted small full">Common: • purl · o yarn over · / k2tog · \\ ssk · × twisted</p>' },
          ],
          async onSubmit(v) { p.color = v.color; p.sym = v.sym.slice(0, 2); await persist(); drawPal(); draw(); },
          onDelete: sel > 0 ? async () => {
            ch.cells = ch.cells.map((c) => (c === sel ? 0 : c > sel ? c - 1 : c));
            ch.palette.splice(sel, 1); sel = 0; await persist(); drawPal(); draw(); return true;
          } : null,
        });
      },
      zoom: (b) => { zoom = Math.max(0.4, Math.min(3, zoom * Number(b.dataset.z))); draw(); },
      fill: async () => { if (await confirmSheet('Fill every cell with the selected swatch?', { ok: 'Fill', danger: false })) { ch.cells.fill(sel); await persist(); draw(); } },
      settings: () => formSheet({
        title: 'Chart settings',
        values: ch,
        fields: [
          { name: 'name', label: 'Name', full: true },
          { name: 'cols', label: 'Stitches (columns)', type: 'number', step: 1 },
          { name: 'rows', label: 'Rows', type: 'number', step: 1 },
          { name: 'flat', label: 'Worked flat (alternate RS/WS reading direction)', type: 'checkbox' },
        ],
        async onSubmit(v) {
          ch.name = v.name || ch.name; ch.flat = v.flat;
          const r = Math.max(1, Math.min(200, Math.round(v.rows || ch.rows))), c = Math.max(1, Math.min(200, Math.round(v.cols || ch.cols)));
          if (r !== ch.rows || c !== ch.cols) resize(ch, r, c);
          await persist(); refresh();
        },
      }),
      delete: async () => { if (await confirmSheet(`Delete chart “${esc(ch.name)}”?`)) { pt.charts = pt.charts.filter((c) => c !== ch); await persist(); go(`#/pattern/${pid}`); } },
    },
  };
}

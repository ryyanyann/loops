import { S, save, remove, byId, putFile, delFile, fileURL } from '../db.js';
import { esc, toast, formSheet, confirmSheet, pickFile, resizeImage, hydrateImages, YARN_WEIGHTS, SIZES, sizeLabel } from '../ui.js';
import { go, refresh } from '../router.js';
import { yarnMeters } from '../models.js';

let weightFilter = '';
const TOOL_TYPES = [['circular', 'Circular needle'], ['straight', 'Straight needles'], ['dpn', 'DPNs'], ['interchangeable', 'Interchangeable tips'], ['hook', 'Crochet hook'], ['other', 'Other']];
const toolTypeLabel = (t) => (TOOL_TYPES.find(([k]) => k === t) || [, t])[1];

export function stash(sub = 'yarn') {
  if (sub !== 'tools') sub = 'yarn';
  const totalM = S.yarn.reduce((a, y) => a + yarnMeters(y), 0);
  return {
    tab: 'stash',
    html: `
      <header class="page-head"><h1>Stash</h1><button class="btn primary" data-act="${sub === 'yarn' ? 'yarn-new' : 'tool-new'}">＋ Add</button></header>
      <div class="seg"><a href="#/stash/yarn" class="${sub === 'yarn' ? 'on' : ''}">Yarn <small>${S.yarn.length}</small></a><a href="#/stash/tools" class="${sub === 'tools' ? 'on' : ''}">Needles & hooks <small>${S.tools.length}</small></a></div>
      ${sub === 'yarn' ? yarnHTML(totalM) : toolsHTML()}
    `,
    mount(el) { hydrateImages(el, fileURL); },
    actions: {
      'yarn-new': () => editYarn(null),
      'yarn-edit': (b) => editYarn(byId('yarn', b.dataset.id)),
      'wf': (b) => { weightFilter = b.dataset.w; refresh(); },
      'tool-new': (b) => editTool(null, b.dataset.mm ? Number(b.dataset.mm) : null, !!b.dataset.hook),
      'tool-edit': (b) => editTool(byId('tools', b.dataset.id)),
    },
  };
}

function yarnHTML(totalM) {
  const weights = YARN_WEIGHTS.filter((w) => S.yarn.some((y) => y.weight === w));
  const list = S.yarn.filter((y) => !weightFilter || y.weight === weightFilter).sort((a, b) => YARN_WEIGHTS.indexOf(a.weight) - YARN_WEIGHTS.indexOf(b.weight) || a.name.localeCompare(b.name));
  if (!S.yarn.length) return `<div class="empty"><p>No yarn logged yet.</p><p class="muted small">Log skeins by colour, weight and meters so Loops can tell you if you have enough for a project.</p><button class="btn primary" data-act="yarn-new">Add yarn</button></div>`;
  return `
    <p class="muted small">${S.yarn.reduce((a, y) => a + (y.skeins || 0), 0)} skeins · ${Math.round(totalM).toLocaleString()} m in total</p>
    ${weights.length > 1 ? `<div class="chips scroll-x"><button class="chip ${!weightFilter ? 'on' : ''}" data-act="wf" data-w="">All</button>${weights.map((w) => `<button class="chip ${weightFilter === w ? 'on' : ''}" data-act="wf" data-w="${w}">${w}</button>`).join('')}</div>` : ''}
    <div class="yarn-grid">${list.map((y) => `
      <button class="yarn" data-act="yarn-edit" data-id="${y.id}">
        ${y.photoId ? `<img data-file="${y.photoId}" alt="">` : `<span class="ysw" style="background:${esc(y.colorHex || '#ddd')}"></span>`}
        <b>${esc(y.name)}</b>
        <span class="muted small">${esc([y.colour, y.weight].filter(Boolean).join(' · '))}</span>
        <span class="small">${y.skeins || 0} sk · ${Math.round(yarnMeters(y))} m</span>
      </button>`).join('')}</div>`;
}

function toolsHTML() {
  const ownedMm = (mm, hook) => S.tools.filter((t) => Number(t.mm) === mm && (hook ? t.type === 'hook' : t.type !== 'hook'));
  const groups = TOOL_TYPES.map(([k, l]) => [l, S.tools.filter((t) => t.type === k).sort((a, b) => a.mm - b.mm)]).filter(([, l]) => l.length);
  return `
    <div class="card">
      <h4>Size check</h4>
      <p class="muted small">Filled = you own it. Tap a size to add one.</p>
      <div class="size-table">
        <div class="sz-head"><span>mm</span><span>Needles</span><span>Hooks</span></div>
        ${SIZES.map(([mm, us, hk]) => {
          const n = ownedMm(mm, false).length, h = ownedMm(mm, true).length;
          return `<div class="sz-row"><span><b>${mm}</b>${us ? ` <small class="muted">US ${us}</small>` : ''}</span>
            <button class="dot ${n ? 'on' : ''}" data-act="tool-new" data-mm="${mm}">${n || ''}</button>
            <button class="dot ${h ? 'on' : ''}" data-act="tool-new" data-mm="${mm}" data-hook="1">${h || ''}</button></div>`;
        }).join('')}
      </div>
    </div>
    ${groups.map(([label, items]) => `<h4>${label}</h4><ul class="list">${items.map((t) => `
      <li><button class="list-item" data-act="tool-edit" data-id="${t.id}"><span class="pill">${t.mm} mm</span><span class="grow">${esc([t.length && `${t.length} cm`, t.material, t.brand].filter(Boolean).join(' · ') || toolTypeLabel(t.type))}</span>${t.qty > 1 ? `<span class="muted">×${t.qty}</span>` : ''}</button></li>`).join('')}</ul>`).join('')}
  `;
}

function editYarn(y) {
  const used = y ? S.projects.filter((p) => (p.yarns || []).some((a) => a.yarnId === y.id)) : [];
  formSheet({
    title: y ? 'Edit yarn' : 'Add yarn',
    values: y || { weight: 'DK', skeins: 1, colorHex: '#c4624a' },
    fields: [
      { name: 'name', label: 'Yarn name', full: true, placeholder: 'Merino Soft' },
      { name: 'brand', label: 'Brand' },
      { name: 'colour', label: 'Colourway' },
      { name: 'colorHex', label: 'Swatch colour', type: 'color' },
      { name: 'weight', label: 'Weight', type: 'select', options: YARN_WEIGHTS.map((w) => [w, w]) },
      { name: 'fibre', label: 'Fibre', placeholder: '100% wool' },
      { name: 'skeins', label: 'Skeins', type: 'number' },
      { name: 'metersPerSkein', label: 'Meters per skein', type: 'number' },
      { name: 'gramsPerSkein', label: 'Grams per skein', type: 'number' },
      { name: 'dyeLot', label: 'Dye lot' },
      { name: 'notes', label: 'Notes', type: 'textarea', rows: 2 },
      { type: 'html', html: `<div class="full photo-row">${y?.photoId ? `<img data-file="${y.photoId}" class="thumb md" alt="">` : ''}<button type="button" class="btn small" data-photo>${y?.photoId ? 'Change photo' : '📷 Add photo'}</button></div>` },
      ...(used.length ? [{ type: 'html', html: `<p class="muted small full">Used in: ${used.map((p) => `<a href="#/project/${p.id}/info">${esc(p.name)}</a>`).join(', ')}</p>` }] : []),
    ],
    onMount(el) {
      hydrateImages(el, fileURL);
      el.querySelector('[data-photo]').onclick = async () => {
        const f = await pickFile('image/*'); if (!f) return;
        el._photo = await resizeImage(f, 900);
        el.querySelector('[data-photo]').textContent = '✓ Photo selected';
      };
    },
    async onSubmit(v, form) {
      const target = y || {};
      Object.assign(target, v, { name: v.name || 'Yarn' });
      const ph = form.closest('.sheet')._photo;
      if (ph) { if (target.photoId) await delFile(target.photoId); target.photoId = await putFile(ph); }
      await save('yarn', target);
      refresh();
    },
    onDelete: y ? async () => {
      if (!(await confirmSheet(`Remove “${esc(y.name)}” from your stash?`))) return false;
      await delFile(y.photoId); await remove('yarn', y.id); refresh(); return true;
    } : null,
  });
}

function editTool(t, mm, hookHint = false) {
  formSheet({
    title: t ? 'Edit tool' : 'Add needle / hook',
    values: t || { type: hookHint ? 'hook' : 'circular', mm: mm ?? 4, qty: 1 },
    fields: [
      { name: 'type', label: 'Type', type: 'select', full: true, options: TOOL_TYPES },
      { name: 'mm', label: 'Size (mm)', type: 'select', options: SIZES.map(([m]) => [m, sizeLabel(m)]) },
      { name: 'length', label: 'Length (cm)', type: 'number', placeholder: '80' },
      { name: 'material', label: 'Material', placeholder: 'bamboo, metal…' },
      { name: 'brand', label: 'Brand' },
      { name: 'qty', label: 'How many', type: 'number', step: 1 },
    ],
    async onSubmit(v) {
      v.mm = Number(v.mm);
      if (!t) {
        const dup = S.tools.filter((x) => x.type === v.type && Number(x.mm) === v.mm && (!v.length || !x.length || Number(x.length) === v.length));
        if (dup.length && !(await confirmSheet(`You already own ${dup.length > 1 ? `${dup.length} ` : 'a '}${v.mm} mm ${toolTypeLabel(v.type).toLowerCase()}${v.length ? ` (${v.length} cm)` : ''}. Add another anyway?`, { ok: 'Add anyway', danger: false, title: 'Already in your stash' }))) return true;
      }
      const target = t || {};
      Object.assign(target, v, { qty: v.qty || 1 });
      await save('tools', target);
      refresh();
    },
    onDelete: t ? async () => { await remove('tools', t.id); refresh(); return true; } : null,
  });
}

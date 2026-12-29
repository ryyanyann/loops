// UI helpers: escaping, formatting, toasts, bottom sheets, forms.
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function fmtDur(sec) {
  sec = Math.round(sec || 0);
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m`;
}
export function fmtClock(sec) {
  sec = Math.max(0, Math.floor(sec));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
export const fmtDate = (ts) => ts ? new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
export const toDateInput = (ts) => { if (!ts) return ''; const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
export const fromDateInput = (v) => v ? new Date(v + 'T12:00:00').getTime() : null;

let toastTimer;
export function toast(msg, ms = 2200) {
  const t = document.getElementById('toast');
  t.innerHTML = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

// ---- bottom sheet ----
export function sheet({ title = '', body = '', onMount, wide = false }) {
  const host = document.getElementById('sheets');
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet-bg"></div>
    <div class="sheet ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
      <div class="sheet-head"><h3>${esc(title)}</h3><button class="icon-btn" data-close aria-label="Close">✕</button></div>
      <div class="sheet-body">${body}</div>
    </div>`;
  host.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('open'));
  let closed = false;
  const api = {
    el: wrap.querySelector('.sheet'),
    close() {
      if (closed) return; closed = true;
      wrap.classList.remove('open');
      setTimeout(() => wrap.remove(), 250);
      api.onClose?.();
    },
  };
  wrap.querySelector('.sheet-bg').onclick = api.close;
  wrap.querySelector('[data-close]').onclick = api.close;
  onMount?.(api.el, api);
  return api;
}

export function confirmSheet(message, { ok = 'Delete', danger = true, title = 'Are you sure?' } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const s = sheet({
      title,
      body: `<p class="muted">${message}</p>
        <div class="btn-row"><button class="btn ghost" data-no>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(ok)}</button></div>`,
      onMount(el, api) {
        el.querySelector('[data-no]').onclick = () => api.close();
        el.querySelector('[data-yes]').onclick = () => { answered = true; resolve(true); api.close(); };
      },
    });
    s.onClose = () => { if (!answered) resolve(false); };
  });
}

export function promptSheet(title, { label = '', value = '', type = 'text', placeholder = '', ok = 'Save' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const s = sheet({
      title,
      body: `<form class="form"><label>${esc(label)}<input name="v" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${type === 'number' ? 'inputmode="decimal" step="any"' : ''}></label>
        <button class="btn primary block">${esc(ok)}</button></form>`,
      onMount(el, api) {
        const f = el.querySelector('form');
        setTimeout(() => f.v.focus(), 280);
        f.onsubmit = (e) => { e.preventDefault(); done = true; resolve(f.v.value); api.close(); };
      },
    });
    s.onClose = () => { if (!done) resolve(null); };
  });
}

/**
 * Generic form sheet.
 * fields: [{name,label,type,options:[[value,label]],placeholder,hint,step,full}]
 * types: text, number, textarea, select, color, checkbox, date, html (raw)
 */
export function formSheet({ title, fields, values = {}, submit = 'Save', onSubmit, onDelete, deleteLabel = 'Delete', extra = '', onMount }) {
  const fieldHTML = (f) => {
    const v = values[f.name] ?? f.default ?? '';
    const ph = f.placeholder ? `placeholder="${esc(f.placeholder)}"` : '';
    const hint = f.hint ? `<small class="hint">${f.hint}</small>` : '';
    switch (f.type) {
      case 'html': return f.html;
      case 'textarea': return `<label class="full">${esc(f.label)}<textarea name="${f.name}" rows="${f.rows || 4}" ${ph}>${esc(v)}</textarea>${hint}</label>`;
      case 'select': return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<select name="${f.name}">${f.options.map(([ov, ol]) => `<option value="${esc(ov)}" ${String(ov) === String(v) ? 'selected' : ''}>${esc(ol)}</option>`).join('')}</select>${hint}</label>`;
      case 'checkbox': return `<label class="check full"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}> <span>${esc(f.label)}</span>${hint}</label>`;
      case 'color': return `<label>${esc(f.label)}<input type="color" name="${f.name}" value="${esc(v || '#c4624a')}">${hint}</label>`;
      case 'number': return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<input type="number" inputmode="decimal" step="${f.step || 'any'}" name="${f.name}" value="${esc(v)}" ${ph}>${hint}</label>`;
      case 'date': return `<label>${esc(f.label)}<input type="date" name="${f.name}" value="${esc(v)}">${hint}</label>`;
      default: return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<input type="text" name="${f.name}" value="${esc(v)}" ${ph} autocomplete="off">${hint}</label>`;
    }
  };
  return sheet({
    title,
    body: `<form class="form grid">${fields.map(fieldHTML).join('')}${extra}
      <div class="btn-row full">${onDelete ? `<button type="button" class="btn danger ghost" data-del>${esc(deleteLabel)}</button>` : ''}<button class="btn primary grow">${esc(submit)}</button></div></form>`,
    onMount(el, api) {
      const form = el.querySelector('form');
      form.onsubmit = async (e) => {
        e.preventDefault();
        const out = {};
        for (const f of fields) {
          if (!f.name || f.type === 'html') continue;
          const inp = form.elements[f.name];
          if (!inp) continue;
          if (f.type === 'checkbox') out[f.name] = inp.checked;
          else if (f.type === 'number') out[f.name] = inp.value === '' ? null : Number(inp.value);
          else out[f.name] = inp.value.trim();
        }
        const keepOpen = await onSubmit(out, form, api);
        if (keepOpen !== true) api.close();
      };
      el.querySelector('[data-del]')?.addEventListener('click', async () => { if (await onDelete()) api.close(); });
      onMount?.(el, api);
    },
  });
}

// Pick a file via a hidden input. Returns a File or null.
export function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.style.display = 'none';
    document.body.appendChild(inp);
    inp.onchange = () => { resolve(inp.files[0] || null); inp.remove(); };
    inp.click();
  });
}

// Shrink photos before storing (phones produce huge images).
export async function resizeImage(file, max = 1400, quality = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * scale);
    c.height = Math.round(img.naturalHeight * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  } finally { URL.revokeObjectURL(url); }
}

// Fill <img data-file="id"> elements with stored files after render.
export async function hydrateImages(root, fileURL) {
  for (const img of root.querySelectorAll('img[data-file]')) {
    const u = await fileURL(img.dataset.file);
    if (u) img.src = u;
  }
}

export const YARN_WEIGHTS = ['Lace', 'Fingering', 'Sport', 'DK', 'Worsted', 'Aran', 'Bulky', 'Super Bulky', 'Jumbo'];
export const CRAFTS = [['knit', 'Knitting'], ['crochet', 'Crochet'], ['other', 'Other']];
export const STATUSES = [['active', 'In progress'], ['queued', 'Queued'], ['done', 'Finished'], ['frogged', 'Frogged']];
export const statusLabel = (s) => (STATUSES.find(([k]) => k === s) || [, s])[1];

// Standard needle/hook sizes: mm -> [US needle, US hook]
export const SIZES = [
  [2, '0', ''], [2.25, '1', 'B'], [2.5, '1.5', ''], [2.75, '2', 'C'], [3, '2.5', ''], [3.25, '3', 'D'], [3.5, '4', 'E'],
  [3.75, '5', 'F'], [4, '6', 'G'], [4.5, '7', '7'], [5, '8', 'H'], [5.5, '9', 'I'], [6, '10', 'J'], [6.5, '10.5', 'K'],
  [7, '', ''], [8, '11', 'L'], [9, '13', 'M/N'], [10, '15', 'N/P'], [12, '17', 'O'], [15, '19', 'P/Q'], [20, '35', 'S'], [25, '50', 'T/U'],
];
export function sizeLabel(mm, type) {
  const r = SIZES.find(([m]) => m === Number(mm));
  const us = r ? (type === 'hook' ? r[2] : r[1]) : '';
  return `${mm} mm${us ? ` · US ${us}` : ''}`;
}

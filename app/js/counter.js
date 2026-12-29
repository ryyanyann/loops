// Row counter component, shared by projects and the standalone quick counter.
// A "host" is { key, counters:[...], save():Promise, onBump?(delta) }.
import { uid, S } from './db.js';
import { esc, toast, formSheet, confirmSheet } from './ui.js';

const undoStacks = new Map(); // host.key -> [{changes:[[id,before]]}]

export const newCounter = (name = 'Rows', extra = {}) => ({ id: uid(), name, count: 0, target: null, repeat: null, linked: false, notes: [], ...extra });

export function noteMatches(n, row) {
  if (n.every > 0) return row >= n.row && (row - n.row) % n.every === 0 && (!n.until || row <= n.until);
  return row === n.row;
}
export const notesFor = (c, row = c.count) => (c.notes || []).filter((n) => noteMatches(n, row));
export function nextNote(c) {
  for (let r = c.count + 1; r <= c.count + 500; r++) { const ns = notesFor(c, r); if (ns.length) return { row: r, notes: ns }; }
  return null;
}

let audioCtx;
function tick(up = true) {
  if (!S.kv.settings?.sound) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = up ? 880 : 520;
    g.gain.setValueAtTime(0.08, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.08);
    o.connect(g).connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.09);
  } catch { /* no audio */ }
}

// Change a counter by delta. Main (first) counter also moves "linked" counters.
export async function bump(host, counter, delta) {
  const changes = [[counter.id, counter.count]];
  counter.count = Math.max(0, counter.count + delta);
  if (counter === host.counters[0]) {
    for (const c of host.counters.slice(1)) if (c.linked) { changes.push([c.id, c.count]); c.count = Math.max(0, c.count + delta); }
  }
  const st = undoStacks.get(host.key) || [];
  st.push(changes); if (st.length > 100) st.shift();
  undoStacks.set(host.key, st);
  tick(delta > 0);
  if (navigator.vibrate) navigator.vibrate(delta > 0 ? 12 : [8, 40, 8]);
  await host.save();
  host.onBump?.(delta);
  if (delta > 0 && counter.target && counter.count === counter.target) toast(`🎉 ${esc(counter.name)}: target of ${counter.target} reached!`, 3500);
  else if (delta > 0) { const ns = notesFor(counter); if (ns.length) toast(`📌 Row ${counter.count}: ${esc(ns[0].text)}`, 3500); }
}

export async function undo(host) {
  const st = undoStacks.get(host.key);
  const changes = st?.pop();
  if (!changes) { toast('Nothing to undo'); return; }
  for (const [id, before] of changes) { const c = host.counters.find((x) => x.id === id); if (c) c.count = before; }
  tick(false);
  await host.save();
  host.onBump?.(-1);
}

function repeatLine(c) {
  if (!(c.repeat > 1) || c.count === 0) return c.repeat > 1 ? `Repeat every ${c.repeat} rows` : '';
  const within = ((c.count - 1) % c.repeat) + 1, n = Math.floor((c.count - 1) / c.repeat) + 1;
  return `Row ${within} of ${c.repeat} · repeat #${n}`;
}

export function counterHTML(host, activeId) {
  const cs = host.counters;
  const c = cs.find((x) => x.id === activeId) || cs[0];
  const pct = c.target ? Math.min(100, (c.count / c.target) * 100) : 0;
  const ns = notesFor(c), nn = nextNote(c);
  return `
  <div class="counter">
    <div class="chips scroll-x">
      ${cs.map((x) => `<button class="chip ${x.id === c.id ? 'on' : ''}" data-act="ctr-select" data-id="${x.id}">${esc(x.name)} <b>${x.count}</b>${x.linked ? ' 🔗' : ''}</button>`).join('')}
      <button class="chip add" data-act="ctr-add">＋ Counter</button>
    </div>
    <button class="tap-zone" data-act="ctr-plus" data-id="${c.id}" aria-label="Add one row">
      <span class="tz-name">${esc(c.name)}</span>
      <span class="tz-num">${c.count}</span>
      <span class="tz-sub">${c.target ? `of ${c.target} · ${Math.max(0, c.target - c.count)} to go` : 'tap anywhere to count'}</span>
      ${repeatLine(c) ? `<span class="tz-rep">${repeatLine(c)}</span>` : ''}
      ${c.target ? `<span class="tz-bar"><i style="width:${pct}%"></i></span>` : ''}
    </button>
    ${ns.map((n) => `<div class="note-banner">📌 ${esc(n.text)}</div>`).join('')}
    <div class="ctr-controls">
      <button class="round-btn" data-act="ctr-minus" data-id="${c.id}" aria-label="Minus one">−</button>
      <button class="round-btn" data-act="ctr-undo" aria-label="Undo">↶</button>
      <button class="round-btn" data-act="ctr-edit" data-id="${c.id}" aria-label="Counter settings">⚙︎</button>
    </div>
    <div class="card">
      <div class="row-between"><h4>Row reminders</h4><button class="btn small" data-act="note-add" data-id="${c.id}">＋ Add</button></div>
      ${nn ? `<p class="muted small">Next: row ${nn.row} — ${esc(nn.notes[0].text)}</p>` : ''}
      ${(c.notes || []).length ? `<ul class="list">${c.notes.slice().sort((a, b) => a.row - b.row).map((n) => `
        <li class="list-item" data-act="note-edit" data-id="${c.id}" data-note="${n.id}">
          <span class="pill">${n.every ? `Row ${n.row}, every ${n.every}${n.until ? ` → ${n.until}` : ''}` : `Row ${n.row}`}</span>
          <span class="grow">${esc(n.text)}</span>
        </li>`).join('')}</ul>` : '<p class="muted small">Add notes that pop up on a specific row — e.g. “decrease every 6th row from row 12”.</p>'}
    </div>
  </div>`;
}

export function miniBarHTML(host) {
  const c = host.counters[0];
  return `<div class="minibar">
    <button class="round-btn sm" data-act="ctr-minus" data-id="${c.id}">−</button>
    <div class="mb-mid"><span class="muted small">${esc(c.name)}</span><b>${c.count}${c.target ? `<small>/${c.target}</small>` : ''}</b></div>
    <button class="round-btn sm primary" data-act="ctr-plus" data-id="${c.id}">＋</button>
  </div>`;
}

// Actions shared by every place a counter is shown. rerender() repaints the relevant part.
export function counterActions(host, { getActive, setActive, rerender }) {
  const find = (id) => host.counters.find((c) => c.id === id) || host.counters[0];
  return {
    'ctr-select': (el) => { setActive(el.dataset.id); rerender(); },
    'ctr-plus': async (el) => { await bump(host, find(el.dataset.id), +1); rerender(); },
    'ctr-minus': async (el) => { await bump(host, find(el.dataset.id), -1); rerender(); },
    'ctr-undo': async () => { await undo(host); rerender(); },
    'ctr-add': () => editCounter(host, null, (id) => { setActive(id); rerender(); }),
    'ctr-edit': (el) => editCounter(host, find(el.dataset.id), (id) => { setActive(id); rerender(); }),
    'note-add': (el) => editNote(host, find(el.dataset.id), null, rerender),
    'note-edit': (el) => { const c = find(el.dataset.id); editNote(host, c, c.notes.find((n) => n.id === el.dataset.note), rerender); },
  };
}

function editCounter(host, c, done) {
  const isMain = c && c === host.counters[0];
  formSheet({
    title: c ? 'Counter settings' : 'New counter',
    values: c ? { ...c, target: c.target ?? '', repeat: c.repeat ?? '' } : { name: host.counters.length ? 'Repeats' : 'Rows' },
    fields: [
      { name: 'name', label: 'Name', full: true, placeholder: 'Rows, Sleeve, Cable…' },
      { name: 'count', label: 'Current count', type: 'number', step: 1 },
      { name: 'target', label: 'Target (optional)', type: 'number', step: 1 },
      { name: 'repeat', label: 'Pattern repeat length (rows)', type: 'number', step: 1, full: true, hint: 'Shows “row 3 of 8 · repeat #2” — handy for cables & lace.' },
      ...(!isMain && host.counters.length ? [{ name: 'linked', label: 'Move together with the main counter', type: 'checkbox' }] : []),
      ...(c ? [{ type: 'html', html: '<button type="button" class="btn ghost block full" data-reset>Reset to 0</button>' }] : []),
    ],
    async onSubmit(v) {
      const target = c || newCounter();
      target.name = v.name || 'Counter';
      target.count = Math.max(0, Math.round(v.count || 0));
      target.target = v.target > 0 ? Math.round(v.target) : null;
      target.repeat = v.repeat > 1 ? Math.round(v.repeat) : null;
      target.linked = !!v.linked;
      if (!c) host.counters.push(target);
      await host.save();
      done(target.id);
    },
    onDelete: c && host.counters.length > 1 ? async () => {
      if (!(await confirmSheet(`Delete counter “${esc(c.name)}”?`))) return false;
      host.counters.splice(host.counters.indexOf(c), 1);
      await host.save(); done(host.counters[0].id); return true;
    } : null,
    onMount(el, api) {
      el.querySelector('[data-reset]')?.addEventListener('click', async () => {
        if (!(await confirmSheet(`Reset “${esc(c.name)}” to 0?`, { ok: 'Reset' }))) return;
        const st = undoStacks.get(host.key) || []; st.push([[c.id, c.count]]); undoStacks.set(host.key, st);
        c.count = 0; await host.save(); api.close(); done(c.id); toast('Reset — tap ↶ to undo');
      });
    },
  });
}

function editNote(host, c, n, done) {
  formSheet({
    title: n ? 'Edit reminder' : 'New row reminder',
    values: n ? { ...n, every: n.every ?? '', until: n.until ?? '' } : { row: c.count + 1 },
    fields: [
      { name: 'text', label: 'Reminder', full: true, placeholder: 'Decrease row: k2tog at each end' },
      { name: 'row', label: 'On row', type: 'number', step: 1 },
      { name: 'every', label: 'Then every … rows', type: 'number', step: 1, placeholder: 'optional' },
      { name: 'until', label: 'Until row', type: 'number', step: 1, placeholder: 'optional', full: true },
    ],
    async onSubmit(v) {
      if (!v.text || !(v.row >= 0)) { toast('Add some text and a row'); return true; }
      const note = n || { id: uid() };
      Object.assign(note, { text: v.text, row: Math.round(v.row), every: v.every > 0 ? Math.round(v.every) : null, until: v.until > 0 ? Math.round(v.until) : null });
      if (!n) (c.notes ||= []).push(note);
      await host.save(); done();
    },
    onDelete: n ? async () => { c.notes = c.notes.filter((x) => x !== n); await host.save(); done(); return true; } : null,
  });
}

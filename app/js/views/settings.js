import { S, setKV, idb, DATA_STORES, allFiles, persist } from '../db.js';
import { esc, toast, confirmSheet, pickFile } from '../ui.js';
import { refresh } from '../router.js';
import { quickHost } from '../models.js';
import { counterHTML, counterActions } from '../counter.js';
import { keepAwake } from '../wakelock.js';

const settings = () => (S.kv.settings ||= { idleMin: 15, sound: false, wake: true });

function b64(buf) {
  let s = ''; const bytes = new Uint8Array(buf);
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function unb64(str) { const bin = atob(str); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out.buffer; }

async function exportBackup() {
  toast('Preparing backup…');
  const data = {};
  for (const k of DATA_STORES) data[k] = S[k];
  const files = (await allFiles()).map((f) => ({ id: f.id, type: f.type, b64: b64(f.buf) }));
  const blob = new Blob([JSON.stringify({ app: 'loops', version: 1, exportedAt: Date.now(), data, kv: S.kv, files })], { type: 'application/json' });
  const name = `loops-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Loops backup' }); await setKV('lastBackup', Date.now()); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  await setKV('lastBackup', Date.now());
}

async function importBackup() {
  const f = await pickFile('application/json,.json');
  if (!f) return;
  let j;
  try { j = JSON.parse(await f.text()); } catch { toast('That file isn’t a Loops backup'); return; }
  if (j.app !== 'loops') { toast('That file isn’t a Loops backup'); return; }
  if (!(await confirmSheet('This replaces everything in the app with the backup. Continue?', { ok: 'Restore backup' }))) return;
  for (const k of [...DATA_STORES, 'files', 'kv']) await idb.clear(k);
  for (const k of DATA_STORES) for (const o of j.data[k] || []) await idb.put(k, o);
  for (const fl of j.files || []) await idb.put('files', { id: fl.id, type: fl.type, buf: unb64(fl.b64) });
  for (const [key, value] of Object.entries(j.kv || {})) await idb.put('kv', { key, value });
  toast('Restored ✓');
  setTimeout(() => location.reload(), 600);
}

export async function settingsView() {
  const st = settings();
  const est = await navigator.storage?.estimate?.().catch(() => null);
  const persisted = await navigator.storage?.persisted?.().catch(() => false);
  const last = S.kv.lastBackup;
  return {
    tab: 'home',
    html: `
      <header class="topbar"><a class="icon-btn" href="#/" aria-label="Back">‹</a><h2 class="grow">Settings</h2></header>
      <div class="card">
        <h4>Backup</h4>
        <p class="muted small">Everything is stored only on this phone. Save a backup now and then (to Files / iCloud Drive) so nothing is lost if you change phones.</p>
        <p class="small">${last ? `Last backup: ${new Date(last).toLocaleDateString()}` : '<span class="warn">No backup yet</span>'}</p>
        <div class="btn-row"><button class="btn primary grow" data-act="export">Save backup</button><button class="btn grow" data-act="import">Restore…</button></div>
      </div>
      <div class="card form">
        <h4>Counting</h4>
        <label class="check"><input type="checkbox" data-act="toggle" data-k="wake" ${st.wake !== false ? 'checked' : ''}> <span>Keep screen on while counting</span></label>
        <label class="check"><input type="checkbox" data-act="toggle" data-k="sound" ${st.sound ? 'checked' : ''}> <span>Click sound on each tap</span></label>
        <label>Pause the session timer after
          <select id="idle">${[5, 10, 15, 20, 30, 45, 60].map((m) => `<option value="${m}" ${st.idleMin === m ? 'selected' : ''}>${m} minutes without a tap</option>`).join('')}</select></label>
      </div>
      <div class="card">
        <h4>Storage</h4>
        <p class="small">${S.projects.length} projects · ${S.patterns.length} patterns · ${S.yarn.length} yarns · ${S.tools.length} tools · ${S.sessions.length} sessions</p>
        ${est ? `<p class="muted small">Using ${(est.usage / 1048576).toFixed(1)} MB${persisted ? ' · protected from automatic clean-up ✓' : ''}</p>` : ''}
        ${!persisted ? '<button class="btn small" data-act="persist">Ask to keep data permanently</button>' : ''}
      </div>
      <div class="card">
        <h4>About</h4>
        <p class="muted small">Loops — a personal knitting & crochet companion. Works offline. Version 1.0</p>
        <button class="btn small" data-act="update">Check for app update</button>
      </div>
      <button class="btn danger ghost block" data-act="wipe">Erase all data</button>
    `,
    mount() {
      document.getElementById('idle').onchange = async (e) => { st.idleMin = +e.target.value; await setKV('settings', st); toast('Saved'); };
    },
    actions: {
      export: exportBackup,
      import: importBackup,
      toggle: async (b) => { const k = b.dataset.k; st[k] = k === 'wake' ? st.wake === false : !st[k]; await setKV('settings', st); refresh(); },
      persist: async () => { toast((await persist()) ? 'Storage protected ✓' : 'Safari decided — adding to Home Screen usually protects it'); refresh(); },
      update: async () => {
        const reg = await navigator.serviceWorker?.getRegistration();
        if (!reg) { toast('Not installed as an app'); return; }
        await reg.update();
        toast('Checking… if there’s a new version the app will reload.');
      },
      wipe: async () => {
        if (!(await confirmSheet('Erase every project, pattern, PDF, stash item and stat from this phone? This can’t be undone. (Consider saving a backup first.)', { ok: 'Erase everything' }))) return;
        for (const k of [...DATA_STORES, 'files', 'kv']) await idb.clear(k);
        location.hash = '#/'; location.reload();
      },
    },
  };
}

export function quickCounter() {
  const host = quickHost();
  let active = host.counters[0].id;
  const paint = () => { document.getElementById('qbody').innerHTML = counterHTML(host, active); };
  return {
    tab: 'home', hideTabbar: true, className: 'project-view',
    html: `<header class="topbar"><a class="icon-btn" href="#/" aria-label="Back">‹</a><h2 class="grow">Quick counter</h2></header><section id="qbody" class="tabbody"></section>`,
    mount() { paint(); keepAwake(true); },
    unmount() { keepAwake(false); },
    actions: counterActions(host, { getActive: () => active, setActive: (id) => { active = id; }, rerender: paint }),
  };
}

// Automatic session timing. Any interaction in a project (counter tap, guide step,
// chart row) starts/extends a session; after N idle minutes it closes at the last activity.
import { S, save, setKV, uid } from './db.js';

const GRACE_MS = 60 * 1000; // credit a minute after the last tap
const idleMs = () => (S.kv.settings?.idleMin || 15) * 60 * 1000;
const listeners = new Set();
export const onSessionChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn(active()));

export const active = () => S.kv.activeSession || null;

let persistTimer;
function persistSoon() { clearTimeout(persistTimer); persistTimer = setTimeout(() => setKV('activeSession', S.kv.activeSession || null), 800); }

export async function end(at) {
  const a = active();
  if (!a) return;
  const endAt = Math.min(at ?? Date.now(), Date.now());
  S.kv.activeSession = null;
  await setKV('activeSession', null);
  const secs = (endAt - a.start) / 1000;
  if (secs >= 30) {
    await save('sessions', { id: uid(), projectId: a.projectId, start: a.start, end: endAt, seconds: Math.round(secs), rows: a.rows || 0 });
  }
  emit();
}

function expireIfIdle() {
  const a = active();
  if (a && Date.now() - a.last > idleMs()) return end(a.last + GRACE_MS);
}

export async function startFor(projectId) {
  await expireIfIdle();
  const a = active();
  if (a && a.projectId === projectId) return;
  if (a) await end(Date.now());
  S.kv.activeSession = { projectId, start: Date.now(), last: Date.now(), rows: 0 };
  await setKV('activeSession', S.kv.activeSession);
  emit();
}

// Called on every interaction inside a project.
export async function touch(projectId, rowsDelta = 0) {
  await expireIfIdle();
  let a = active();
  if (!a || a.projectId !== projectId) { await startFor(projectId); a = active(); }
  a.last = Date.now();
  if (rowsDelta > 0) a.rows = (a.rows || 0) + rowsDelta;
  persistSoon();
}

export function elapsed() {
  const a = active();
  return a ? (Date.now() - a.start) / 1000 : 0;
}

export function projectSeconds(projectId) {
  let s = 0;
  for (const x of S.sessions) if (x.projectId === projectId) s += x.seconds;
  const a = active();
  if (a && a.projectId === projectId) s += elapsed();
  return s;
}

export function init() {
  expireIfIdle();
  setInterval(expireIfIdle, 30 * 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) expireIfIdle(); });
}

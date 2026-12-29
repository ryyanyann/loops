// Keep the screen on while counting / following a pattern (iOS 18.4+ supports this in home-screen apps).
import { S } from './db.js';
let lock = null, wanted = false;

async function acquire() {
  if (!wanted || lock || !('wakeLock' in navigator) || document.hidden) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
}
export function keepAwake(on) {
  wanted = on && S.kv.settings?.wake !== false;
  if (wanted) acquire(); else if (lock) { lock.release().catch(() => {}); lock = null; }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) acquire(); });

import { load, persist, S } from './db.js';
import { route, start } from './router.js';
import * as sessions from './sessions.js';
import { home } from './views/home.js';
import { projects } from './views/projects.js';
import { project } from './views/project.js';
import { patterns, pattern, patternPdf, guideEditor, chartEditor } from './views/patterns.js';
import { stash } from './views/stash.js';
import { stats } from './views/stats.js';
import { settingsView, quickCounter } from './views/settings.js';

route(/^#?\/?$/, home);
route(/^#\/projects$/, projects);
route(/^#\/project\/([^/]+)(?:\/(\w+))?$/, project);
route(/^#\/patterns$/, patterns);
route(/^#\/pattern\/([^/]+)$/, pattern);
route(/^#\/pattern\/([^/]+)\/pdf$/, patternPdf);
route(/^#\/pattern\/([^/]+)\/guide$/, guideEditor);
route(/^#\/pattern\/([^/]+)\/chart\/([^/]+)$/, chartEditor);
route(/^#\/stash(?:\/(\w+))?$/, stash);
route(/^#\/stats$/, stats);
route(/^#\/counter$/, quickCounter);
route(/^#\/settings$/, settingsView);

async function boot() {
  try {
    await load();
  } catch (e) {
    document.getElementById('view').innerHTML = `<div class="empty"><p>Couldn't open storage: ${e.message}</p></div>`;
    return;
  }
  S.kv.settings ||= { idleMin: 15, sound: false, wake: true };
  sessions.init();
  persist();
  start();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const hadController = !!navigator.serviceWorker.controller; // false on first install: no reload needed
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing;
        nw?.addEventListener('statechange', () => {
          if (nw.state === 'activated' && hadController) location.reload();
        });
      });
    }).catch(() => {});
  }
}
boot();

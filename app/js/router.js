// Hash router. Views return { html, mount(el), unmount(), actions:{name:fn}, tab, keepScroll }.
const routes = [];
let current = null;
let currentHash = '';
const view = () => document.getElementById('view');

export function route(re, fn) { routes.push([re, fn]); }
export const go = (hash) => { if (location.hash === hash) refresh(); else location.hash = hash; };
export const back = (fallback = '#/') => { if (history.length > 1) history.back(); else go(fallback); };

export async function refresh({ keepScroll = true } = {}) { await render(keepScroll); }

async function render(keepScroll = false) {
  const hash = location.hash || '#/';
  const sameRoute = hash === currentHash;
  const y = window.scrollY;
  try { current?.unmount?.(); } catch (e) { console.error(e); }
  current = null;
  for (const [re, fn] of routes) {
    const m = hash.match(re);
    if (!m) continue;
    const v = await fn(...m.slice(1).map((x) => x && decodeURIComponent(x)));
    const el = view();
    el.innerHTML = v.html;
    el.className = v.className || '';
    current = v;
    currentHash = hash;
    document.querySelectorAll('#tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === v.tab));
    document.body.classList.toggle('no-tabbar', !!v.hideTabbar);
    window.scrollTo(0, keepScroll && sameRoute ? y : 0);
    try { await v.mount?.(el); } catch (e) { console.error(e); }
    return;
  }
  location.hash = '#/';
}

export function start() {
  window.addEventListener('hashchange', () => render(false));
  document.addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]');
    if (!a || !current?.actions) return;
    const fn = current.actions[a.dataset.act];
    if (fn) { e.preventDefault(); e.stopPropagation(); fn(a, e); }
  });
  render(false);
}

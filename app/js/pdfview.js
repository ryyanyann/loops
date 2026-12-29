// PDF rendering via the bundled pdf.js (works offline).
let pdfjsP;
async function pdfjs() {
  pdfjsP ||= import('../vendor/pdf.min.js').then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL('../vendor/pdf.worker.min.js', import.meta.url).href;
    return m;
  });
  return pdfjsP;
}
async function openDoc(blob) {
  const lib = await pdfjs();
  return lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) }).promise;
}

export async function thumbnail(blob, width = 360) {
  const doc = await openDoc(blob);
  const page = await doc.getPage(1);
  const v1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / v1.width });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
  doc.destroy();
  return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.8));
}

// Extract text grouped into lines (by y position), page by page.
export async function extractText(blob) {
  const doc = await openDoc(blob);
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    const lines = [];
    let lastY = null, cur = '';
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = Math.round(it.transform[5]);
      if (lastY !== null && Math.abs(y - lastY) > 2) { lines.push(cur); cur = ''; }
      cur += (cur && !cur.endsWith(' ') && it.str && !it.str.startsWith(' ') ? ' ' : '') + it.str;
      if (it.hasEOL) { lines.push(cur); cur = ''; lastY = null; continue; }
      lastY = y;
    }
    if (cur) lines.push(cur);
    pages.push(lines.join('\n'));
  }
  doc.destroy();
  return pages.join('\n\n');
}

/**
 * Scrollable, lazily rendered PDF with zoom and a draggable row-highlighter ruler.
 * opts: { zoom, scrollRatio, ruler:{on, y}, onState(state) }
 */
export async function mountViewer(container, blob, opts = {}) {
  container.innerHTML = '<div class="pdf-loading">Opening pattern…</div>';
  let doc;
  try { doc = await openDoc(blob); } catch (e) { container.innerHTML = `<div class="empty">Couldn't open this PDF (${e.message}).</div>`; return { destroy() {} }; }
  let zoom = opts.zoom || 1;
  const state = { zoom, scrollRatio: opts.scrollRatio || 0, ruler: { on: false, y: 0.3, ...(opts.ruler || {}) } };
  const wrap = document.createElement('div');
  wrap.className = 'pdf-pages';
  container.innerHTML = '';
  container.appendChild(wrap);

  const ruler = document.createElement('div');
  ruler.className = 'pdf-ruler';
  ruler.innerHTML = '<span class="grip">⇕</span>';
  wrap.appendChild(ruler);

  const pages = [];
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const io = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) renderPage(e.target._p); }), { root: container, rootMargin: '600px 0px' });

  async function layout() {
    const baseW = container.clientWidth - 16;
    const w = baseW * zoom;
    wrap.style.width = `${w}px`;
    for (let i = 1; i <= doc.numPages; i++) {
      let p = pages[i - 1];
      if (!p) {
        const page = await doc.getPage(i);
        const el = document.createElement('div');
        el.className = 'pdf-page';
        p = { page, el, rendered: 0, ratio: page.getViewport({ scale: 1 }).height / page.getViewport({ scale: 1 }).width };
        el._p = p;
        pages.push(p);
        wrap.insertBefore(el, ruler);
        io.observe(el);
      }
      p.el.style.height = `${w * p.ratio}px`;
      p.w = w;
      if (p.rendered && p.rendered !== w) { p.rendered = 0; renderPage(p); }
    }
    placeRuler();
  }

  async function renderPage(p) {
    if (p.rendered === p.w || p.busy) return;
    p.busy = true;
    const w = p.w;
    const v1 = p.page.getViewport({ scale: 1 });
    let scale = (w / v1.width) * dpr;
    const maxPx = 12e6;
    if (v1.width * v1.height * scale * scale > maxPx) scale = Math.sqrt(maxPx / (v1.width * v1.height));
    const vp = p.page.getViewport({ scale });
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    try {
      await p.page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
      p.el.innerHTML = ''; p.el.appendChild(c); p.rendered = w;
    } catch { /* cancelled */ }
    p.busy = false;
    if (p.w !== w) renderPage(p);
  }

  function placeRuler() {
    ruler.style.display = state.ruler.on ? 'block' : 'none';
    ruler.style.top = `${state.ruler.y * wrap.scrollHeight}px`;
  }

  // drag ruler
  let drag = null;
  ruler.addEventListener('pointerdown', (e) => { drag = { y0: e.clientY, top0: ruler.offsetTop }; try { ruler.setPointerCapture(e.pointerId); } catch {} e.preventDefault(); });
  ruler.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const top = Math.max(0, Math.min(wrap.scrollHeight - 20, drag.top0 + (e.clientY - drag.y0)));
    ruler.style.top = `${top}px`;
    state.ruler.y = top / wrap.scrollHeight;
  });
  ruler.addEventListener('pointerup', () => { drag = null; opts.onState?.(state); });

  let st;
  container.addEventListener('scroll', () => {
    clearTimeout(st);
    st = setTimeout(() => { state.scrollRatio = container.scrollTop / Math.max(1, container.scrollHeight); opts.onState?.(state); }, 250);
  });

  await layout();
  container.scrollTop = state.scrollRatio * container.scrollHeight;

  return {
    async setZoom(z) {
      const ratio = container.scrollTop / Math.max(1, container.scrollHeight);
      zoom = state.zoom = Math.max(0.5, Math.min(4, z));
      await layout();
      container.scrollTop = ratio * container.scrollHeight;
      opts.onState?.(state);
      return zoom;
    },
    get zoom() { return zoom; },
    toggleRuler() {
      state.ruler.on = !state.ruler.on;
      if (state.ruler.on) state.ruler.y = (container.scrollTop + container.clientHeight * 0.35) / wrap.scrollHeight;
      placeRuler(); opts.onState?.(state);
      return state.ruler.on;
    },
    destroy() { io.disconnect(); doc.destroy(); },
  };
}

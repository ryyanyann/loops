// Knitting/colourwork charts: a grid of palette indices. Row 1 is at the bottom.
import { uid } from './db.js';
import { esc } from './ui.js';

export const newChart = (name = 'Chart', rows = 12, cols = 12) => ({
  id: uid(), name, rows, cols, flat: true,
  palette: [{ color: '#ffffff', sym: '' }, { color: '#c4624a', sym: '' }, { color: '#2b2320', sym: '' }, { color: '#e8b95a', sym: '' }],
  cells: new Array(rows * cols).fill(0),
});

export function resize(ch, rows, cols) {
  const cells = new Array(rows * cols).fill(0);
  // keep bottom-right anchored like a knitting chart: copy by (row from bottom, col from right)
  for (let r = 0; r < Math.min(rows, ch.rows); r++) {
    for (let c = 0; c < Math.min(cols, ch.cols); c++) {
      cells[(rows - 1 - r) * cols + (cols - 1 - c)] = ch.cells[(ch.rows - 1 - r) * ch.cols + (ch.cols - 1 - c)];
    }
  }
  Object.assign(ch, { rows, cols, cells });
}

// Which chart row you're on (1-based, from bottom)
export function readingDir(ch, row) {
  if (!ch.flat) return 'right → left (every round)';
  return row % 2 === 1 ? 'RS: read right → left' : 'WS: read left → right';
}

function contrast(hex) {
  const n = parseInt(hex.slice(1), 16);
  const l = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return l > 0.6 ? '#2b2320' : '#fff';
}

// cellPx: size of each cell. current: highlighted row (1-based) or null.
export function gridHTML(ch, { current = null, cellPx = 22, editable = false } = {}) {
  let html = `<div class="chart-grid ${editable ? 'edit' : ''}" style="--cell:${cellPx}px;grid-template-columns:repeat(${ch.cols}, var(--cell)) 2.2em">`;
  for (let r = 0; r < ch.rows; r++) {
    const rowNo = ch.rows - r;
    const cls = current == null ? '' : rowNo === current ? 'cur' : rowNo < current ? 'done' : 'todo';
    for (let c = 0; c < ch.cols; c++) {
      const p = ch.palette[ch.cells[r * ch.cols + c]] || ch.palette[0];
      html += `<i class="${cls}" data-i="${r * ch.cols + c}" data-row="${rowNo}" style="background:${p.color};color:${contrast(p.color)}">${esc(p.sym || '')}</i>`;
    }
    html += `<b class="rn ${cls}" data-row="${rowNo}">${rowNo}</b>`;
  }
  return html + '</div>';
}

export function paletteHTML(ch, sel) {
  return `<div class="palette">${ch.palette.map((p, i) => `
    <button class="sw ${i === sel ? 'on' : ''}" data-act="pal-pick" data-i="${i}" style="background:${p.color};color:${contrast(p.color)}">${esc(p.sym || '')}</button>`).join('')}
    <button class="sw add" data-act="pal-add">＋</button></div>`;
}

// Pattern guide parsing: plain text -> steps, with "your size only" number picking.
import { esc } from './ui.js';

export const parseSizes = (str) => String(str || '').split(/[,;/]/).map((s) => s.trim()).filter(Boolean);

const ROW_RANGE = /^\s*(?:rows?|rnds?|rounds?|r)\.?\s*(\d+)\s*(?:-|–|—|to|through)\s*(\d+)/i;
const ROW_SINGLE = /^\s*(?:rows?|rnds?|rounds?|r)\.?\s*\d+/i;
const EXPLICIT_REPEAT = /\s*\|\|\s*(\d+)\s*$/;

/**
 * Text format:
 *   ## Section name
 *   One instruction per line
 *   Lines starting "Rows 5-20" repeat automatically (16 taps)
 *   End a line with "|| 6" to repeat it 6 times
 */
export function parseGuide(text) {
  const steps = [];
  let section = '';
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    if (/^#{1,3}\s+/.test(line)) { section = line.replace(/^#{1,3}\s+/, ''); continue; }
    let repeat = 1;
    const ex = line.match(EXPLICIT_REPEAT);
    if (ex) { repeat = Math.max(1, parseInt(ex[1], 10)); line = line.replace(EXPLICIT_REPEAT, ''); }
    // "Size 1: …" or "Sizes 2/3: …" -> only shown for those sizes
    let only = null;
    const so = line.match(/^sizes?\s+([\w .+\/&,-]{1,30}?)\s*:\s*(.+)$/i);
    if (so) { only = so[1].split(/\s*(?:,|\/|&|\band\b)\s*/i).map((x) => x.trim().toLowerCase()).filter(Boolean); line = so[2]; }
    steps.push({ text: line, section, repeat, explicitRepeat: !!ex, only });
  }
  return steps;
}

// Drop steps written for other sizes.
export function forSize(steps, sizes, sizeIdx) {
  const mine = String(sizes?.[sizeIdx] ?? '').toLowerCase();
  if (!mine) return steps;
  return steps.filter((s) => !s.only || s.only.includes(mine));
}

// Repeat count may depend on size ("Rows 5-20 (5-24, 5-28)") so compute after sizing.
export function stepRepeat(step, sizeIdx, nSizes) {
  if (step.explicitRepeat) return step.repeat;
  const sized = applySizePlain(step.text, sizeIdx, nSizes);
  const m = sized.match(ROW_RANGE);
  if (m) { const a = +m[1], b = +m[2]; if (b > a && b - a < 1000) return b - a + 1; }
  return 1;
}
export const isRowStep = (step, sizeIdx, nSizes) => ROW_SINGLE.test(applySizePlain(step.text, sizeIdx, nSizes)) || stepRepeat(step, sizeIdx, nSizes) > 1;

// Matches "80 (88, 96, 104)" or "10 cm [11, 12, 13]" or "0 (-, 2, 4)"
// a number, fraction (1/2) or range (12-34)
const NUM = String.raw`\d+(?:[.,]\d+)?(?:\s*\/\s*\d+|\s*[-–]\s*\d+(?:[.,]\d+)?)?`;
const SIZE_GROUP = new RegExp(String.raw`(${NUM})(\s?(?:cm|mm|in|inches|"|”|sts?|g|m|yds?|rows?|rnds?|times)\.?)?\s*[\(\[]\s*([^()\[\]]{1,80}?)\s*[\)\]]`, 'gi');
// Scandinavian style "28 (32) 36" or "28 (32) 36 (40)"
const SIZE_SEQ = new RegExp(String.raw`(?<![\d.,\/–-])(${NUM})((?:\s*\(\s*${NUM}\s*\)\s*(?:${NUM}(?!\d|[.,]\d))?)+)`, 'g');
const ITEM = new RegExp(String.raw`^(?:${NUM}|[-–—])(?:\s?[a-z"”]{1,6}\.?)?$`, 'i');

function sizeReplace(text, sizeIdx, nSizes, wrap) {
  if (!(nSizes > 1) || sizeIdx == null || sizeIdx < 0) return null;
  text = text.replace(SIZE_SEQ, (all, first, rest) => {
    const vals = [first, ...[...rest.matchAll(new RegExp(NUM, 'g'))].map((m) => m[0])];
    return vals.length === nSizes ? wrap(vals[sizeIdx].replace(/\s+/g, ''), '', all) : all;
  });
  return text.replace(SIZE_GROUP, (all, first, unit = '', inner) => {
    const items = inner.split(/\s*[,;]\s*/);
    if (items.length + 1 !== nSizes || !items.every((x) => ITEM.test(x.trim()))) return all;
    const vals = [first, ...items.map((x) => x.trim().match(new RegExp(`^(${NUM}|[-–—])`))[1])];
    return wrap(vals[sizeIdx], unit, all);
  });
}
export function applySizePlain(text, sizeIdx, nSizes) {
  return sizeReplace(text, sizeIdx, nSizes, (v, unit) => v + unit) ?? text;
}
// Returns safe HTML with the picked numbers highlighted.
export function applySizeHTML(text, sizeIdx, nSizes, showAll = false) {
  if (showAll) return esc(text);
  const marks = [];
  const out = sizeReplace(text, sizeIdx, nSizes, (v, unit, all) => { marks.push([v, all]); return `\u0000${String.fromCharCode(0xE000 + marks.length - 1)}\u0000${unit}`; });
  if (out == null) return esc(text);
  return esc(out).replace(/\u0000([\uE000-\uF8FF])\u0000/g, (_, c) => { const m = marks[c.charCodeAt(0) - 0xE000]; return `<mark title="${esc(m[1])}">${esc(m[0])}</mark>`; });
}

// Turn PDF-extracted text into a first-draft guide: merge wrapped lines, keep headings.
export function tidyExtractedText(text) {
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim());
  const out = [];
  for (const l of lines) {
    if (!l) { out.push(''); continue; }
    const prev = out[out.length - 1];
    const startsNew = ROW_SINGLE.test(l) || /^[A-Z][A-Z\s&]{3,}$/.test(l) || /^(\d+\.|•|-|\*)\s/.test(l);
    if (prev && !startsNew && !/[.:;!?)]$/.test(prev) && /^[a-z(,]/.test(l)) out[out.length - 1] = prev + ' ' + l;
    else out.push(/^[A-Z][A-Z\s&]{3,}$/.test(l) ? `## ${l[0]}${l.slice(1).toLowerCase()}` : l);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

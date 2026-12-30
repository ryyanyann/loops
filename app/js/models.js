// Domain helpers shared by views.
import { S, save, byId, setKV } from './db.js';
import { newCounter } from './counter.js';
import { parseSizes } from './guide.js';
import * as sessions from './sessions.js';

export function newProject(fields = {}) {
  return {
    name: 'New project', craft: 'knit', status: 'active', patternId: null, sizeIdx: 0,
    needleMm: null, yarnWeight: '', metersNeeded: null, notes: '', photos: [], yarns: [],
    counters: [newCounter('Rows')], guide: { pos: 0, rep: 0, sync: true }, chartRows: {}, pdf: {},
    startedAt: Date.now(), finishedAt: null, ...fields,
  };
}

export const patternOf = (p) => (p?.patternId ? byId('patterns', p.patternId) : null);
export const sizesOf = (pat) => parseSizes(pat?.sizes);
export const sizeName = (p) => sizesOf(patternOf(p))[p.sizeIdx] || '';

// Counter host for a project: saving persists; bumping extends the timing session.
const hosts = new Map();
export function projectHost(p) {
  let h = hosts.get(p.id);
  if (!h || h.p !== p) {
    h = {
      key: p.id, p,
      get counters() { return p.counters; },
      save: () => save('projects', p),
      onBump: (d) => sessions.touch(p.id, d > 0 ? d : 0),
    };
    hosts.set(p.id, h);
  }
  return h;
}

export function quickHost() {
  if (!S.kv.quick) S.kv.quick = { counters: [newCounter('Rows')] };
  return { key: 'quick', get counters() { return S.kv.quick.counters; }, save: () => setKV('quick', S.kv.quick) };
}

// Pattern yarns: [{ name, weight, meters }] where meters is a per-size list ("800, 900, 1000").
// Several entries = several yarns (e.g. two strands held together, or a contrast colour).
// Older patterns stored a single yarnWeight + meters; they read as one yarn.
export const metersList = (str) => String(str || '').split(/[,;/]/).map((x) => parseFloat(x)).filter((x) => !isNaN(x));
export function patternYarns(pat) {
  if (!pat) return [];
  if (Array.isArray(pat.yarns)) return pat.yarns;
  return pat.yarnWeight || pat.meters ? [{ name: '', weight: pat.yarnWeight || '', meters: String(pat.meters || '') }] : [];
}
export const yarnMetersForSize = (yarn, sizeIdx) => { const l = metersList(yarn.meters); return l[sizeIdx] ?? l[0] ?? null; };

// Yarn: meters needed (project override, else the sum of the pattern's yarns for the size) vs meters assigned from stash.
export function metersNeeded(p) {
  if (p.metersNeeded) return p.metersNeeded;
  const need = patternYarns(patternOf(p)).map((y) => yarnMetersForSize(y, p.sizeIdx)).filter((m) => m != null);
  return need.length ? need.reduce((a, m) => a + m, 0) : null;
}
export const yarnMeters = (y) => (y.metersPerSkein || 0) * (y.skeins || 0);
export function metersAssigned(p) {
  return (p.yarns || []).reduce((sum, a) => { const y = byId('yarn', a.yarnId); return sum + (y ? (y.metersPerSkein || 0) * (a.skeins || 0) : 0); }, 0);
}
export function ownedTools(mm, kind) {
  return S.tools.filter((t) => Number(t.mm) === Number(mm) && (!kind || (kind === 'hook' ? t.type === 'hook' : t.type !== 'hook')));
}
export const projectProgress = (p) => {
  const c = p.counters[0];
  return c?.target ? Math.min(1, c.count / c.target) : null;
};

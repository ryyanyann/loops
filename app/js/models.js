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

// Yarn: meters needed (project override, else pattern per-size) vs meters assigned from stash.
export function metersNeeded(p) {
  if (p.metersNeeded) return p.metersNeeded;
  const pat = patternOf(p);
  if (!pat?.meters) return null;
  const list = String(pat.meters).split(/[,;/]/).map((x) => parseFloat(x)).filter((x) => !isNaN(x));
  return list[p.sizeIdx] ?? list[0] ?? null;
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

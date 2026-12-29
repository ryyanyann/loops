import { S, save, fileURL } from '../db.js';
import { esc, fmtDur, formSheet, CRAFTS, STATUSES, statusLabel, hydrateImages } from '../ui.js';
import { go } from '../router.js';
import { newProject, patternOf, projectProgress, sizesOf } from '../models.js';
import * as sessions from '../sessions.js';

let filter = 'active';

export function thumbHTML(p, size = 'md') {
  const pat = patternOf(p);
  const fid = p.photos?.[0] || pat?.thumbId;
  const letter = esc((p.name || '?').trim()[0]?.toUpperCase() || '?');
  return fid ? `<img class="thumb ${size}" data-file="${fid}" alt="">` : `<span class="thumb ${size} ph">${letter}</span>`;
}
export const hydrate = (el) => hydrateImages(el, fileURL);

export function projects() {
  const counts = Object.fromEntries(STATUSES.map(([k]) => [k, S.projects.filter((p) => p.status === k).length]));
  const list = S.projects.filter((p) => filter === 'all' || p.status === filter).sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    tab: 'projects',
    html: `
    <header class="page-head"><h1>Projects</h1><button class="btn primary" data-act="new">＋ New</button></header>
    <div class="seg scroll-x">
      ${[...STATUSES, ['all', 'All']].map(([k, l]) => `<button class="${filter === k ? 'on' : ''}" data-act="filter" data-f="${k}">${l}${k !== 'all' ? ` <small>${counts[k]}</small>` : ''}</button>`).join('')}
    </div>
    ${list.length ? `<ul class="list big">${list.map((p) => {
      const pr = projectProgress(p);
      const pat = patternOf(p);
      return `<li><a class="list-item" href="#/project/${p.id}/${p.status === 'active' ? 'counter' : 'info'}">
        ${thumbHTML(p, 'md')}
        <span class="grow col">
          <b>${esc(p.name)}</b>
          <span class="muted small">${pat ? esc(pat.name) + ' · ' : ''}${statusLabel(p.status)} · ${fmtDur(sessions.projectSeconds(p.id))}</span>
          ${pr != null ? `<span class="bar"><i style="width:${pr * 100}%"></i></span>` : `<span class="muted small">${esc(p.counters[0].name)}: ${p.counters[0].count}</span>`}
        </span></a></li>`;
    }).join('')}</ul>` : `<div class="empty"><p>Nothing here yet.</p><button class="btn primary" data-act="new">Add a project</button></div>`}
    `,
    mount: hydrate,
    actions: {
      filter: (b) => { filter = b.dataset.f; go('#/projects'); },
      new: () => newProjectSheet(),
    },
  };
}

export function newProjectSheet(preset = {}) {
  const pats = S.patterns.slice().sort((a, b) => a.name.localeCompare(b.name));
  formSheet({
    title: 'New project',
    submit: 'Create project',
    values: { status: 'active', craft: 'knit', ...preset },
    fields: [
      { name: 'name', label: 'Project name', full: true, placeholder: 'Cosy raglan sweater' },
      { name: 'patternId', label: 'Pattern', type: 'select', full: true, options: [['', '— none —'], ...pats.map((p) => [p.id, p.name])] },
      { type: 'html', html: '<label class="full" data-size-wrap hidden>Size<select name="sizeIdx"></select></label>' },
      { name: 'craft', label: 'Craft', type: 'select', options: CRAFTS },
      { name: 'status', label: 'Status', type: 'select', options: STATUSES.filter(([k]) => k !== 'frogged') },
      { name: 'target', label: 'Row target (optional)', type: 'number', step: 1, full: true },
    ],
    onMount(el) {
      const f = el.querySelector('form');
      const sync = () => {
        const pat = S.patterns.find((x) => x.id === f.patternId.value);
        const sizes = sizesOf(pat);
        const wrap = el.querySelector('[data-size-wrap]');
        wrap.hidden = sizes.length < 1;
        f.sizeIdx.innerHTML = sizes.map((s, i) => `<option value="${i}" ${String(preset.sizeIdx) === String(i) ? 'selected' : ''}>${esc(s)}</option>`).join('');
        if (pat) { if (!f.name.value) f.name.value = pat.name; f.craft.value = pat.craft || 'knit'; }
      };
      f.patternId.onchange = sync; sync();
    },
    async onSubmit(v, form) {
      const pat = S.patterns.find((x) => x.id === v.patternId);
      const p = newProject({
        name: v.name || pat?.name || 'New project', craft: v.craft, status: v.status, patternId: v.patternId || null,
        sizeIdx: Number(form.sizeIdx.value || 0), needleMm: pat?.needleMm || null, yarnWeight: pat?.yarnWeight || '',
      });
      if (v.target > 0) p.counters[0].target = Math.round(v.target);
      await save('projects', p);
      go(`#/project/${p.id}/${p.status === 'active' ? 'counter' : 'info'}`);
    },
  });
}

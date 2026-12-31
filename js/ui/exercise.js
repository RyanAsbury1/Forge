import { html, useState, fmt, fmtShort, uid } from '../lib.js';
import { update, useStore } from '../store.js';
import {
  MUSCLES, EQUIPMENT, TECHNIQUE_RULES, getExercise, allExercises, demoUrl, videoQuery,
  GROUPS, GROUP, GROUP_OF, groupLabel, findArea, areaMatches, exerciseAreas,
} from '../training/library.js';
import { allSessions, e1rm } from '../training/engine.js';
import { latestTrend } from '../nutrition/algo.js';
import { Sheet, Chips, Field, NumInput, Seg, Icon } from './components.js';
import { TimeChart } from './charts.js';

export const sfrDots = (n) => '●'.repeat(n) + '○'.repeat(3 - n);

// Tags for the areas of its muscle group an exercise trains: "Upper chest", "Side delts", ...
export function RegionTags({ ex }) {
  return html`${exerciseAreas(ex).map((a) => html`<span class="tag area" style="margin-right:4px">${a.label}</span>`)}`;
}

// A muscle picker grouped like the exercise picker: Shoulders → Front / Side / Rear delts.
export function MuscleSelect({ value, onChange }) {
  return html`<select class="input" value=${value} onChange=${(e) => onChange(e.target.value)}>
    ${GROUPS.map((g) => {
      const muscles = [...new Set(g.areas.map((a) => a.muscle))];
      if (muscles.length === 1) return html`<option value=${muscles[0]}>${g.label}</option>`;
      return html`<optgroup label=${g.label}>${muscles.map((m) => html`<option value=${m}>${m === 'back' ? 'Back (lats & upper back)' : MUSCLES[m].label}</option>`)}</optgroup>`;
    })}
  </select>`;
}

export function exerciseHistory(state, exerciseId) {
  const bw = getExercise(state, exerciseId)?.equip === 'bodyweight' ? (latestTrend(state) || 180) : 0;
  return allSessions(state).filter((s) => s.status === 'done')
    .map((s) => {
      const ex = s.exercises.find((e) => e.exerciseId === exerciseId);
      const sets = ex?.sets.filter((x) => x.done && x.reps > 0) || [];
      if (!sets.length) return null;
      const best = Math.max(...sets.map((x) => e1rm((x.w || 0) + bw, x.reps, x.rir ?? s.rir ?? 0))) - bw;
      return { date: s.date, sets, best, isDeload: s.isDeload, rir: s.rir };
    }).filter(Boolean);
}

export function TechniqueRules() {
  return html`<ul class="plain small">${TECHNIQUE_RULES.map(([t, d]) => html`<li><b>${t}.</b> ${d}</li>`)}</ul>`;
}

export function ExerciseInfoSheet({ exerciseId, onClose }) {
  const s = useStore();
  const ex = getExercise(s, exerciseId);
  const [rules, setRules] = useState(false);
  if (!ex) return null;
  const hist = exerciseHistory(s, exerciseId);
  const note = s.training.exerciseNotes[exerciseId] || '';
  const areas = exerciseAreas(ex);
  return html`<${Sheet} open onClose=${onClose} title=${ex.name}>
    <div class="row wrap mb8" style="gap:4px">
      <span class="tag">${groupLabel(ex.muscle)}</span><${RegionTags} ex=${ex} />
      <span class="tag">${EQUIPMENT[ex.equip]}</span>
      <span class="tag" title="Stimulus-to-fatigue ratio">SFR ${sfrDots(ex.sfr)}</span>
    </div>
    ${ex.cue && html`<div class="notice small"><b>Key cue:</b> ${ex.cue}</div>`}
    ${ex.how?.length > 0 && html`<h3>How to do it</h3><ol class="how small">${ex.how.map((h) => html`<li>${h}</li>`)}</ol>`}
    ${ex.mistakes?.length > 0 && html`<h3 class="mt12">Common mistakes</h3><ul class="plain small">${ex.mistakes.map((h) => html`<li>${h}</li>`)}</ul>`}
    ${areas.length > 0 && html`<h3 class="mt12">Why it hits ${areas.map((a) => a.label.toLowerCase()).join(' & ')}</h3>
      <p class="small muted">${areas.map((a) => a.hint).join(' ')}</p>`}
    <div class="row mt12">
      <a class="btn grow" href=${demoUrl(ex)} target="_blank" rel="noopener"><${Icon} name="play" filled />Watch on YouTube</a>
      <button class="btn" onClick=${() => setRules(!rules)}>${rules ? 'Hide rules' : 'Rules'}</button>
    </div>
    <p class="tiny muted mt8">Searches YouTube for “${videoQuery(ex)}”.</p>
    ${rules && html`<div class="card mt12" style="background:var(--surface-2)"><h3>Technique rules for every lift</h3><${TechniqueRules} /></div>`}
    <${Field} label="Your notes (seat height, grip, cues…)">
      <textarea class="input" value=${note} onInput=${(e) => update((st) => { st.training.exerciseNotes[exerciseId] = e.target.value; })} placeholder="e.g. Seat 4, pin 7"></textarea>
    </${Field}>
    ${hist.length > 0 && html`<h3>History</h3>
      ${hist.length > 1 && html`<${TimeChart} height=${140} series=${[{ key: 'e1', label: 'Estimated 1-rep max', color: 'var(--series-1)', area: true, points: hist.filter((h) => !h.isDeload).map((h) => ({ d: h.date, v: Math.round(h.best) })) }]} unit=" lb" />`}
      <table class="data mt8"><thead><tr><th>Date</th><th>Sets (lb × reps)</th></tr></thead><tbody>
        ${hist.slice(-8).reverse().map((h) => html`<tr><td>${fmtShort(h.date)}${h.isDeload ? ' (deload)' : ''}</td>
          <td style="text-align:right">${h.sets.map((x) => `${fmt(x.w || 0, 1)}×${x.reps}`).join(', ')}</td></tr>`)}
      </tbody></table>`}
  </${Sheet}>`;
}

// Pick an exercise: body part, then the area of it you want (Chest → Upper / Mid / Lower,
// Shoulders → Front / Side / Rear delts), then equipment. Sorted by stimulus-to-fatigue.
export function ExercisePicker({ muscle: initialMuscle, currentId, onPick, onClose, title = 'Choose exercise', allowMuscleChange }) {
  const s = useStore();
  const startGroup = GROUP_OF[initialMuscle] || 'chest';
  const startArea = (gid) => GROUP[gid].areas.find((a) => !a.region && a.muscle === initialMuscle)?.key || null;
  const [gid, setGid] = useState(startGroup);
  const [areaKey, setAreaKey] = useState(startArea(startGroup));
  const [equip, setEquip] = useState(null);
  const [q, setQ] = useState('');
  const [info, setInfo] = useState(null);
  const [creating, setCreating] = useState(false);
  const group = GROUP[gid];
  const area = areaKey ? findArea(areaKey) : null;
  const all = allExercises(s);
  const query = q.trim().toLowerCase();
  const inGroup = all.filter((e) => GROUP_OF[e.muscle] === gid);
  const inArea = inGroup.filter((e) => !area || areaMatches(area, e));
  const base = query && allowMuscleChange ? all : inArea;
  const list = base.filter((e) => (!equip || e.equip === equip) && (!query || e.name.toLowerCase().includes(query)))
    .sort((a, b) => (b.id === currentId) - (a.id === currentId) || b.sfr - a.sfr || a.name.localeCompare(b.name));
  const equipOpts = [...new Set(base.map((e) => e.equip))].map((k) => [k, EQUIPMENT[k]]);
  return html`<${Sheet} open onClose=${onClose} title=${title}>
    <input class="input mb8" type="search" placeholder=${allowMuscleChange ? 'Search all exercises' : `Search ${group.label.toLowerCase()} exercises`}
      value=${q} onInput=${(e) => setQ(e.target.value)} aria-label="Search exercises" enterkeyhint="search" />
    ${allowMuscleChange && !query && html`<div class="mb8 mt8"><${Chips} scroll options=${GROUPS.map((g) => [g.id, g.label])} value=${gid}
      onChange=${(v) => { if (v) { setGid(v); setAreaKey(null); setEquip(null); } }} /></div>`}
    ${!(query && allowMuscleChange) && html`<div class="mb8 mt12">
      <div class="small muted mb8">${group.label}: which area?</div>
      <${Chips} small options=${[['all', 'All', inGroup.length], ...group.areas.map((a) => [a.key, a.label, inGroup.filter((e) => areaMatches(a, e)).length])]}
        value=${areaKey || 'all'} onChange=${(v) => { setAreaKey(v && v !== 'all' ? v : null); setEquip(null); }} />
      ${area && html`<p class="tiny muted mt8">${area.hint}</p>`}
    </div>`}
    ${equipOpts.length > 1 && html`<div class="mb8"><${Chips} small scroll options=${equipOpts} value=${equip} onChange=${setEquip} /></div>`}
    <div class="list mt12">
      ${list.map((ex) => html`<div class="list-item" style=${ex.id === currentId ? 'background:var(--surface-2)' : ''}>
        <button class="grow" style="background:none;border:0;padding:4px 0;text-align:left;color:inherit;min-width:0;font-size:17px" onClick=${() => onPick(ex)}>
          <div>${ex.name}${ex.id === currentId ? html` <span class="tag">Current</span>` : ''}</div>
          <div class="tiny muted mt8">${EQUIPMENT[ex.equip]} · ${ex.repMin}–${ex.repMax} reps · SFR ${sfrDots(ex.sfr)}</div>
          <div class="mt8" style="line-height:1.9">${(query && allowMuscleChange) && html`<span class="tag" style="margin-right:4px">${groupLabel(ex.muscle)}</span>`}<${RegionTags} ex=${ex} /></div>
        </button>
        <button class="icon-btn" aria-label=${`Technique for ${ex.name}`} onClick=${() => setInfo(ex.id)}><${Icon} name="info" /></button>
      </div>`)}
      ${!list.length && html`<div class="empty small">No exercises match.</div>`}
    </div>
    <p class="tiny muted">${list.length} exercise${list.length === 1 ? '' : 's'}. SFR = stimulus-to-fatigue ratio: ●●● gives the most growth for the least fatigue.</p>
    <button class="btn block small" onClick=${() => setCreating(true)}>+ Create a custom exercise</button>
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
    ${creating && html`<${CustomExerciseSheet} muscle=${area?.muscle || group.areas[0].muscle} onClose=${(ex) => { setCreating(false); if (ex) onPick(ex); }} />`}
  </${Sheet}>`;
}

function CustomExerciseSheet({ muscle, onClose }) {
  const [f, setF] = useState({ name: '', muscle, regions: [], equip: 'machine', compound: false, repMin: 8, repMax: 12, cue: '' });
  const m = MUSCLES[f.muscle];
  const save = () => {
    if (!f.name) return;
    const ex = {
      id: `custom_${uid()}`, ...f, sfr: 2, secondary: [], how: [], mistakes: [], custom: true,
    };
    update((st) => { st.training.customExercises[ex.id] = ex; });
    onClose(ex);
  };
  return html`<${Sheet} open onClose=${() => onClose(null)} title="Custom exercise">
    <${Field} label="Name"><input class="input" value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} /></${Field}>
    <${Field} label="Muscle"><${MuscleSelect} value=${f.muscle} onChange=${(v) => setF({ ...f, muscle: v, regions: [] })} /></${Field}>
    ${Object.keys(m.regions).length > 0 && html`<${Field} label="Targets">
      <${Chips} multi small options=${Object.entries(m.regions).map(([k, [l]]) => [k, l])} value=${f.regions} onChange=${(v) => setF({ ...f, regions: v })} /></${Field}>`}
    <${Field} label="Equipment"><select class="input" value=${f.equip} onChange=${(e) => setF({ ...f, equip: e.target.value })}>
      ${Object.entries(EQUIPMENT).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></${Field}>
    <${Field} label="Type"><${Seg} options=${[[false, 'Isolation'], [true, 'Compound']]} value=${f.compound} onChange=${(v) => setF({ ...f, compound: v })} /></${Field}>
    <div class="grid2">
      <${Field} label="Min reps"><${NumInput} decimal=${false} value=${f.repMin} onChange=${(v) => setF({ ...f, repMin: v || 5 })} /></${Field}>
      <${Field} label="Max reps"><${NumInput} decimal=${false} value=${f.repMax} onChange=${(v) => setF({ ...f, repMax: v || 10 })} /></${Field}>
    </div>
    <${Field} label="Key technique cue (optional)"><input class="input" value=${f.cue} onInput=${(e) => setF({ ...f, cue: e.target.value })} /></${Field}>
    <button class="btn primary block" disabled=${!f.name} onClick=${save}>Save exercise</button>
  </${Sheet}>`;
}

import { html, useState, fmt, fmtShort, uid } from '../lib.js';
import { update, useStore } from '../store.js';
import {
  MUSCLES, MUSCLE_ORDER, EQUIPMENT, TECHNIQUE_RULES, getExercise, allExercises, demoUrl, regionLabel,
} from '../training/library.js';
import { allSessions, e1rm } from '../training/engine.js';
import { latestTrend } from '../nutrition/algo.js';
import { Sheet, Chips, Field, NumInput, Seg } from './components.js';
import { TimeChart } from './charts.js';

export const sfrDots = (n) => '●'.repeat(n) + '○'.repeat(3 - n);

export function RegionTags({ ex }) {
  return html`${ex.regions.map((r) => html`<span class="tag accent" style="margin-right:4px">${regionLabel(ex.muscle, r)}</span>`)}`;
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
  const m = MUSCLES[ex.muscle];
  return html`<${Sheet} open onClose=${onClose} title=${ex.name}>
    <div class="row wrap mb8" style="gap:4px">
      <span class="tag">${m.label}</span><${RegionTags} ex=${ex} />
      <span class="tag">${EQUIPMENT[ex.equip]}</span>
      <span class="tag" title="Stimulus-to-fatigue ratio">SFR ${sfrDots(ex.sfr)}</span>
    </div>
    ${ex.cue && html`<div class="notice small"><b>Key cue:</b> ${ex.cue}</div>`}
    ${ex.how?.length > 0 && html`<h3>How to do it</h3><ol class="how small">${ex.how.map((h) => html`<li>${h}</li>`)}</ol>`}
    ${ex.mistakes?.length > 0 && html`<h3 class="mt12">Common mistakes</h3><ul class="plain small">${ex.mistakes.map((h) => html`<li>${h}</li>`)}</ul>`}
    ${ex.regions.length > 0 && html`<h3 class="mt12">Why it hits ${ex.regions.map((r) => regionLabel(ex.muscle, r).toLowerCase()).join(' & ')}</h3>
      <p class="small muted">${ex.regions.map((r) => m.regions[r]?.[1]).join(' ')}</p>`}
    <div class="row mt12">
      <a class="btn grow" href=${demoUrl(ex)} target="_blank" rel="noopener">▶ Watch technique videos</a>
      <button class="btn" onClick=${() => setRules(!rules)}>${rules ? 'Hide' : 'Rules'}</button>
    </div>
    ${rules && html`<div class="card mt12" style="background:var(--surface-2)"><h3>Technique rules for every lift</h3><${TechniqueRules} /></div>`}
    <${Field} label="Your notes (seat height, grip, cues…)">
      <textarea class="input" value=${note} onInput=${(e) => update((st) => { st.training.exerciseNotes[exerciseId] = e.target.value; })} placeholder="e.g. Seat 4, pin 7"></textarea>
    </${Field}>
    ${hist.length > 0 && html`<h3>History</h3>
      ${hist.length > 1 && html`<${TimeChart} height=${140} series=${[{ key: 'e1', label: 'Estimated 1-rep max', color: '#338ced', points: hist.filter((h) => !h.isDeload).map((h) => ({ d: h.date, v: Math.round(h.best) })) }]} unit=" lb" />`}
      <table class="data mt8"><thead><tr><th>Date</th><th>Sets (lb × reps)</th></tr></thead><tbody>
        ${hist.slice(-8).reverse().map((h) => html`<tr><td>${fmtShort(h.date)}${h.isDeload ? ' (deload)' : ''}</td>
          <td style="text-align:right">${h.sets.map((x) => `${fmt(x.w || 0, 1)}×${x.reps}`).join(', ')}</td></tr>`)}
      </tbody></table>`}
  </${Sheet}>`;
}

// Pick an exercise for a muscle, filtered by region. Shows SFR, equipment and technique.
export function ExercisePicker({ muscle: initialMuscle, currentId, onPick, onClose, title = 'Choose exercise', allowMuscleChange }) {
  const s = useStore();
  const [muscle, setMuscle] = useState(initialMuscle || 'chest');
  const [region, setRegion] = useState(null);
  const [equip, setEquip] = useState(null);
  const [info, setInfo] = useState(null);
  const [creating, setCreating] = useState(false);
  const m = MUSCLES[muscle];
  const list = allExercises(s).filter((e) => e.muscle === muscle && (!region || e.regions.includes(region))
    && (!equip || e.equip === equip))
    .sort((a, b) => b.sfr - a.sfr);
  const regionOpts = Object.entries(m.regions).map(([k, [label]]) => [k, label]);
  return html`<${Sheet} open onClose=${onClose} title=${title}>
    ${allowMuscleChange && html`<${Field} label="Muscle"><select class="input" value=${muscle} onChange=${(e) => { setMuscle(e.target.value); setRegion(null); }}>
      ${MUSCLE_ORDER.map((k) => html`<option value=${k}>${MUSCLES[k].label}</option>`)}</select></${Field}>`}
    ${regionOpts.length > 0 && html`<div class="mb8"><div class="small muted mb8">Target area</div>
      <${Chips} small options=${regionOpts} value=${region} onChange=${setRegion} />
      ${region && html`<p class="tiny muted mt8">${m.regions[region][1]}</p>`}</div>`}
    <div class="mb8"><${Chips} small options=${[...new Set(allExercises(s).filter((e) => e.muscle === muscle).map((e) => e.equip))].map((k) => [k, EQUIPMENT[k]])} value=${equip} onChange=${setEquip} /></div>
    <div class="list">
      ${list.map((ex) => html`<div class="list-item" style=${ex.id === currentId ? 'background:var(--surface-2)' : ''}>
        <button class="grow" style="background:none;border:0;padding:0;text-align:left;color:inherit;min-width:0" onClick=${() => onPick(ex)}>
          <div>${ex.name}${ex.id === currentId ? ' (current)' : ''}</div>
          <div class="small muted">${EQUIPMENT[ex.equip]} · ${ex.repMin}–${ex.repMax} reps · SFR ${sfrDots(ex.sfr)}</div>
          <div class="mt8" style="line-height:1.8"><${RegionTags} ex=${ex} /></div>
        </button>
        <button class="icon-btn" aria-label=${`Technique for ${ex.name}`} onClick=${() => setInfo(ex.id)}>ⓘ</button>
      </div>`)}
      ${!list.length && html`<div class="empty small">No exercises match.</div>`}
    </div>
    <p class="tiny muted">SFR = stimulus-to-fatigue ratio: ●●● gives the most growth for the least fatigue.</p>
    <button class="btn block small" onClick=${() => setCreating(true)}>+ Create a custom exercise</button>
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
    ${creating && html`<${CustomExerciseSheet} muscle=${muscle} onClose=${(ex) => { setCreating(false); if (ex) onPick(ex); }} />`}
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
    <${Field} label="Muscle"><select class="input" value=${f.muscle} onChange=${(e) => setF({ ...f, muscle: e.target.value, regions: [] })}>
      ${MUSCLE_ORDER.map((k) => html`<option value=${k}>${MUSCLES[k].label}</option>`)}</select></${Field}>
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

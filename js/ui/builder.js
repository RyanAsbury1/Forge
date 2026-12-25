import { html, useState, useEffect, today, uid } from '../lib.js';
import { update, useStore } from '../store.js';
import { MUSCLES, MUSCLE_ORDER, landmarks, getExercise, EQUIPMENT } from '../training/library.js';
import {
  PRIORITIES, DEFAULT_PRIORITIES, SPLITS, SPLITS_FOR_DAYS, startingSets, buildMesocycle,
  weekVolume, plannedSets, nextSession,
} from '../training/engine.js';
import {
  Header, Seg, Chips, Field, NumInput, Stepper, Sheet, go, toast,
} from './components.js';
import { ExercisePicker, ExerciseInfoSheet, RegionTags } from './exercise.js';

export function VolumeSummary({ meso, week }) {
  const s = useStore();
  const vol = weekVolume(meso, week);
  const muscles = MUSCLE_ORDER.filter((m) => vol[m] || (meso.priorities?.[m] && meso.priorities[m] !== 'skip'));
  return html`<div>
    ${muscles.map((m) => {
      const lm = landmarks(s, m);
      const v = vol[m] || 0;
      const max = Math.max(lm.mrv + 4, v + 2);
      const pct = (x) => `${(x / max) * 100}%`;
      const zone = v >= lm.mrv ? ['At MRV', 'bad'] : v > lm.mavHi ? ['Above MAV', 'warn'] : v >= lm.mavLo ? ['In MAV', 'good'] : v >= lm.mev ? ['MEV+', ''] : v >= lm.mv ? ['Maintenance', ''] : ['Below MV', ''];
      return html`<div class="mb8">
        <div class="row between small"><span>${MUSCLES[m].label}${meso.priorities?.[m] === 'focus' ? ' ★' : ''}</span>
          <span class="num"><b>${v}</b> sets <span class=${`tag ${zone[1]}`}>${zone[0]}</span></span></div>
        <div class="vol mt8" role="img" aria-label=${`${v} sets; MEV ${lm.mev}, MAV ${lm.mavLo} to ${lm.mavHi}, MRV ${lm.mrv}`}>
          <div class="mav" style=${`left:${pct(lm.mavLo)};width:${pct(lm.mavHi - lm.mavLo)}`}></div>
          <div class="fill" style=${`width:${pct(v)}`}></div>
          <div class="tick" style=${`left:${pct(lm.mev)}`} title="MEV"></div>
          <div class="tick mrv" style=${`left:${pct(lm.mrv)}`} title="MRV"></div>
        </div>
      </div>`;
    })}
    <div class="legend mt8"><span><i class="swatch" style="background:var(--accent)"></i>Planned sets</span>
      <span><i class="swatch" style="background:rgba(10,172,35,.5);height:8px"></i>MAV range</span>
      <span><i class="swatch" style="background:var(--text-2);width:2px;height:10px"></i>MEV</span>
      <span><i class="swatch" style="background:#eb6263;width:2px;height:10px"></i>MRV</span></div>
  </div>`;
}

function RepRangeSheet({ slot, onSave, onClose }) {
  const [lo, setLo] = useState(slot.repMin);
  const [hi, setHi] = useState(slot.repMax);
  return html`<${Sheet} open onClose=${onClose} title="Rep range">
    <p class="small muted">RP recommends mostly 5–30 reps, with most work in 8–15 for growth. Heavier compounds at the low end, isolations higher.</p>
    <div class="grid2">
      <${Field} label="Min"><${NumInput} decimal=${false} value=${lo} onChange=${setLo} /></${Field}>
      <${Field} label="Max"><${NumInput} decimal=${false} value=${hi} onChange=${setHi} /></${Field}>
    </div>
    <button class="btn primary block" onClick=${() => { if (lo > 0 && hi >= lo) onSave(lo, hi); else toast('Max must be at least min'); }}>Save</button>
  </${Sheet}>`;
}

// Edits the days of a mesocycle. mode 'draft' edits week-1 sets; 'active' edits the current week onward.
export function DayEditor({ meso, mutate, mode, week = 1 }) {
  const s = useStore();
  const [picker, setPicker] = useState(null); // { dayIdx, slotIdx? , muscle }
  const [info, setInfo] = useState(null);
  const [reps, setReps] = useState(null);
  const setSets = (slot, v) => mutate((m) => {
    if (mode === 'draft') {
      m.days.forEach((d) => d.slots.forEach((x) => { if (x.id === slot.id) x.sets = v; }));
    } else {
      m.weekSets[week] = m.weekSets[week] || {};
      m.weekSets[week][slot.id] = v;
    }
  });
  const move = (di, si, dir) => mutate((m) => {
    const arr = m.days[di].slots;
    const j = si + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[si], arr[j]] = [arr[j], arr[si]];
  });
  return html`<div>
    ${meso.days.map((d, di) => html`<div class="card">
      <div class="row mb8">
        <input class="input" style="font-weight:650" value=${d.name} aria-label="Day name"
          onChange=${(e) => mutate((m) => { m.days[di].name = e.target.value; })} />
      </div>
      ${d.slots.length === 0 && html`<p class="small muted">No exercises.</p>`}
      ${d.slots.map((slot, si) => {
        const ex = getExercise(s, slot.exerciseId);
        const n = mode === 'draft' ? slot.sets : plannedSets(meso, week, slot);
        return html`<div style="border-top:1px solid var(--line);padding:10px 0">
          <div class="row">
            <button class="grow" style="background:none;border:0;padding:0;text-align:left;color:inherit;min-width:0"
              onClick=${() => setPicker({ dayIdx: di, slotIdx: si, muscle: slot.muscle })}>
              <div class="small muted">${MUSCLES[slot.muscle].label}</div>
              <div style="font-weight:600">${ex?.name || 'Unknown exercise'} <span class="muted small">⇄</span></div>
            </button>
            <button class="icon-btn" aria-label="Technique" onClick=${() => setInfo(slot.exerciseId)}>ⓘ</button>
            <button class="icon-btn" aria-label="Remove exercise" onClick=${() => confirm(`Remove ${ex?.name}?`) && mutate((m) => { m.days[di].slots.splice(si, 1); })}>✕</button>
          </div>
          <div class="row wrap mt8" style="gap:6px">
            ${ex && html`<${RegionTags} ex=${ex} />`}
            ${ex && html`<span class="tag">${EQUIPMENT[ex.equip]}</span>`}
          </div>
          <div class="row between wrap mt8 slot-ctrl">
            <div class="row" style="gap:6px"><span class="small muted">Sets</span><${Stepper} value=${n} min=${1} max=${12} onChange=${(v) => setSets(slot, v)} /></div>
            <button class="btn small nowrap" aria-label="Rep range" onClick=${() => setReps({ dayIdx: di, slotIdx: si, slot })}>${slot.repMin}–${slot.repMax}<span class="muted"> reps</span></button>
            <div class="row" style="gap:4px">
              <button class="icon-btn" aria-label="Move up" onClick=${() => move(di, si, -1)}>↑</button>
              <button class="icon-btn" aria-label="Move down" onClick=${() => move(di, si, 1)}>↓</button>
            </div>
          </div>
        </div>`;
      })}
      <button class="btn small block mt8" onClick=${() => setPicker({ dayIdx: di, muscle: d.slots[0]?.muscle || 'chest', add: true })}>+ Add exercise</button>
    </div>`)}
    ${picker && html`<${ExercisePicker} muscle=${picker.muscle} allowMuscleChange=${picker.add}
      title=${picker.add ? 'Add exercise' : 'Swap exercise'}
      currentId=${picker.add ? null : meso.days[picker.dayIdx].slots[picker.slotIdx]?.exerciseId}
      onClose=${() => setPicker(null)}
      onPick=${(ex) => {
        mutate((m) => {
          const day = m.days[picker.dayIdx];
          if (picker.add) {
            day.slots.push({ id: uid(), muscle: ex.muscle, exerciseId: ex.id, sets: 3, repMin: ex.repMin, repMax: ex.repMax });
            if (m.priorities && (!m.priorities[ex.muscle] || m.priorities[ex.muscle] === 'skip')) m.priorities[ex.muscle] = 'grow';
          } else {
            const sl = day.slots[picker.slotIdx];
            sl.exerciseId = ex.id; sl.muscle = ex.muscle; sl.repMin = ex.repMin; sl.repMax = ex.repMax;
          }
        });
        setPicker(null);
      }} />`}
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
    ${reps && html`<${RepRangeSheet} slot=${reps.slot} onClose=${() => setReps(null)} onSave=${(lo, hi) => {
      mutate((m) => { const sl = m.days[reps.dayIdx].slots[reps.slotIdx]; sl.repMin = lo; sl.repMax = hi; });
      setReps(null);
    }} />`}
  </div>`;
}

const defaultOpts = () => ({
  step: 0, daysPerWeek: 4, splitKey: 'ul4', weeks: 4, sessionMinutes: 60,
  priorities: { ...DEFAULT_PRIORITIES }, emphasis: {},
});

export function Builder() {
  const s = useStore();
  const o = s.training.builder || defaultOpts();
  const set = (patch) => update((st) => { st.training.builder = { ...(st.training.builder || defaultOpts()), ...patch }; });
  const draft = s.training.draft;
  const mutateDraft = (fn) => update((st) => fn(st.training.draft));
  const step = o.step || 0;
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const generate = () => {
    update((st) => {
      const b = st.training.builder || defaultOpts();
      st.training.draft = buildMesocycle(st, {
        daysPerWeek: b.daysPerWeek, splitKey: b.splitKey, weeks: b.weeks, sessionMinutes: b.sessionMinutes,
        priorities: b.priorities, emphasis: b.emphasis,
      });
      st.training.builder = { ...b, step: 2 };
    });
  };
  const start = () => {
    const active = s.training.mesocycles.find((m) => m.id === s.training.activeMesoId);
    if (active && active.status !== 'complete' && nextSession(active)
      && !confirm('This replaces your current mesocycle (its history is kept). Continue?')) return;
    update((st) => {
      const m = st.training.draft;
      m.status = 'active';
      m.startDate = today();
      st.training.mesocycles.push(m);
      st.training.activeMesoId = m.id;
      st.training.draft = null;
      st.training.builder = { ...(st.training.builder || defaultOpts()), step: 0 };
    });
    toast('Mesocycle started');
    go('/train');
  };

  let body;
  if (step === 0) {
    const splits = SPLITS_FOR_DAYS[o.daysPerWeek] || [];
    body = html`
      <${Field} label="Training days per week">
        <${Chips} options=${[2, 3, 4, 5, 6].map((d) => [d, `${d}`])} value=${o.daysPerWeek}
          onChange=${(v) => v && set({ daysPerWeek: v, splitKey: SPLITS_FOR_DAYS[v][0] })} />
      </${Field}>
      <${Field} label="Split" hint="Each muscle gets trained at least twice a week where possible, which RP recommends for growth.">
        <div class="col">${splits.map((k) => html`<button class=${`option ${o.splitKey === k ? 'on' : ''}`} aria-pressed=${o.splitKey === k}
          onClick=${() => set({ splitKey: k })}>
          <div class="grow"><b>${SPLITS[k].label}</b><div class="small muted">${SPLITS[k].days.map((d) => d[0]).join(' · ')}</div></div>${o.splitKey === k ? '✓' : ''}
        </button>`)}</div>
      </${Field}>
      <${Field} label="Session length">
        <${Chips} options=${[[45, '45 min'], [60, '60 min'], [75, '75 min'], [90, '90 min']]} value=${o.sessionMinutes} onChange=${(v) => v && set({ sessionMinutes: v })} />
      </${Field}>
      <${Field} label="Mesocycle length" hint="Effort ramps from 3 reps in reserve toward 0 over the hard weeks, then one deload week.">
        <${Chips} options=${[[4, '4 + deload'], [5, '5 + deload'], [6, '6 + deload']]} value=${o.weeks} onChange=${(v) => v && set({ weeks: v })} />
      </${Field}>
      <button class="btn primary block" onClick=${() => set({ step: 1 })}>Next: choose muscles</button>`;
  } else if (step === 1) {
    const total = MUSCLE_ORDER.reduce((a, m) => a + startingSets(s, m, o.priorities[m] || 'skip'), 0);
    body = html`
      <div class="notice small">Pick 2–3 muscles to <b>Focus</b> on. They start with more volume and get trained first in each session. For any muscle you can emphasize specific areas (like upper chest), and exercises are chosen to hit them.</div>
      ${MUSCLE_ORDER.map((m) => {
        const p = o.priorities[m] || 'skip';
        const lm = landmarks(s, m);
        const regions = Object.entries(MUSCLES[m].regions);
        const emph = o.emphasis[m] || [];
        return html`<div class="card tight">
          <div class="row between"><b>${MUSCLES[m].label}</b>
            <span class="small muted num">${startingSets(s, m, p)} sets/wk · MEV ${lm.mev} · MRV ${lm.mrv}</span></div>
          <div class="mt8"><${Seg} small options=${Object.entries(PRIORITIES).map(([k, v]) => [k, v.label])} value=${p}
            onChange=${(v) => set({ priorities: { ...o.priorities, [m]: v } })} /></div>
          ${p !== 'skip' && regions.length > 1 && html`<div class="mt8">
            <div class="tiny muted mb8">Emphasize (optional)</div>
            <${Chips} multi small options=${regions.map(([k, [label]]) => [k, label])} value=${emph}
              onChange=${(v) => set({ emphasis: { ...o.emphasis, [m]: v } })} />
            ${emph.map((r) => html`<div class="tiny muted mt8">${MUSCLES[m].regions[r][1]}</div>`)}
          </div>`}
        </div>`;
      })}
      <div class="small muted center mb8">${total} direct sets in week 1 · about ${Math.round(total / o.daysPerWeek)} per session</div>
      <div class="row"><button class="btn" onClick=${() => set({ step: 0 })}>Back</button>
        <button class="btn primary grow" onClick=${generate}>Build my routine</button></div>`;
  } else if (draft) {
    body = html`
      ${draft.warnings?.map((w) => html`<div class="notice warn small">${w}</div>`)}
      <div class="card"><div class="card-title"><h3>Week 1 volume</h3></div><${VolumeSummary} meso=${draft} week=${1} /></div>
      <p class="small muted">Tap an exercise to swap it (filter by the area of the muscle you want), ⓘ for technique. Sets here are week 1; the app adds sets from your feedback after each session.</p>
      <${DayEditor} meso=${draft} mutate=${mutateDraft} mode="draft" />
      <div class="row">
        <button class="btn" onClick=${() => set({ step: 1 })}>Back</button>
        <button class="btn grow" onClick=${() => confirm('Re-pick all exercises? Your edits will be lost.') && generate()}>Rebuild</button>
      </div>
      <button class="btn primary block mt12" onClick=${start}>Start mesocycle</button>`;
  } else {
    body = html`<button class="btn primary block" onClick=${generate}>Build my routine</button>`;
  }

  return html`<div class="screen">
    <${Header} backTo="/train" title="Build a mesocycle" sub=${['Schedule', 'Muscles', 'Review & edit'][step]} />
    ${body}
  </div>`;
}

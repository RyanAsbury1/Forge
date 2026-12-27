import { html, useState, fmtShort } from '../lib.js';
import { update, useStore } from '../store.js';
import { MUSCLES, getExercise, groupLabel, exerciseAreas } from '../training/library.js';
import {
  nextSession, rirFor, deloadWeek, totalWeeks, sessionKey, skipSession, startDeloadNow,
  cloneMesocycle, SPLITS,
} from '../training/engine.js';
import { Header, go, toast } from './components.js';
import { VolumeSummary, DayEditor } from './builder.js';

export const activeMeso = (s) => s.training.mesocycles.find((m) => m.id === s.training.activeMesoId) || null;

function HowItWorks() {
  const [open, setOpen] = useState(false);
  return html`<div class="card">
    <button class="row between" style="width:100%;background:none;border:0;padding:0;color:inherit" onClick=${() => setOpen(!open)} aria-expanded=${open}>
      <h3>How this training works</h3><span class="muted">${open ? '−' : '+'}</span></button>
    ${open && html`<div class="small mt8">
      <p><b>Mesocycles.</b> A block of hard weeks followed by a deload. Week 1 you stop each set with about 3 reps in reserve (RIR). Each week that drops, reaching 0–1 RIR at the end. Then a deload week lets fatigue drop so the gains show.</p>
      <p><b>Volume landmarks.</b> Each muscle has a maintenance volume (MV), a minimum effective volume (MEV) where growth starts, a maximum adaptive range (MAV) where it grows best, and a maximum recoverable volume (MRV) past which you can't recover. You start near MEV and climb.</p>
      <p><b>Your feedback drives sets.</b> After each muscle you rate pump and how hard the workload felt, and before training it again you rate soreness. Recovered early with an easy workload? Sets go up. Still sore or getting weaker? Sets come down. Recovery falling behind across muscles means it's time to deload.</p>
      <p><b>Weights and reps.</b> Each set gets a target. When you beat the top of your rep range at the target effort, the weight goes up; when you fall below it, it comes down. Otherwise you add a rep.</p>
      <p class="muted">Based on principles Dr. Mike Israetel teaches through Renaissance Periodization. The app's algorithms are its own approximation, not RP's software.</p>
    </div>`}
  </div>`;
}

function WeekGrid({ meso, ns }) {
  const weeks = totalWeeks(meso);
  const cols = meso.days.length;
  return html`<div class="week-grid" style=${`grid-template-columns: 44px repeat(${cols}, 1fr)`}>
    <div></div>${meso.days.map((d) => html`<div class="tiny muted center ellipsis">${d.name.split(' ').map((w) => w[0]).join('')}</div>`)}
    ${Array.from({ length: weeks }, (_, wi) => {
      const w = wi + 1;
      const deload = w >= deloadWeek(meso);
      return html`<div class="tiny muted" style="align-self:center">${deload ? 'DL' : `W${w}`}<br/>${deload ? '' : `${rirFor(meso, w)} RIR`}</div>
        ${meso.days.map((d, di) => {
          const sess = meso.sessions[sessionKey(w, di)];
          const isNext = ns && ns.week === w && ns.day === di;
          const c = sess?.status === 'done' ? 'done' : sess?.status === 'skipped' ? 'skip' : '';
          return html`<div class=${`cell ${c} ${isNext ? 'next' : ''} ${deload && !c ? 'deload' : ''}`}>
            ${sess?.status === 'done' ? '✓' : sess?.status === 'skipped' ? '–' : isNext ? '▶' : ''}</div>`;
        })}`;
    })}
  </div>`;
}

export function Train() {
  const s = useStore();
  const meso = activeMeso(s);
  const draft = s.training.draft;
  const ns = meso ? nextSession(meso) : null;
  const past = s.training.mesocycles.filter((m) => m.id !== meso?.id).slice().reverse();

  const deleteMeso = (m) => {
    const n = Object.values(m.sessions).filter((x) => x.status === 'done').length;
    if (!confirm(`Delete "${m.name}"?\n\nIts ${n} logged workout${n === 1 ? '' : 's'} will be removed too, including from strength history and next-weight suggestions. This can't be undone.`)) return;
    update((st) => { st.training.mesocycles = st.training.mesocycles.filter((x) => x.id !== m.id); });
    toast('Mesocycle deleted');
  };
  const planNext = (rotate) => {
    update((st) => { st.training.draft = cloneMesocycle(st, activeMeso(st), { rotate }); st.training.builder = { ...(st.training.builder || {}), step: 2 }; });
    go('/train/build');
  };

  let main;
  if (!meso) {
    main = html`<div class="card">
      <h2>Build your first mesocycle</h2>
      <p class="small muted mt8">Tell it what you want to grow most (and which parts, like upper chest or side delts), pick your schedule, and the app builds a routine around it with RP-style volume and progression.</p>
      <button class="btn primary block mt12" onClick=${() => go('/train/build')}>${draft ? 'Continue building' : 'Build a routine'}</button>
    </div>`;
  } else if (meso.status === 'complete' || !ns) {
    const done = Object.values(meso.sessions).filter((x) => x.status === 'done').length;
    main = html`<div class="card">
      <h2>Mesocycle complete</h2>
      <p class="small muted mt8">${done} sessions logged. Start the next block at week-1 volume with weights re-calculated from your latest performance. Keeping exercises lets you keep building on them; rotating freshens the stimulus and gives joints a break.</p>
      <button class="btn primary block mt12" onClick=${() => planNext(false)}>Next mesocycle: same exercises</button>
      <button class="btn block mt8" onClick=${() => planNext(true)}>Next mesocycle: rotate exercises</button>
      <button class="btn ghost block mt8" onClick=${() => go('/train/build')}>Build a new one from scratch</button>
    </div>`;
  } else {
    const day = meso.days[ns.day];
    const isDeload = ns.week >= deloadWeek(meso);
    const fatigued = Object.entries(meso.flags || {}).filter(([k, v]) => k.startsWith('fatigue-') && v > 0).map(([k]) => MUSCLES[k.slice(8)]?.label);
    const joints = Object.keys(meso.flags || {}).filter((k) => k.startsWith('joint-')).map((k) => {
      const slot = meso.days.flatMap((d) => d.slots).find((x) => x.id === k.slice(6));
      return slot ? getExercise(s, slot.exerciseId)?.name : null;
    }).filter(Boolean);
    main = html`
      ${meso.deloadSuggested && html`<div class="notice warn">
        <b>Recovery is falling behind.</b> ${fatigued.length ? `${fatigued.join(', ')} ${fatigued.length > 1 ? 'are' : 'is'} still sore or losing reps.` : ''} You may be at your maximum recoverable volume, and RP's advice is to deload now rather than grind through.
        <div class="row mt8"><button class="btn small primary" onClick=${() => { update((st) => startDeloadNow(activeMeso(st))); toast('Deload scheduled'); }}>Deload now</button>
        <button class="btn small" onClick=${() => update((st) => { activeMeso(st).deloadSuggested = false; })}>Keep going</button></div>
      </div>`}
      ${joints.length > 0 && html`<div class="notice warn small">Joint pain reported on <b>${joints.join(', ')}</b>. Consider swapping ${joints.length > 1 ? 'them' : 'it'} for another exercise for the same area (Edit routine → tap the exercise).</div>`}
      <div class="card">
        <div class="card-title"><h3>Next workout</h3><span class=${`tag ${isDeload ? 'warn' : 'accent'}`}>${isDeload ? 'Deload' : `Week ${ns.week} · ${rirFor(meso, ns.week)} RIR`}</span></div>
        <div class="mid-num">${day.name}</div>
        <div class="mt8">${day.slots.map((sl) => html`<div class="row between" style="padding:5px 0">
          <span class="small">${getExercise(s, sl.exerciseId)?.name}</span><span class="tag">${((getExercise(s, sl.exerciseId) && exerciseAreas(getExercise(s, sl.exerciseId))[0]?.label) || groupLabel(sl.muscle)).replace(/\s*\(.*\)/, '')}</span></div>`)}</div>
        <div class="row mt12">
          <button class="btn primary grow" onClick=${() => go('/train/workout')}>${ns.active ? 'Resume workout' : 'Start workout'}</button>
          ${!ns.active && html`<button class="btn" onClick=${() => confirm(`Skip ${day.name} this week? Next week's sets stay the same.`) && update((st) => skipSession(activeMeso(st), ns.week, ns.day))}>Skip</button>`}
        </div>
      </div>
      <div class="card"><div class="card-title"><h3>${meso.name}</h3></div><${WeekGrid} meso=${meso} ns=${ns} /></div>
      <div class="card"><div class="card-title"><h3>Week ${Math.min(ns.week, totalWeeks(meso))} volume</h3></div><${VolumeSummary} meso=${meso} week=${ns.week} /></div>
      <div class="row">
        <button class="btn grow" onClick=${() => go('/train/edit')}>View & edit routine</button>
        <button class="btn grow danger" onClick=${() => confirm('End this mesocycle now? History is kept.') && update((st) => { activeMeso(st).status = 'complete'; })}>End mesocycle</button>
      </div>`;
  }

  return html`<div class="screen">
    <${Header} title="Train" right=${meso && html`<button class="btn small" onClick=${() => go('/train/build')}>New</button>`} />
    ${main}
    <${HowItWorks} />
    ${past.length > 0 && html`<div class="section-label">Past mesocycles</div>
      <div class="list">${past.map((m) => {
        const n = Object.values(m.sessions).filter((x) => x.status === 'done').length;
        return html`<div class="list-item">
          <div class="grow"><div>${m.name}</div><div class="tiny muted">${SPLITS[m.splitKey]?.label || ''} · started ${m.startDate ? fmtShort(m.startDate) : '–'} · ${n} session${n === 1 ? '' : 's'}</div></div>
          <button class="btn small" onClick=${() => { update((st) => { st.training.draft = cloneMesocycle(st, m); st.training.builder = { ...(st.training.builder || {}), step: 2 }; }); go('/train/build'); }}>Reuse</button>
          <button class="icon-btn" aria-label=${`Delete ${m.name}`} style="color:var(--bad)" onClick=${() => deleteMeso(m)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
          </button>
        </div>`;
      })}</div>`}
  </div>`;
}

export function EditRoutine() {
  const s = useStore();
  const meso = activeMeso(s);
  if (!meso) { go('/train'); return null; }
  const ns = nextSession(meso);
  const week = ns?.week || 1;
  return html`<div class="screen">
    <${Header} backTo="/train" title="Routine" sub=${`Changes apply from week ${week} on. Tap an exercise to swap it.`} />
    <${DayEditor} meso=${meso} mode="active" week=${week} mutate=${(fn) => update((st) => fn(activeMeso(st)))} />
  </div>`;
}

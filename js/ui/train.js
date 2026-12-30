import { html, useState, fmtShort, fmt, cls } from '../lib.js';
import { update, useStore } from '../store.js';
import { MUSCLES, getExercise, groupLabel, exerciseAreas } from '../training/library.js';
import {
  nextSession, rirFor, deloadWeek, totalWeeks, sessionKey, skipSession, startDeloadNow,
  cloneMesocycle, SPLITS, weekVolume,
} from '../training/engine.js';
import {
  TopBar, Header, Icon, Glyph, go, toast, PageHead, RoundBtn, ProfileButton,
} from './components.js';
import { recoveryFor } from '../health.js';
import { refreshWeekIfUntouched } from '../motivation.js';
import { BodyMap } from './art.js';
import { VolumeSummary, DayEditor } from './builder.js';
import { TrainDaysField } from './more.js';

export const activeMeso = (s) => s.training.mesocycles.find((m) => m.id === s.training.activeMesoId) || null;

function HowItWorks() {
  const [open, setOpen] = useState(false);
  return html`<div class="card">
    <button class="accordion-btn" onClick=${() => setOpen(!open)} aria-expanded=${open}>
      <span class="row"><span class="fi" style="width:26px;height:26px"><${Glyph} name="bulb" color="#f2c224" /></span><h3>How this training works</h3></span>
      <${Icon} name="chevdown" /></button>
    ${open && html`<div class="small mt16 muted" style="line-height:1.55">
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
            ${sess?.status === 'done' ? html`<${Icon} name="check" />` : sess?.status === 'skipped' ? '–' : isNext ? html`<${Icon} name="play" filled />` : ''}</div>`;
        })}`;
    })}
  </div>`;
}

// This week: workouts done of planned, with a teal bar, and a link to your PRs.
function WeekHeader({ s, meso, ns }) {
  const idx = s.training.mesocycles.findIndex((m) => m.id === meso.id) + 1;
  const weeks = totalWeeks(meso);
  const w = ns ? ns.week : weeks;
  const done = meso.days.filter((_, di) => ['done', 'skipped'].includes(meso.sessions[sessionKey(w, di)]?.status)).length;
  const n = meso.days.length;
  const deload = w >= deloadWeek(meso);
  return html`<div class="meso-sub">Mesocycle ${idx} • ${deload ? 'Deload week' : `Week ${w}`}<span class="muted" style="font-weight:500"> of ${weeks}</span></div>
    <div class="wk-count">
      <div class="wc"><div class="n"><b>${done} / ${n}</b> Workouts</div>
        <div class="teal-bar" role="progressbar" aria-valuenow=${done} aria-valuemax=${n}><i style=${`width:${(done / n) * 100}%`}></i></div></div>
      <button class="pr-btn" onClick=${() => go('/progress?tab=performance')}><span class="fi"><${Glyph} name="trophy" /></span>PRs</button>
    </div>`;
}

const SHORT = {
  chest: 'Chest', back: 'Back', traps: 'Traps', front_delts: 'F. delt', side_delts: 'S. delt', rear_delts: 'R. delt', biceps: 'Biceps',
  triceps: 'Triceps', forearms: 'Arms', quads: 'Quads', hamstrings: 'Hams', glutes: 'Glutes', calves: 'Calves', abs: 'Abs', adductors: 'Adduct.',
};
// Sets per muscle this week: the bar is what's planned, the fill is what you've done.
function WeeklyVolume({ meso, week }) {
  const plan = weekVolume(meso, week);
  const done = {};
  meso.days.forEach((d, di) => {
    const sess = meso.sessions[sessionKey(week, di)];
    if (!sess || sess.status === 'skipped') return;
    for (const ex of sess.exercises) {
      const slot = d.slots.find((x) => x.id === ex.slotId);
      const m = slot?.muscle || ex.muscle;
      if (m) done[m] = (done[m] || 0) + ex.sets.filter((x) => x.done).length;
    }
  });
  const ms = Object.keys(plan).filter((m) => plan[m] > 0).sort((a, b) => plan[b] - plan[a]);
  if (!ms.length) return null;
  const max = Math.max(...ms.map((m) => plan[m]));
  const top = ms.slice(0, 2);
  return html`<div class="card rise">
    <h2 class="sec-title mb12">Weekly Volume</h2>
    <div class="vol-chart">
      <div class="vol-bars" role="img" aria-label=${ms.map((m) => `${MUSCLES[m]?.label}: ${done[m] || 0} of ${plan[m]} sets`).join('; ')}>
        ${ms.slice(0, 8).map((m, i) => html`<div class=${cls('vb', i % 2 === 0 && 'teal')}>
          <div class="stack" style=${`height:${Math.max(14, (plan[m] / max) * 82)}px`}><b style=${`height:${Math.min(100, ((done[m] || 0) / plan[m]) * 100)}%`}></b></div>
          <span>${SHORT[m] || MUSCLES[m]?.label}</span></div>`)}
      </div>
      <div class="vol-legend">${top.map((m, i) => html`<div><b class=${i ? 'blue' : ''}>${done[m] || 0} / ${plan[m]} sets</b>${MUSCLES[m]?.label}</div>`)}</div>
    </div>
  </div>`;
}

export function Train() {
  const s = useStore();
  const meso = activeMeso(s);
  const draft = s.training.draft;
  const ns = meso ? nextSession(meso) : null;
  const past = s.training.mesocycles.filter((m) => m.id !== meso?.id).slice().reverse();

  const deleteMeso = (x) => {
    const n = Object.values(x.sessions).filter((y) => y.status === 'done').length;
    if (!confirm(`Delete "${x.name}"?\n\nIts ${n} logged workout${n === 1 ? '' : 's'} will be removed too, including from strength history, next-weight suggestions, streaks and quest history. This can't be undone.`)) return;
    update((st) => { st.training.mesocycles = st.training.mesocycles.filter((y) => y.id !== x.id); });
    toast('Mesocycle deleted');
  };
  const planNext = (rotate) => {
    update((st) => { st.training.draft = cloneMesocycle(st, activeMeso(st), { rotate }); st.training.builder = { ...(st.training.builder || {}), step: 2 }; });
    go('/train/build');
  };

  let main;
  if (!meso) {
    main = html`<div class="card session-card rise">
      <div class="lbl">Get Started</div>
      <div class="nm">Build your first mesocycle</div>
      <p class="small muted mt8">Tell it what you want to grow most (and which parts, like upper chest or side delts), pick your schedule, and the app builds a routine around it with RP-style volume and progression.</p>
      <button class="btn primary block mt12" onClick=${() => go('/train/build')}>${draft ? 'Continue building' : 'Build a routine'}</button>
    </div>`;
  } else if (meso.status === 'complete' || !ns) {
    const done = Object.values(meso.sessions).filter((x) => x.status === 'done').length;
    main = html`<${WeekHeader} s=${s} meso=${meso} ns=${null} /><div class="card">
      <h2>Mesocycle complete</h2>
      <p class="small muted mt8">${done} sessions logged. Start the next block at week-1 volume with weights re-calculated from your latest performance. Keeping exercises lets you keep building on them; rotating freshens the stimulus and gives joints a break.</p>
      <button class="btn primary block mt12" onClick=${() => planNext(false)}>Next Mesocycle: Same Exercises</button>
      <button class="btn block mt8" onClick=${() => planNext(true)}>Next Mesocycle: Rotate Exercises</button>
      <button class="btn ghost block mt8" onClick=${() => go('/train/build')}>Build a new one from scratch</button>
    </div>`;
  } else {
    const day = meso.days[ns.day];
    const isDeload = ns.week >= deloadWeek(meso);
    const muscles = [...new Set(day.slots.map((x) => x.muscle))];
    const rec = recoveryFor(s);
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
      <${WeekHeader} s=${s} meso=${meso} ns=${ns} />
      <div class="card session-card rise">
        <span class="body-map"><${BodyMap} muscles=${muscles} height=${112} /></span>
        <div class="lbl">Up Next Session</div>
        <div class="nm" style="max-width:62%">${day.name}</div>
        <div class="mt">${isDeload ? 'Deload' : `${rirFor(meso, ns.week)} RIR`} • ~${Math.round(day.slots.length * 9 + 5)} min</div>
        <div class="mt" style="max-width:62%">${day.slots.length} exercises</div>
        ${rec?.status === 'low' && html`<div class="notice-amber mt12" style="margin-bottom:0"><span class="ic"><${Glyph} name="warning" /></span>
          <div><b>Recovery Low</b><div class="txt">Consider a lighter session today. ${rec.flags[0]?.text || ''}</div></div></div>`}
        <div class="row">
          <button class="btn primary grow" onClick=${() => go('/train/workout')}>${ns.active ? 'Resume Workout' : 'Start Workout'}</button>
          ${!ns.active && html`<button class="btn" style="margin-top:16px" onClick=${() => confirm(`Skip ${day.name} this week? Next week's sets stay the same.`) && update((st) => skipSession(activeMeso(st), ns.week, ns.day))}>Skip</button>`}
        </div>
      </div>
      <${WeeklyVolume} meso=${meso} week=${ns.week} />
      <div class="card rise"><div class="card-title"><h3>${day.name}</h3><span class="tiny muted">Day ${ns.day + 1}</span></div>
        <div class="ex-list">${day.slots.map((sl, i) => html`<div class="ex-row">
          <span class="idx">${i + 1}</span><span class="name">${getExercise(s, sl.exerciseId)?.name}</span><span class="tag">${((getExercise(s, sl.exerciseId) && exerciseAreas(getExercise(s, sl.exerciseId))[0]?.label) || groupLabel(sl.muscle)).replace(/\s*\(.*\)/, '')}</span></div>`)}</div>
      </div>
      <div class="card rise"><div class="card-title"><h3>Schedule</h3><span class="tiny muted">${meso.days.length} × ${totalWeeks(meso)} weeks</span></div><${WeekGrid} meso=${meso} ns=${ns} />
        <div class="mt16"><${TrainDaysField} s=${s} /></div></div>
      <div class="card rise"><div class="card-title"><h3>Week ${Math.min(ns.week, totalWeeks(meso))} volume vs. landmarks</h3><span class="tiny muted">sets per muscle</span></div><${VolumeSummary} meso=${meso} week=${ns.week} /></div>
      <div class="grid2 mb12">
        <button class="btn" onClick=${() => go('/train/edit')}><${Icon} name="note" />Edit Routine</button>
        <button class="btn danger" onClick=${() => confirm('End this mesocycle now? History is kept.') && update((st) => { activeMeso(st).status = 'complete'; refreshWeekIfUntouched(st); })}>End Block</button>
      </div>`;
  }

  return html`<div class="screen">
    <${PageHead} title="Train" over=${meso ? 'Your mesocycle' : 'Training'} right=${html`${meso && html`<${RoundBtn} icon="plus" label="New mesocycle" onClick=${() => go('/train/build')} />`}<${RoundBtn} icon="chart" label="Progress" onClick=${() => go('/progress?tab=performance')} /><${ProfileButton} />`} />
    ${main}
    <${HowItWorks} />
    ${past.length > 0 && html`<div class="section-label">Past mesocycles</div>
      <div class="list">${past.map((pm) => {
        const n = Object.values(pm.sessions).filter((x) => x.status === 'done').length;
        return html`<div class="list-item has-icon">
          <span class="li-icon" style="background:var(--surface-3);color:var(--text-2)"><${Icon} name="calendar" /></span>
          <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:600">${pm.name}</div><div class="tiny muted mt4">${SPLITS[pm.splitKey]?.label || ''} · started ${pm.startDate ? fmtShort(pm.startDate) : '–'} · ${n} session${n === 1 ? '' : 's'}</div></div>
          <button class="btn small" onClick=${() => { update((st) => { st.training.draft = cloneMesocycle(st, pm); st.training.builder = { ...(st.training.builder || {}), step: 2 }; }); go('/train/build'); }}>Reuse</button>
          <button class="icon-btn sm" aria-label=${`Delete ${pm.name}`} style="color:var(--bad)" onClick=${() => deleteMeso(pm)}><${Icon} name="trash" /></button>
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

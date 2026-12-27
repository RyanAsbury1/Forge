import { html, useState, useEffect, useRef, fmt, fmtTime, num, haptic } from '../lib.js';
import { update, useStore, saveNow } from '../store.js';
import { MUSCLES, getExercise, groupLabel } from '../training/library.js';
import {
  nextSession, sessionKey, createSession, computeTargets, adjustRemaining, finishSession,
  trainedBefore, warmups, platesPerSide, SORENESS, PUMP, WORKLOAD, JOINT, deloadWeek,
} from '../training/engine.js';
import { Header, Chips, Sheet, go, toast } from './components.js';
import { ExerciseInfoSheet, ExercisePicker, RegionTags, exerciseHistory } from './exercise.js';
import { activeMeso } from './train.js';

// ---- Sound for the rest timer (must be unlocked by a tap on iOS) ----
let audioCtx = null;
function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* no audio */ }
}
function beep() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  [0, 0.25, 0.5].forEach((dt) => {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, t0 + dt);
    g.gain.exponentialRampToValueAtTime(0.4, t0 + dt + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.18);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0 + dt);
    o.stop(t0 + dt + 0.2);
  });
  try { navigator.vibrate?.([200, 100, 200]); } catch { /* iOS */ }
}

function RestTimer({ session, mutate }) {
  const s = useStore();
  const [now, setNow] = useState(Date.now());
  const fired = useRef(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const end = session.restEnd;
  if (!end) return null;
  const left = (end - now) / 1000;
  if (left <= 0 && fired.current !== end) {
    fired.current = end;
    if (s.training.settings.sound) beep();
  }
  if (left < -60) return null;
  return html`<div class=${`timer-bar ${left <= 0 ? 'done' : ''}`} role="timer" aria-live="polite">
    <div class="time num">${left > 0 ? fmtTime(left) : 'Go!'}</div>
    <div class="grow small">${left > 0 ? 'Rest' : 'Rest is up: next set'}</div>
    <button class="btn small" onClick=${() => mutate((x) => { x.restEnd = (x.restEnd || Date.now()) - 15000; })}>−15</button>
    <button class="btn small" onClick=${() => mutate((x) => { x.restEnd = Math.max(Date.now(), x.restEnd || 0) + 15000; })}>+15</button>
    <button class="btn small" onClick=${() => mutate((x) => { x.restEnd = null; })}>✕</button>
  </div>`;
}

const reasonText = (r) => {
  if (!r) return '';
  const bits = [];
  const so = SORENESS.find((x) => x[0] === r.soreness)?.[1];
  if (so) bits.push(so.toLowerCase());
  const pu = PUMP.find((x) => x[0] === r.pump)?.[1];
  if (pu) bits.push(`${pu.toLowerCase()} pump`);
  const wl = WORKLOAD.find((x) => x[0] === r.workload)?.[1];
  if (wl) bits.push(`workload ${wl.toLowerCase()}`);
  if (r.perf === 'worse') bits.push('reps dropped');
  if (r.perf === 'better') bits.push('hit your targets');
  return bits.join(', ');
};

function Summary({ session, meso, onClose }) {
  const s = useStore();
  const prs = session.exercises.map((e) => {
    const hist = exerciseHistory(s, e.exerciseId).filter((h) => !h.isDeload);
    if (hist.length < 2) return null;
    const cur = hist[hist.length - 1].best;
    const prev = Math.max(...hist.slice(0, -1).map((h) => h.best));
    return cur > prev + 0.5 ? { name: getExercise(s, e.exerciseId)?.name, cur, prev } : null;
  }).filter(Boolean);
  const mins = Math.round((session.finishedAt - session.startedAt) / 60000);
  const sets = session.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  const nextIsDeload = session.week + 1 >= deloadWeek(meso);
  return html`<${Sheet} open onClose=${onClose} title="Workout done">
    <div class="grid2 mb8"><div><div class="small muted">Working sets</div><div class="mid-num">${sets}</div></div>
      <div><div class="small muted">Duration</div><div class="mid-num">${mins} min</div></div></div>
    ${prs.length > 0 && html`<div class="notice small"><b>New bests (estimated 1-rep max)</b>
      <ul class="plain">${prs.map((p) => html`<li>${p.name}: ${fmt(p.cur)} lb (was ${fmt(p.prev)})</li>`)}</ul></div>`}
    ${!session.isDeload && html`<h3 class="mb8">Next week's ${meso.days[session.day].name}</h3>
      ${nextIsDeload ? html`<p class="small muted">Next week is your deload: half the sets, lighter weights.</p>`
        : html`<div class="list">${Object.entries(session.adjustments || {}).map(([m, d]) => html`<div class="list-item">
          <div class="grow"><b>${MUSCLES[m].label}</b><div class="small muted">${reasonText(session.reasons?.[m]) || 'No feedback given'}</div></div>
          <span class=${`tag ${d > 0 ? 'good' : d < 0 ? 'warn' : ''}`}>${d > 0 ? `+${d} set${d > 1 ? 's' : ''}` : d < 0 ? `${d} set` : 'Same sets'}</span>
        </div>`)}</div>`}`}
    ${meso.deloadSuggested && html`<div class="notice warn small">Several signs of accumulated fatigue. Check the Train tab: a deload may be due.</div>`}
    <button class="btn primary block" onClick=${onClose}>Done</button>
  </${Sheet}>`;
}

function SetRow({ ex, set, i, onChange, onToggle, isBodyweight }) {
  return html`<div class=${`set-grid set-row ${set.done ? 'done' : ''}`}>
    <div class="setno">${i + 1}</div>
    <div class="target num">${set.tReps != null ? html`${set.tW != null ? `${fmt(set.tW, 1)} × ` : ''}${set.tReps}` : '–'}</div>
    <input class="input sm num" inputmode="decimal" value=${set.w ?? ''} placeholder=${isBodyweight ? '+0' : 'lb'}
      aria-label=${`Set ${i + 1} weight`} onFocus=${(e) => e.target.select()}
      onChange=${(e) => onChange({ w: num(e.target.value) })} />
    <input class="input sm num" inputmode="numeric" value=${set.reps ?? ''} placeholder=${set.tReps ?? 'reps'}
      aria-label=${`Set ${i + 1} reps`} onFocus=${(e) => e.target.select()}
      onChange=${(e) => onChange({ reps: num(e.target.value) })} />
    <select class="input sm" style="padding:4px" value=${set.rir ?? ''} aria-label=${`Set ${i + 1} reps in reserve`}
      onChange=${(e) => onChange({ rir: e.target.value === '' ? null : Number(e.target.value) })}>
      <option value="">–</option>${[0, 1, 2, 3, 4, 5].map((r) => html`<option value=${r}>${r}</option>`)}
    </select>
    <button class=${`check ${set.done ? 'on' : ''}`} aria-pressed=${set.done} aria-label=${`Mark set ${i + 1} done`} onClick=${onToggle}>✓</button>
  </div>`;
}

export function Workout() {
  const s = useStore();
  const meso = activeMeso(s);
  const ns = meso ? nextSession(meso) : null;
  const key = ns ? sessionKey(ns.week, ns.day) : null;
  const session = key ? meso.sessions[key] : null;
  const [info, setInfo] = useState(null);
  const [swap, setSwap] = useState(null);
  const [warm, setWarm] = useState({});
  const [summary, setSummary] = useState(null);

  useEffect(() => {
    if (key && !session && !summary) {
      update((st) => { const m = activeMeso(st); m.sessions[key] = createSession(st, m, ns.week, ns.day); });
    }
  }, [key, !!session, !!summary]);

  if (summary) {
    return html`<div class="screen"><${Header} title="Nice work" />
      <${Summary} session=${summary.session} meso=${summary.meso} onClose=${() => { setSummary(null); go('/train'); }} /></div>`;
  }
  if (!meso || !ns) {
    return html`<div class="screen"><${Header} backTo="/train" title="Workout" />
      <p class="muted">No workout scheduled. ${!meso ? 'Build a mesocycle first.' : 'This mesocycle is complete.'}</p>
      <button class="btn primary" onClick=${() => go(meso ? '/train' : '/train/build')}>Go</button></div>`;
  }
  if (!session) return html`<div class="screen"><p class="muted">Loading…</p></div>`;

  const mutate = (fn) => update((st) => fn(activeMeso(st).sessions[key]));
  const day = meso.days[ns.day];
  const muscles = [...new Set(session.exercises.map((e) => e.muscle))];
  const lastIdxOf = (m) => session.exercises.map((e) => e.muscle).lastIndexOf(m);
  const firstIdxOf = (m) => session.exercises.findIndex((e) => e.muscle === m);
  const muscleDone = (m) => session.exercises.filter((e) => e.muscle === m).every((e) => e.sets.length && e.sets.every((x) => x.done));

  const toggle = (ei, si) => {
    unlockAudio();
    const ex = session.exercises[ei];
    const st0 = ex.sets[si];
    if (!st0.done) {
      if (st0.w == null && getExercise(s, ex.exerciseId)?.equip !== 'bodyweight') { toast('Enter the weight first'); return; }
      haptic();
    }
    mutate((x) => {
      const e = x.exercises[ei];
      const st = e.sets[si];
      if (st.done) { st.done = false; return; }
      if (st.reps == null) st.reps = st.tReps;
      if (st.w == null) st.w = 0;
      if (!st.reps) return;
      st.done = true;
      adjustRemaining(s, e, si, x.rir);
      const exDef = getExercise(s, e.exerciseId);
      const rest = exDef?.compound ? s.training.settings.restCompound : s.training.settings.restIsolation;
      const anyLeft = x.exercises.some((ee) => ee.sets.some((ss) => !ss.done));
      x.restEnd = anyLeft ? Date.now() + rest * 1000 : null;
    });
  };
  const changeSet = (ei, si, patch) => mutate((x) => { Object.assign(x.exercises[ei].sets[si], patch); });

  const finish = () => {
    const missing = session.isDeload ? [] : muscles.filter((m) => {
      const f = session.feedback[m];
      return !f?.pump || !f?.workload;
    });
    const undone = session.exercises.some((e) => e.sets.some((x) => !x.done));
    if (undone && !confirm('Some sets are not checked off. Finish anyway? Unchecked sets are ignored.')) return;
    if (missing.length && !confirm(`No feedback for ${missing.map((m) => MUSCLES[m].label).join(', ')}. Their sets will stay the same next week. Finish anyway?`)) return;
    let snap = null;
    update((st) => {
      const m = activeMeso(st);
      const sess = m.sessions[key];
      sess.exercises.forEach((e) => { e.sets = e.sets.filter((x) => x.done); });
      sess.restEnd = null;
      finishSession(st, m, sess);
      if (!m.startDate) m.startDate = sess.date;
      snap = { session: JSON.parse(JSON.stringify(sess)), meso: JSON.parse(JSON.stringify(m)) };
    });
    saveNow();
    haptic();
    setSummary(snap);
  };

  const discard = () => {
    if (!confirm('Discard this workout? Logged sets will be lost.')) return;
    update((st) => { delete activeMeso(st).sessions[key]; });
    go('/train');
  };

  return html`<div class="screen with-timer">
    <${Header} backTo="/train" title=${day.name}
      sub=${session.isDeload ? 'Deload: easy sets, recover' : `Week ${ns.week} · stop each set at ${session.rir} rep${session.rir === 1 ? '' : 's'} in reserve`} />
    ${session.isDeload && html`<div class="notice small">Deload week: half the sets at lighter weights, nowhere near failure. No feedback needed. This is where fatigue drops and growth shows up.</div>`}

    ${session.exercises.map((e, ei) => {
      const ex = getExercise(s, e.exerciseId);
      const m = e.muscle;
      const askSoreness = !session.isDeload && ei === firstIdxOf(m) && trainedBefore(meso, session, m);
      const showFeedback = !session.isDeload && ei === lastIdxOf(m) && muscleDone(m);
      const W = e.sets.find((x) => !x.done)?.w ?? e.sets[0]?.w;
      const plates = ex?.equip === 'barbell' && W ? platesPerSide(s, W) : null;
      const exsOfM = session.exercises.filter((x) => x.muscle === m);
      return html`<div class="card ex-card">
        ${askSoreness && html`<div class="feedback" style="margin:0 0 12px">
          <div class="q">How did your ${MUSCLES[m].label.toLowerCase()} recover since you last trained ${['chest', 'back', 'abs'].includes(m) ? 'it' : 'them'}?</div>
          <${Chips} small options=${SORENESS} value=${session.soreness[m]} onChange=${(v) => mutate((x) => { x.soreness[m] = v; })} />
        </div>`}
        <div class="row">
          <div class="grow" style="min-width:0">
            <div class="tiny muted">${groupLabel(m)}</div>
            <div class="ex-name">${ex?.name}</div>
          </div>
          <button class="icon-btn" aria-label="Technique and history" onClick=${() => setInfo(e.exerciseId)}>ⓘ</button>
          <button class="icon-btn" aria-label="Swap exercise" onClick=${() => setSwap(ei)}>⇄</button>
        </div>
        <div class="row wrap mt8" style="gap:4px">${ex && html`<${RegionTags} ex=${ex} />`}</div>
        ${ex?.cue && html`<div class="small muted mt8">Cue: ${ex.cue}</div>`}
        ${s.training.exerciseNotes[e.exerciseId] && html`<div class="small mt8">📝 ${s.training.exerciseNotes[e.exerciseId]}</div>`}
        ${e.note && html`<div class="small mt8" style="color:#84b9f3">${e.note}</div>`}
        ${plates && html`<div class="small muted mt8">Plates per side for ${fmt(W)}: ${plates.plates.length ? plates.plates.join(' + ') : 'empty bar'}${plates.leftover ? ` (+${plates.leftover} lb unmatched)` : ''}</div>`}
        <div class="row mt8" style="gap:6px">
          <button class="btn small" onClick=${() => setWarm({ ...warm, [ei]: !warm[ei] })}>${warm[ei] ? 'Hide' : 'Warm-up'}</button>
        </div>
        ${warm[ei] && html`<div class="feedback">
          ${W ? html`<div class="small">${warmups(s, ex, W).map((w) => {
            const p = ex.equip === 'barbell' ? platesPerSide(s, w.w) : null;
            return html`<div class="row between" style="padding:3px 0"><span class="num">${fmt(w.w)} lb × ${w.reps}</span>
              <span class="muted tiny">${p ? (p.plates.length ? `${p.plates.join('+')} /side` : 'bar') : ''}</span></div>`;
          })}</div><div class="tiny muted mt8">Warm-ups are easy and don't count. Usually only needed for your first exercise or two per muscle.</div>`
            : html`<div class="small muted">Enter a working weight to see warm-up sets.</div>`}
        </div>`}
        <div class="set-grid head"><div>Set</div><div>Target</div><div>${ex?.equip === 'bodyweight' ? '+lb' : 'lb'}</div><div>Reps</div><div>RIR</div><div></div></div>
        ${e.sets.map((st, si) => html`<${SetRow} ex=${ex} set=${st} i=${si} isBodyweight=${ex?.equip === 'bodyweight'}
          onChange=${(p) => changeSet(ei, si, p)} onToggle=${() => toggle(ei, si)} />`)}
        <div class="row mt8" style="gap:6px">
          <button class="btn small" onClick=${() => mutate((x) => {
            const sets = x.exercises[ei].sets;
            const last = sets[sets.length - 1];
            sets.push({ tW: last?.tW ?? last?.w ?? null, tReps: last?.tReps ?? null, w: last?.w ?? null, reps: null, rir: null, done: false });
          })}>+ Set</button>
          ${e.sets.length > 1 && !e.sets[e.sets.length - 1].done && html`<button class="btn small" onClick=${() => mutate((x) => { x.exercises[ei].sets.pop(); })}>− Set</button>`}
        </div>
        ${showFeedback && html`<div class="feedback">
          <div class="q">${MUSCLES[m].label} pump?</div>
          <${Chips} small options=${PUMP} value=${session.feedback[m]?.pump} onChange=${(v) => mutate((x) => { x.feedback[m] = { ...(x.feedback[m] || {}), pump: v }; })} />
          <div class="q">How hard was that ${MUSCLES[m].label.toLowerCase()} workload?</div>
          <${Chips} small options=${WORKLOAD} value=${session.feedback[m]?.workload} onChange=${(v) => mutate((x) => { x.feedback[m] = { ...(x.feedback[m] || {}), workload: v }; })} />
          ${exsOfM.map((xe) => html`<div class="q">Joint pain on ${getExercise(s, xe.exerciseId)?.name}?</div>
            <${Chips} small options=${JOINT} value=${session.jointPain[xe.slotId] || 'none'} onChange=${(v) => mutate((x) => { x.jointPain[xe.slotId] = v || 'none'; })} />`)}
        </div>`}
      </div>`;
    })}

    <button class="btn primary block mt16" onClick=${finish}>Finish workout</button>
    <button class="btn ghost block mt8" style="color:var(--bad)" onClick=${discard}>Discard workout</button>

    <${RestTimer} session=${session} mutate=${mutate} />
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
    ${swap != null && html`<${ExercisePicker} muscle=${session.exercises[swap].muscle} currentId=${session.exercises[swap].exerciseId}
      title="Swap exercise" onClose=${() => setSwap(null)}
      onPick=${(newEx) => {
        const forever = confirm('Use this exercise for the rest of the mesocycle too? (Cancel = just today)');
        update((st) => {
          const m = activeMeso(st);
          const sess = m.sessions[key];
          const e = sess.exercises[swap];
          const slot = m.days[ns.day].slots.find((x) => x.id === e.slotId);
          const tmpSlot = { ...(slot || {}), id: e.slotId, exerciseId: newEx.id, muscle: newEx.muscle, repMin: newEx.repMin, repMax: newEx.repMax };
          const t = computeTargets(st, m, ns.week, tmpSlot, e.sets.length);
          e.exerciseId = newEx.id;
          e.note = t.note;
          e.sets = t.sets.map((x) => ({ tW: x.w, tReps: x.reps, w: x.w, reps: null, rir: null, done: false }));
          if (forever && slot) { slot.exerciseId = newEx.id; slot.repMin = newEx.repMin; slot.repMax = newEx.repMax; }
        });
        setSwap(null);
      }} />`}
  </div>`;
}


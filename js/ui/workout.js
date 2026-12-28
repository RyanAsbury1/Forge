import {
  html, useState, useEffect, useRef, fmt, fmtTime, fmtCompact, num, haptic, cls,
} from '../lib.js';
import { update, useStore, saveNow, getState } from '../store.js';
import { MUSCLES, getExercise, groupLabel } from '../training/library.js';
import {
  nextSession, sessionKey, createSession, computeTargets, adjustRemaining, finishSession,
  trainedBefore, warmups, platesPerSide, SORENESS, PUMP, WORKLOAD, JOINT, deloadWeek, lastPerformance,
} from '../training/engine.js';
import {
  ghostFor, compareSet, motivation, workoutNote,
} from '../motivation.js';
import { recoveryFor } from '../health.js';
import {
  Header, Chips, Icon, Glyph, Rings, go, toast,
} from './components.js';
import { CoachArt, BodyMap } from './art.js';
import { ExerciseInfoSheet, ExercisePicker, RegionTags } from './exercise.js';
import { activeMeso } from './train.js';
import { questGlyph } from './today.js';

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
  const total = session.restTotal || 120;
  const done = left <= 0;
  return html`<div class=${cls('timer-pill', done && 'done')} role="timer" aria-live="polite">
    <${Rings} size=${52} stroke=${4} rings=${[{ pct: done ? 1 : left / total, color: done ? '#032b1c' : 'grad', track: done ? 'rgba(0,0,0,.15)' : undefined }]}>
      <${Icon} name=${done ? 'bolt' : 'clock'} /><//>
    <div class="grow" style="min-width:0">
      <div class="time">${done ? 'Go' : fmtTime(left)}</div>
      <div class="lbl">${done ? 'Next set' : 'Resting'}</div>
    </div>
    <button class="btn small" onClick=${() => mutate((x) => { x.restEnd = (x.restEnd || Date.now()) - 15000; })} aria-label="15 seconds less">−15</button>
    <button class="btn small" onClick=${() => mutate((x) => { x.restEnd = Math.max(Date.now(), x.restEnd || 0) + 15000; x.restTotal = (x.restTotal || 120) + 15; })} aria-label="15 seconds more">+15</button>
    <button class="icon-btn" aria-label="Stop rest timer" onClick=${() => mutate((x) => { x.restEnd = null; })}><${Icon} name="close" /></button>
  </div>`;
}

// Active time: wall time since start, minus time spent paused.
export const activeMs = (sess, now = Date.now()) => Math.max(0, now - sess.startedAt - (sess.pausedTotal || 0) - (sess.pausedAt ? now - sess.pausedAt : 0));
function Clock({ session }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const sec = Math.floor(activeMs(session, now) / 1000);
  const p2 = (n) => String(n).padStart(2, '0');
  return html`<div class=${cls('clock num', session.pausedAt && 'paused')} role="timer" aria-label="Workout time">
    ${p2(Math.floor(sec / 3600))}:${p2(Math.floor((sec % 3600) / 60))}:${p2(sec % 60)}</div>`;
}

// You vs. your last time on these lifts, by total volume.
function RaceCard({ ghost, beats, matched }) {
  const ahead = ghost.now >= ghost.total && ghost.now > 0;
  const span = Math.max(ghost.total * 1.15, ghost.now, 1);
  const gap = ghost.total - ghost.now;
  return html`<div class=${cls('card race', ahead && 'ahead')}>
    <div class="row between"><div class="overline">Race your last time</div>
      <span class=${cls('tag', ahead ? 'good' : '')}>${ahead ? 'Ahead' : `${Math.round((ghost.now / Math.max(1, ghost.total)) * 100)}%`}</span></div>
    <div class="row between mt8" style="align-items:baseline">
      <div class="mid-num">${fmtCompact(ghost.now)}<span class="unit">lb</span></div>
      <div class="small muted num">${ahead ? `+${fmtCompact(ghost.now - ghost.total)} lb past last time` : `${fmtCompact(gap)} lb to catch it`}</div>
    </div>
    <div class="race-track" role="img" aria-label=${`You: ${fmt(ghost.now)} lb. Last time: ${fmt(ghost.total)} lb.`}>
      <div class="you" style=${`width:${(ghost.now / span) * 100}%`}></div>
      <div class="ghost-mark" style=${`left:${(ghost.total / span) * 100}%`}></div>
    </div>
    <div class="tiny muted">${beats || matched ? `${beats} set${beats === 1 ? '' : 's'} beaten · ${matched} matched so far` : 'Beat a set from last time and it lights up gold.'}</div>
  </div>`;
}

const fmtW = (n) => String(Math.round((n || 0) * 10) / 10);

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

// Full-screen wrap-up: the coach's read on it, you vs. last time, quests it moved, your streak,
// and what changes next week.
function Summary({ session, meso, before, after, ghost, onClose }) {
  const s = useStore();
  const id = `${meso.id}:${session.key}`;
  const an = after.sessionById[id];
  const mins = Math.round(activeMs(session, session.finishedAt) / 60000);
  const sets = session.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);
  const nextIsDeload = session.week + 1 >= deloadWeek(meso);
  const prs = (an?.exs || []).filter((x) => x.result === 'pr');
  const beaten = (an?.exs || []).filter((x) => x.result === 'beat');
  const note = workoutNote(getState(), id);
  const vol = an?.volume || 0;
  const all = (m) => [...m.daily, ...m.weekly.core, ...m.weekly.bonus, ...m.monthly];
  const prev = Object.fromEntries(all(before).map((q) => [`${q.kind}:${q.id}`, q]));
  const moved = all(after).filter((q) => { const b = prev[`${q.kind}:${q.id}`]; return b && (q.value > b.value || (q.done && !b.done)); });
  const ws = after.streaks.workouts;
  return html`<div>
    <div class="summary-hero">
      <div class="done-ic pop-in"><${Icon} name="check" /></div>
      <h1>Workout Complete</h1>
      <div class="muted mt8">${meso.days[session.day].name} · ${mins} min · ${sets} sets</div>
    </div>

    ${note && html`<div class="card coach-card mt16">
      <span class="avatar"><${CoachArt} size=${70} /></span>
      <div class="grow"><div class="ttl">Coach Note</div><div class="txt">${note}</div></div>
    </div>`}

    ${!session.isDeload && ghost?.any && html`<div class="card">
      <div class="card-title"><h3>You vs. last time</h3><span class=${cls('tag', vol >= ghost.total ? 'good' : '')}>${vol >= ghost.total ? 'You won' : `${Math.round((vol / Math.max(1, ghost.total)) * 100)}% of last time`}</span></div>
      <div class="grid3">
        <div><div class="mid-num">${beaten.length + prs.length}</div><div class="tiny muted">lifts beaten</div></div>
        <div><div class="mid-num">${prs.length}</div><div class="tiny muted">records</div></div>
        <div><div class="mid-num">${vol >= ghost.total ? '+' : '−'}${fmtCompact(Math.abs(vol - ghost.total))}</div><div class="tiny muted">lb volume</div></div>
      </div>
      ${prs.length > 0 && html`<div class="mt12">${prs.map((x) => html`<div class="row" style="padding:6px 0">
        <span class="fi" style="width:24px;height:24px"><${Glyph} name="trophy" color="var(--gold)" /></span>
        <span class="grow">${getExercise(s, x.exerciseId)?.name}</span><span class="num small">${fmt(x.top.w)} × ${x.top.reps}</span></div>`)}</div>`}
    </div>`}

    ${moved.length > 0 && html`<div class="card q-card">
      <div class="card-title" style="margin:12px 0 4px"><h3>Quests</h3></div>
      ${moved.map((q) => html`<div class="q-item">
        <span class="fi" style="width:26px;height:26px"><${Glyph} name=${questGlyph(q.icon)} color=${q.done ? 'var(--good)' : '#8f78ff'} /></span>
        <div class="grow"><div class="qt" style="font-size:15.5px">${q.title}</div>
          <div class="qp">${q.done ? 'Complete' : `${fmt(Math.min(q.value, q.goal))} / ${fmt(q.goal)}`}</div></div>
        ${q.done && html`<span class="qbox on"><${Icon} name="check" /></span>`}
      </div>`)}
    </div>`}

    <div class="card row">
      <span class="fi" style="width:34px;height:34px"><${Glyph} name="dumbbell" color="#9a7bff" /></span>
      <div class="grow"><b>${fmt(ws.cur)}-workout streak</b><div class="tiny muted mt4">${after.week.covered
        ? `${after.week.done} of ${after.week.target} this week${after.week.done >= after.week.target ? ': week complete' : ''}. Rest days never break it.`
        : 'Rest days never break it.'}</div></div>
      <div class="shield-row" aria-label=${`${after.shields} streak shields`}>${[0, 1, 2].map((i) => html`<span class=${cls('fi', i >= after.shields && 'none')} style="width:20px;height:20px"><${Glyph} name="shield" color="#4aa3ff" /></span>`)}</div>
    </div>

    ${!session.isDeload && html`<div class="section-label">Next week's ${meso.days[session.day].name}</div>
      ${nextIsDeload ? html`<p class="small muted">Next week is your deload: half the sets, lighter weights.</p>`
        : html`<div class="list">${Object.entries(session.adjustments || {}).map(([m, d]) => html`<div class="list-item">
          <div class="grow"><b>${MUSCLES[m].label}</b><div class="tiny muted mt4">${reasonText(session.reasons?.[m]) || 'No feedback given'}</div></div>
          <span class=${`tag ${d > 0 ? 'good' : d < 0 ? 'warn' : ''}`}>${d > 0 ? `+${d} set${d > 1 ? 's' : ''}` : d < 0 ? `${d} set` : 'Same sets'}</span>
        </div>`)}</div>`}`}
    ${meso.deloadSuggested && html`<div class="notice warn small">Several signs of accumulated fatigue. Check the Train tab: a deload may be due.</div>`}
    <button class="btn primary block xl mt16" onClick=${onClose}>Done</button>
  </div>`;
}

function SetRow({ set, i, last, onChange, onToggle, isBodyweight }) {
  const cmp = set.done && last ? compareSet(set, last) : null;
  return html`<div class=${cls('set-grid set-row', set.done && 'done', cmp?.kind === 'beat' && 'beat')}>
    <div class="setno">${cmp?.kind === 'beat' ? html`<${Icon} name="star" filled />` : i + 1}</div>
    <div class="target num">${set.tReps != null ? html`${set.tW != null ? `${fmtW(set.tW)} × ` : ''}${set.tReps}` : '–'}
      ${cmp ? html`<small class=${cmp.kind}>${cmp.label}</small>`
        : last ? html`<small>last ${fmtW(last.w)}×${last.reps}</small>` : null}</div>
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
    <button class=${`check ${set.done ? 'on' : ''}`} aria-pressed=${set.done} aria-label=${`Mark set ${i + 1} done`} onClick=${onToggle}><${Icon} name="check" /></button>
  </div>`;
}

// Keep the screen on while you train (Android Chrome, and iPhone on recent iOS).
function useWakeLock(active) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return undefined;
    let lock = null;
    let dead = false;
    const get = async () => {
      if (dead || document.visibilityState !== 'visible') return;
      try { lock = await navigator.wakeLock.request('screen'); } catch { /* not allowed */ }
    };
    get();
    document.addEventListener('visibilitychange', get);
    return () => { dead = true; document.removeEventListener('visibilitychange', get); lock?.release().catch(() => {}); };
  }, [active]);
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
  useWakeLock(!!session && !summary);

  useEffect(() => {
    if (key && !session && !summary) {
      update((st) => { const m = activeMeso(st); m.sessions[key] = createSession(st, m, ns.week, ns.day); });
    }
  }, [key, !!session, !!summary]);

  if (summary) {
    return html`<div class="screen bare">
      <${Summary} ...${summary} onClose=${() => { setSummary(null); go('/today'); }} /></div>`;
  }
  if (!meso || !ns) {
    return html`<div class="screen"><${Header} backTo="/train" title="Workout" />
      <div class="card"><h2>No workout scheduled</h2><p class="small muted mt8">${!meso ? 'Build a mesocycle first.' : 'This mesocycle is complete.'}</p>
      <button class="btn primary block mt12" onClick=${() => go(meso ? '/train' : '/train/build')}>${meso ? 'Go to Train' : 'Build a Routine'}</button></div></div>`;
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
      x.restTotal = rest;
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
    const before = motivation(getState());
    const raceGhost = ghost;
    update((st) => {
      const m = activeMeso(st);
      const sess = m.sessions[key];
      sess.exercises.forEach((e) => { e.sets = e.sets.filter((x) => x.done); });
      sess.restEnd = null;
      if (sess.pausedAt) { sess.pausedTotal = (sess.pausedTotal || 0) + (Date.now() - sess.pausedAt); sess.pausedAt = null; }
      finishSession(st, m, sess);
      if (!m.startDate) m.startDate = sess.date;
      snap = { session: JSON.parse(JSON.stringify(sess)), meso: JSON.parse(JSON.stringify(m)) };
    });
    saveNow();
    haptic();
    setSummary({ ...snap, before, after: motivation(getState()), ghost: raceGhost });
  };

  const discard = () => {
    if (!confirm('Discard this workout? Logged sets will be lost.')) return;
    update((st) => { delete activeMeso(st).sessions[key]; });
    go('/train');
  };

  const ghost = session.isDeload ? null : ghostFor(s, session, lastPerformance);
  let beats = 0;
  let matched = 0;
  for (const e of session.exercises) {
    const lp = ghost?.per[e.exerciseId];
    if (!lp) continue;
    e.sets.forEach((x, si) => {
      const c = compareSet(x, lp.sets[si]);
      if (c?.kind === 'beat') beats += 1;
      if (c?.kind === 'match') matched += 1;
    });
  }
  const allSets = session.exercises.reduce((a, e) => a + e.sets.length, 0);
  const doneSets = session.exercises.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0);

  const pause = () => {
    haptic();
    mutate((x) => {
      if (x.pausedAt) { x.pausedTotal = (x.pausedTotal || 0) + (Date.now() - x.pausedAt); x.pausedAt = null; } else { x.pausedAt = Date.now(); x.restEnd = null; }
    });
  };
  const rec = recoveryFor(s);
  return html`<div class="screen with-timer">
    <div class="wk-head">
      <div class="bar-row">
        <button class="nav-back" onClick=${() => go('/train')} aria-label="Back to Train"><${Icon} name="left" /></button>
        <${Clock} session=${session} />
        <button class="pause" onClick=${pause} aria-label=${session.pausedAt ? 'Resume workout timer' : 'Pause workout timer'}><${Icon} name=${session.pausedAt ? 'play' : 'pause'} filled=${!!session.pausedAt} /></button>
      </div>
      <div class="blue-bar" role="progressbar" aria-valuenow=${doneSets} aria-valuemax=${allSets}><i style=${`width:${allSets ? (doneSets / allSets) * 100 : 0}%`}></i></div>
      <div class="sub">${doneSets} / ${allSets} Sets • ${session.isDeload ? 'Deload' : `${session.rir} RIR`}<span class="dim"> · ${day.name}</span></div>
    </div>
    ${session.pausedAt && html`<div class="notice small">Paused. The clock is stopped; tap ▶ to keep going.</div>`}
    ${rec && rec.status !== 'good' && !session.isDeload && html`<div class="notice-amber"><span class="ic"><${Glyph} name="warning" /></span>
      <div><b>Recovery Notice</b><div class="txt">${rec.status === 'low' ? 'Consider resting longer between sets, or stop a rep or two shy of your targets today.' : 'Consider resting longer between sets.'} ${rec.flags.map((f) => f.text).join(' ')}</div></div></div>`}
    ${!session.isDeload && html`<p class="page-intro">Stop each set with about ${session.rir} rep${session.rir === 1 ? '' : 's'} left in the tank.</p>`}
    ${ghost?.any && html`<${RaceCard} ghost=${ghost} beats=${beats} matched=${matched} />`}
    ${session.isDeload && html`<div class="notice small">Deload week: half the sets at lighter weights, nowhere near failure. No feedback needed. This is where fatigue drops and growth shows up.</div>`}

    ${session.exercises.map((e, ei) => {
      const ex = getExercise(s, e.exerciseId);
      const m = e.muscle;
      const askSoreness = !session.isDeload && ei === firstIdxOf(m) && trainedBefore(meso, session, m);
      const showFeedback = !session.isDeload && ei === lastIdxOf(m) && muscleDone(m);
      const W = e.sets.find((x) => !x.done)?.w ?? e.sets[0]?.w;
      const plates = ex?.equip === 'barbell' && W ? platesPerSide(s, W) : null;
      const exsOfM = session.exercises.filter((x) => x.muscle === m);
      const lp = ghost?.per[e.exerciseId];
      const complete = e.sets.length > 0 && e.sets.every((x) => x.done);
      return html`<div class=${cls('card ex-card', complete && 'complete')}>
        ${askSoreness && html`<div class="feedback" style="margin:0 0 12px">
          <div class="q">How did your ${MUSCLES[m].label.toLowerCase()} recover since you last trained ${['chest', 'back', 'abs'].includes(m) ? 'it' : 'them'}?</div>
          <${Chips} small options=${SORENESS} value=${session.soreness[m]} onChange=${(v) => mutate((x) => { x.soreness[m] = v; })} />
        </div>`}
        <div class="ex-head">
          <${BodyMap} muscles=${[m]} height=${54} />
          <div class="grow" style="min-width:0">
            <div class="ex-idx">${ei + 1} of ${session.exercises.length} · ${groupLabel(m)}</div>
            <div class="ex-name">${ex?.name}</div>
          </div>
          <button class="icon-btn" aria-label="Technique and history" onClick=${() => setInfo(e.exerciseId)}><${Icon} name="info" /></button>
          <button class="icon-btn" aria-label="Swap exercise" onClick=${() => setSwap(ei)}><${Icon} name="swap" /></button>
        </div>
        <div class="ex-meta">${ex && html`<${RegionTags} ex=${ex} />`}</div>
        ${lp && html`<div class="last-time"><${Icon} name="ghost" /><span>Last time: ${lp.sets.map((x) => `${fmtW(x.w)}×${x.reps}`).join(', ')}</span></div>`}
        ${ex?.cue && html`<div class="cue"><b>Cue</b> · ${ex.cue}</div>`}
        ${s.training.exerciseNotes[e.exerciseId] && html`<div class="ex-note"><${Icon} name="note" /><span>${s.training.exerciseNotes[e.exerciseId]}</span></div>`}
        ${e.note && html`<div class="small mt8" style="color:var(--info)">${e.note}</div>`}
        ${plates && html`<div class="small muted mt8">Plates per side for ${fmt(W)}: ${plates.plates.length ? plates.plates.join(' + ') : 'empty bar'}${plates.leftover ? ` (+${plates.leftover} lb unmatched)` : ''}</div>`}
        <div class="row mt12" style="gap:6px">
          <button class="btn small" onClick=${() => setWarm({ ...warm, [ei]: !warm[ei] })}><${Icon} name="flame" />${warm[ei] ? 'Hide warm-up' : 'Warm-up'}</button>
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
        ${e.sets.map((st, si) => html`<${SetRow} set=${st} i=${si} last=${lp?.sets[si]} isBodyweight=${ex?.equip === 'bodyweight'}
          onChange=${(p) => changeSet(ei, si, p)} onToggle=${() => toggle(ei, si)} />`)}
        <div class="row mt8" style="gap:6px">
          <button class="btn small" onClick=${() => mutate((x) => {
            const sets = x.exercises[ei].sets;
            const last = sets[sets.length - 1];
            sets.push({ tW: last?.tW ?? last?.w ?? null, tReps: last?.tReps ?? null, w: last?.w ?? null, reps: null, rir: null, done: false });
          })}><${Icon} name="plus" />Set</button>
          ${e.sets.length > 1 && !e.sets[e.sets.length - 1].done && html`<button class="btn small" onClick=${() => mutate((x) => { x.exercises[ei].sets.pop(); })}>Remove set</button>`}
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

    <button class="btn primary block xl mt16" onClick=${finish}>Finish Workout <${Icon} name="arrow" /></button>
    <button class="btn ghost block mt8" style="color:var(--bad)" onClick=${discard}>Discard Workout</button>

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


// Training engine: mesocycle builder, set progression from feedback, load/rep targets.
//
// Principles (after Renaissance Periodization / Dr. Mike Israetel):
// - Train in mesocycles: effort rises weekly (3 reps in reserve down toward 0), then deload.
// - Start each muscle near its minimum effective volume (MEV) and add sets only when
//   recovery, pump and workload say you can, never past maximum recoverable volume (MRV).
// - Progress load or reps weekly at the target RIR; stretch-focused, high-SFR exercises.
import {
  MUSCLES, MUSCLE_ORDER, landmarks, getExercise, allExercises, GROUP, findArea,
} from './library.js';
import { clamp, round, today, uid } from '../lib.js';
import { latestTrend } from '../nutrition/algo.js';

export const PRIORITIES = {
  focus: { label: 'Focus', hint: 'Grow it first: more starting sets, trained early in the session' },
  grow: { label: 'Grow', hint: 'Starts at minimum effective volume, adds sets as recovery allows' },
  maintain: { label: 'Maintain', hint: 'Low maintenance volume, no set increases' },
  skip: { label: 'Skip', hint: 'No direct sets (it may still get indirect work)' },
};

export const DEFAULT_PRIORITIES = {
  chest: 'grow', back: 'grow', traps: 'maintain', front_delts: 'skip', side_delts: 'grow',
  rear_delts: 'grow', biceps: 'grow', triceps: 'grow', quads: 'grow', hamstrings: 'grow',
  glutes: 'maintain', calves: 'maintain', abs: 'maintain', forearms: 'skip',
};

// ---- Building a plan around what you want to prioritize ----
// focus: { groupId: [areaKey, ...] }, e.g. { chest: ['chest.upper'], shoulders: ['side_delts', 'rear_delts'] }.
// others: what every non-priority muscle does: 'grow' (balanced) or 'maintain' (all recovery to the priorities).
// overrides / emphasisOverrides: per-muscle choices from the fine-tune list, applied last.
export function defaultFocusAreas(gid) {
  if (gid === 'shoulders') return ['side_delts', 'rear_delts'];
  if (gid === 'back') return ['back.lats', 'back.upper'];
  return GROUP[gid].areas.map((a) => a.key);
}
export function planFromFocus({ focus = {}, others = 'grow', overrides = {}, emphasisOverrides = {} } = {}) {
  const priorities = {};
  for (const m of MUSCLE_ORDER) {
    const d = DEFAULT_PRIORITIES[m] || 'skip';
    priorities[m] = others === 'maintain' && d === 'grow' ? 'maintain' : d;
  }
  const emphasis = {};
  const picked = {};
  for (const keys of Object.values(focus)) {
    for (const k of keys || []) {
      const a = findArea(k);
      if (!a) continue;
      priorities[a.muscle] = 'focus';
      picked[a.muscle] = picked[a.muscle] || new Set();
      if (a.region) picked[a.muscle].add(a.region);
    }
  }
  for (const [m, regions] of Object.entries(picked)) {
    const all = Object.keys(MUSCLES[m].regions);
    if (regions.size && regions.size < all.length) emphasis[m] = [...regions];
  }
  Object.assign(priorities, overrides);
  for (const [m, r] of Object.entries(emphasisOverrides)) {
    if (r?.length) emphasis[m] = r; else delete emphasis[m];
  }
  return { priorities, emphasis };
}

const UPPER = ['chest', 'back', 'side_delts', 'rear_delts', 'front_delts', 'triceps', 'biceps', 'traps', 'forearms'];
const LOWER = ['quads', 'hamstrings', 'glutes', 'calves', 'abs'];
const PUSH = ['chest', 'front_delts', 'side_delts', 'triceps'];
const PULL = ['back', 'rear_delts', 'biceps', 'traps', 'forearms'];
const LEGS = LOWER;
const FULL = MUSCLE_ORDER;

export const SPLITS = {
  fb2: { label: 'Full body ×2', days: [['Full Body A', FULL], ['Full Body B', FULL]] },
  fb3: { label: 'Full body ×3', days: [['Full Body A', FULL], ['Full Body B', FULL], ['Full Body C', FULL]] },
  ul4: { label: 'Upper / Lower', days: [['Upper A', UPPER], ['Lower A', LOWER], ['Upper B', UPPER], ['Lower B', LOWER]] },
  fb4: { label: 'Full body ×4', days: [['Full Body A', FULL], ['Full Body B', FULL], ['Full Body C', FULL], ['Full Body D', FULL]] },
  ulppl5: { label: 'Upper / Lower / Push / Pull / Legs', days: [['Upper', UPPER], ['Lower', LOWER], ['Push', PUSH], ['Pull', PULL], ['Legs', LEGS]] },
  ul5: { label: 'Upper / Lower + Upper', days: [['Upper A', UPPER], ['Lower A', LOWER], ['Upper B', UPPER], ['Lower B', LOWER], ['Upper C', UPPER]] },
  ppl6: { label: 'Push / Pull / Legs ×2', days: [['Push A', PUSH], ['Pull A', PULL], ['Legs A', LEGS], ['Push B', PUSH], ['Pull B', PULL], ['Legs B', LEGS]] },
  ul6: { label: 'Upper / Lower ×3', days: [['Upper A', UPPER], ['Lower A', LOWER], ['Upper B', UPPER], ['Lower B', LOWER], ['Upper C', UPPER], ['Lower C', LOWER]] },
};
export const SPLITS_FOR_DAYS = {
  2: ['fb2'], 3: ['fb3'], 4: ['ul4', 'fb4'], 5: ['ulppl5', 'ul5'], 6: ['ppl6', 'ul6'],
};

// Order muscles are trained within a day (bigger, more systemic first).
// Small muscles that recover fast and don't interfere with a day's main lifts may go on any day
// (arms or delts on a lower day, say), which keeps sessions balanced. Their usual day is preferred.
const FLEX = new Set(['side_delts', 'rear_delts', 'triceps', 'biceps', 'traps', 'calves', 'abs', 'forearms']);
const OFF_DAY_PENALTY = 4;

// Builds every split for this many days and compares them: the recommended one has the fewest
// sessions that run over your time, then the lightest longest day (ties go to the listed order).
export function compareSplits(state, { daysPerWeek, sessionMinutes = 60, priorities, emphasis = {} }) {
  const capacity = Math.round(sessionMinutes / 3);
  const focus = Object.keys(priorities).filter((m) => priorities[m] === 'focus');
  const rows = (SPLITS_FOR_DAYS[daysPerWeek] || []).map((key, order) => {
    const m = buildMesocycle(state, { daysPerWeek, splitKey: key, weeks: 4, sessionMinutes, priorities, emphasis });
    const loads = m.days.map((d) => d.slots.reduce((a, x) => a + x.sets, 0));
    const freq = Object.fromEntries(focus.map((mu) => [mu, m.days.filter((d) => d.slots.some((x) => x.muscle === mu)).length]));
    const minFreq = focus.length ? Math.min(...Object.values(freq)) : 2;
    return { key, order, loads, maxLoad: Math.max(...loads), over: loads.filter((l) => l > capacity).length, freq, minFreq, capacity };
  });
  const score = (r) => [-Math.min(r.minFreq, 2), r.over, r.maxLoad, r.order];
  const best = [...rows].sort((a, b) => {
    const sa = score(a); const sb = score(b);
    for (let i = 0; i < sa.length; i += 1) if (sa[i] !== sb[i]) return sa[i] - sb[i];
    return 0;
  })[0];
  return { rows, best: best?.key };
}

const SIZE_ORDER = ['quads', 'chest', 'back', 'hamstrings', 'glutes', 'side_delts', 'front_delts',
  'rear_delts', 'triceps', 'biceps', 'traps', 'calves', 'abs', 'forearms'];

const RIR_TABLE = { 3: [3, 2, 1], 4: [3, 2, 1, 0], 5: [3, 3, 2, 1, 0], 6: [3, 3, 2, 2, 1, 0] };

export const SORENESS = [
  ['none', 'Never got sore'], ['early', 'Healed a while ago'],
  ['ontime', 'Healed just in time'], ['still', "I'm still sore"],
];
export const PUMP = [['low', 'Low'], ['mod', 'Moderate'], ['great', 'Amazing']];
export const WORKLOAD = [['easy', 'Easy'], ['good', 'Pretty good'], ['hard', 'Pushed my limits'], ['too_much', 'Too much']];
export const JOINT = [['none', 'None'], ['low', 'Low'], ['mod', 'Moderate'], ['high', 'A lot']];

// ---- Volume ----
export function startingSets(state, muscle, priority) {
  const lm = landmarks(state, muscle);
  if (priority === 'skip') return 0;
  if (priority === 'maintain') return clamp(lm.mv || Math.round(lm.mev / 2), 2, 8);
  if (priority === 'focus') return Math.min(Math.max(lm.mev + 2, 6), Math.max(lm.mavLo, 6));
  return Math.max(lm.mev, 4);
}

export const deloadWeek = (meso) => meso.deloadWeek || meso.weeks + 1;
export const totalWeeks = (meso) => deloadWeek(meso);

export function rirFor(meso, week) {
  if (week >= deloadWeek(meso)) return null; // deload
  const t = RIR_TABLE[meso.weeks] || RIR_TABLE[4];
  return t[Math.min(week, t.length) - 1];
}

export function plannedSets(meso, week, slot) {
  if (week >= deloadWeek(meso)) return Math.max(1, Math.ceil(slot.sets / 2));
  for (let w = week; w >= 1; w -= 1) {
    const v = meso.weekSets?.[w]?.[slot.id];
    if (v != null) return v;
  }
  return slot.sets;
}

export function weekVolume(meso, week) {
  const v = {};
  for (const day of meso.days) {
    for (const slot of day.slots) v[slot.muscle] = (v[slot.muscle] || 0) + plannedSets(meso, week, slot);
  }
  return v;
}

// ---- Builder ----
function combos(arr, k) {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [...combos(rest, k - 1).map((c) => [first, ...c]), ...combos(rest, k)];
}

function scoreExercise(ex, ctx) {
  let s = ex.sfr * 2;
  const emph = ctx.emphasis || [];
  if (emph.length) {
    const hitsUncovered = ex.regions.some((r) => emph.includes(r) && !ctx.coveredRegions.has(r));
    const hitsAny = ex.regions.some((r) => emph.includes(r));
    if (hitsUncovered) s += 6;
    else if (hitsAny) s += 3;
  }
  if (ex.regions.some((r) => !ctx.coveredRegions.has(r))) s += 1.5;
  if (ctx.index === 0 && ex.compound && ['chest', 'back', 'quads', 'hamstrings'].includes(ex.muscle)) s += 1.5;
  if (ctx.index > 0 && !ex.compound) s += 1;
  if (ctx.usedWeek.has(ex.id)) s -= 4;
  if (ctx.usedSession.has(ex.id)) s -= 100;
  return s;
}

export function pickExercise(state, muscle, ctx, equipment) {
  const pool = allExercises(state).filter((e) => e.muscle === muscle
    && (!equipment || equipment.includes(e.equip)));
  let best = null;
  let bestScore = -Infinity;
  for (const ex of pool) {
    const sc = scoreExercise(ex, ctx);
    if (sc > bestScore) { best = ex; bestScore = sc; }
  }
  return best;
}

export function buildMesocycle(state, opts) {
  const {
    daysPerWeek, splitKey, weeks = 4, sessionMinutes = 60, priorities, emphasis = {},
    equipment = null, name,
  } = opts;
  const split = SPLITS[splitKey];
  const days = split.days.map(([dname]) => ({ id: uid(), name: dname, slots: [] }));
  const dayLoad = days.map(() => 0);
  const usedWeek = {};
  const warnings = [];

  const muscles = SIZE_ORDER.filter((m) => priorities[m] && priorities[m] !== 'skip');
  // Focus muscles get placed first so they claim the best days.
  muscles.sort((a, b) => (priorities[a] === 'focus' ? 0 : 1) - (priorities[b] === 'focus' ? 0 : 1));

  for (const m of muscles) {
    const weekly = startingSets(state, m, priorities[m]);
    if (!weekly) continue;
    const home = split.days.map((d, i) => (d[1].includes(m) ? i : -1)).filter((i) => i >= 0);
    if (!home.length) continue;
    const dayIdxs = FLEX.has(m) ? split.days.map((_, i) => i) : home;
    const n = dayIdxs.length;
    let sessions = clamp(Math.round(weekly / 5), 1, n);
    sessions = Math.min(n, Math.max(sessions, Math.ceil(weekly / 8)));
    sessions = Math.min(sessions, Math.max(1, Math.floor(weekly / 2)));
    if (priorities[m] === 'focus') sessions = Math.min(n, Math.max(sessions, 2));

    // Choose which days: light days first, avoid back-to-back when possible.
    let chosen = dayIdxs.slice(0, sessions);
    if (sessions < n) {
      let bestScore = Infinity;
      for (const c of combos(dayIdxs, sessions)) {
        let sc = c.reduce((a, i) => a + dayLoad[i] + (home.includes(i) ? 0 : OFF_DAY_PENALTY), 0);
        for (let i = 1; i < c.length; i += 1) if (c[i] - c[i - 1] === 1) sc += 3;
        if (sc < bestScore) { bestScore = sc; chosen = c; }
      }
    }
    const base = Math.floor(weekly / sessions);
    let extra = weekly - base * sessions;
    usedWeek[m] = usedWeek[m] || new Set();
    for (const di of chosen) {
      const sets = base + (extra > 0 ? 1 : 0);
      extra -= 1;
      const nEx = sets >= 5 ? 2 : 1;
      const covered = new Set();
      const usedSession = new Set();
      for (let k = 0; k < nEx; k += 1) {
        const exSets = k === 0 ? Math.ceil(sets / nEx) : Math.floor(sets / nEx);
        const ex = pickExercise(state, m, {
          emphasis: emphasis[m], coveredRegions: covered, index: k, usedWeek: usedWeek[m], usedSession,
        }, equipment);
        if (!ex) { warnings.push(`No ${MUSCLES[m].label} exercise matches your equipment.`); break; }
        ex.regions.forEach((r) => covered.add(r));
        usedSession.add(ex.id);
        usedWeek[m].add(ex.id);
        days[di].slots.push({
          id: uid(), muscle: m, exerciseId: ex.id, sets: exSets, repMin: ex.repMin, repMax: ex.repMax,
        });
      }
      dayLoad[di] += sets;
    }
  }

  // Order within each day: focus muscles first, then by size; compounds before isolations.
  for (const d of days) {
    d.slots.sort((a, b) => {
      const pa = priorities[a.muscle] === 'focus' ? 0 : 1;
      const pb = priorities[b.muscle] === 'focus' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      const ma = SIZE_ORDER.indexOf(a.muscle);
      const mb = SIZE_ORDER.indexOf(b.muscle);
      if (ma !== mb) return ma - mb;
      return (getExercise(state, b.exerciseId)?.compound ? 1 : 0) - (getExercise(state, a.exerciseId)?.compound ? 1 : 0);
    });
  }

  const capacity = Math.round(sessionMinutes / 3);
  days.forEach((d, i) => {
    if (dayLoad[i] > capacity) {
      warnings.push(`${d.name} has ${dayLoad[i]} sets — more than fits in ~${sessionMinutes} min (≈${capacity}). Consider longer sessions, fewer focus muscles, or another training day.`);
    }
  });
  const focusCount = Object.values(priorities).filter((p) => p === 'focus').length;
  if (focusCount > 4) warnings.push('More than 4 focus muscles dilutes the specialization. RP suggests 2–3 at a time while the rest grow or maintain.');

  return {
    id: uid(), name: name || `${split.label} — ${weeks + 1} weeks`, createdAt: today(), startDate: null,
    status: 'draft', weeks, daysPerWeek, splitKey, sessionMinutes, priorities, emphasis,
    equipment, days, weekSets: {}, sessions: {}, flags: {}, warnings,
  };
}

// ---- History ----
export function allSessions(state) {
  const out = [];
  for (const meso of state.training.mesocycles) {
    for (const s of Object.values(meso.sessions || {})) out.push({ ...s, mesoId: meso.id });
  }
  return out.sort((a, b) => (a.finishedAt || a.startedAt || 0) - (b.finishedAt || b.startedAt || 0));
}

export function lastPerformance(state, exerciseId, { excludeKey, includeDeload = false } = {}) {
  const sessions = allSessions(state).filter((s) => s.status === 'done' && s.key !== excludeKey
    && (includeDeload || !s.isDeload));
  for (let i = sessions.length - 1; i >= 0; i -= 1) {
    const s = sessions[i];
    const ex = s.exercises.find((e) => e.exerciseId === exerciseId && e.sets.some((x) => x.done));
    if (ex) {
      return {
        sets: ex.sets.filter((x) => x.done && x.reps > 0), rirTarget: s.rir, date: s.date,
        jointPain: s.jointPain?.[ex.slotId], sessionKey: s.key,
      };
    }
  }
  return null;
}

// ---- Load & rep targets ----
export const e1rm = (load, reps, rir = 0) => load * (1 + (reps + rir) / 30);
export const repsAt = (e1, load, rir) => Math.round(30 * (e1 / load - 1) - rir);

export function increment(state, ex, slot) {
  return slot?.increment || state.training.settings.increments[ex?.equip] || 5;
}

function bodyLoad(state, ex) {
  return ex?.equip === 'bodyweight' ? (latestTrend(state) || 180) : 0;
}

export function computeTargets(state, meso, week, slot, nSets) {
  const ex = getExercise(state, slot.exerciseId);
  const isDeload = week >= deloadWeek(meso);
  const rir = isDeload ? 4 : rirFor(meso, week);
  const last = lastPerformance(state, slot.exerciseId);
  const lo = slot.repMin;
  const hi = slot.repMax;
  if (!last || !last.sets.length) {
    const reps = Math.round((lo + hi) / 2);
    return {
      sets: Array.from({ length: nSets }, () => ({ w: null, reps })),
      note: `First time: pick a weight you can lift for about ${reps} reps with ${rir ?? 3} reps in reserve.`,
    };
  }
  const inc = increment(state, ex, slot);
  const bw = bodyLoad(state, ex);
  const lastRir = (s) => (s.rir != null ? s.rir : (last.rirTarget ?? 2));
  const e1s = last.sets.map((s) => e1rm((s.w || 0) + bw, s.reps, lastRir(s)));
  const e1 = e1s[0];
  let W = last.sets[0].w || 0;
  let note = '';

  if (isDeload) {
    const w = Math.max(0, round(W * 0.9, inc));
    return {
      sets: Array.from({ length: nSets }, () => ({ w, reps: lo })),
      note: 'Deload: half the sets, lighter weight, stop well short of failure. Recovery is the goal.',
    };
  }

  const at = (w) => repsAt(e1, w + bw, rir);
  let r = at(W);
  if (last.jointPain === 'mod' || last.jointPain === 'high') {
    W = Math.max(0, round(W * 0.9, inc));
    r = clamp(at(W), lo, hi);
    note = 'You reported joint pain last time, so the weight is lighter. If it still hurts, swap the exercise.';
  } else if (r > hi) {
    let next = W + inc;
    while (at(next) > hi && next < W + inc * 10) next += inc;
    if (at(next) >= lo) {
      W = next;
      r = at(W);
      note = `Weight up: you beat the top of your ${lo}–${hi} rep range last time.`;
    } else {
      note = `The next weight jump is too big for ${lo}+ reps, so add reps at this weight first.`;
    }
  } else if (r < lo) {
    let next = W - inc;
    while (next > 0 && at(next) < lo) next -= inc;
    W = Math.max(0, next);
    r = at(W);
    note = 'Weight down: last time you fell below your rep range at that effort.';
  } else {
    const lastReps = last.sets[0].reps;
    note = r > lastReps ? `Same weight, ${r - lastReps > 1 ? `${r - lastReps} more reps` : 'one more rep'} than last time.` : 'Match last time at this effort.';
  }
  const sets = [];
  for (let i = 0; i < nSets; i += 1) {
    const e = e1s[i] ?? e1s[e1s.length - 1] * (1 - 0.03 * (i - e1s.length + 1));
    sets.push({ w: W, reps: clamp(repsAt(e, W + bw, rir), 1, 60) });
  }
  sets[0].reps = clamp(r, 1, 60);
  return { sets, note };
}

// Adjust remaining sets after one is logged.
export function adjustRemaining(state, sessionEx, setIndex, rirTarget) {
  const s = sessionEx.sets[setIndex];
  const ex = getExercise(state, sessionEx.exerciseId);
  const bw = bodyLoad(state, ex);
  const weightChanged = s.tW != null && s.w !== s.tW;
  const delta = clamp((s.reps || 0) - (s.tReps || s.reps || 0), -2, 2);
  sessionEx.sets.forEach((x, j) => {
    if (j <= setIndex || x.done) return;
    if (x.w == null) x.w = s.w;
    if (weightChanged && s.w > 0) {
      const e = e1rm(s.w + bw, s.reps, s.rir ?? rirTarget ?? 2);
      x.tW = s.w;
      x.w = s.w;
      x.tReps = Math.max(1, repsAt(e, s.w + bw, rirTarget ?? 2) - (j - setIndex));
    } else if (x.tReps != null) {
      x.tReps = Math.max(1, x.tReps + delta);
    }
  });
}

// ---- Sessions ----
export const sessionKey = (week, day) => `${week}-${day}`;

export function nextSession(meso) {
  if (!meso || meso.status === 'complete') return null;
  for (let w = 1; w <= totalWeeks(meso); w += 1) {
    for (let d = 0; d < meso.days.length; d += 1) {
      const s = meso.sessions[sessionKey(w, d)];
      if (!s || s.status === 'active') return { week: w, day: d, active: s?.status === 'active' };
    }
  }
  return null;
}

export function createSession(state, meso, week, day) {
  const isDeload = week >= deloadWeek(meso);
  const rir = isDeload ? null : rirFor(meso, week);
  const exercises = meso.days[day].slots.map((slot) => {
    const n = plannedSets(meso, week, slot);
    const t = computeTargets(state, meso, week, slot, n);
    return {
      slotId: slot.id, exerciseId: slot.exerciseId, muscle: slot.muscle, note: t.note,
      sets: t.sets.map((x) => ({ tW: x.w, tReps: x.reps, w: x.w, reps: null, rir: null, done: false })),
    };
  });
  return {
    key: sessionKey(week, day), week, day, date: today(), startedAt: Date.now(), status: 'active',
    isDeload, rir, exercises, soreness: {}, feedback: {}, jointPain: {}, adjustments: {},
  };
}

// Has this muscle been trained earlier in this meso (so a soreness check makes sense)?
export function trainedBefore(meso, session, muscle) {
  return Object.values(meso.sessions).some((s) => s.status === 'done' && s.key !== session.key
    && s.exercises.some((e) => e.muscle === muscle && e.sets.some((x) => x.done)));
}

export function performance(sessionEx) {
  let target = 0;
  let actual = 0;
  let counted = 0;
  for (const s of sessionEx.sets) {
    if (!s.done || s.tReps == null || s.tW == null) continue;
    counted += 1;
    target += s.tReps;
    // Lifting heavier than suggested with fewer reps isn't a regression.
    const heavier = s.w > s.tW ? Math.round((s.w - s.tW) / Math.max(1, s.tW) * 30) : 0;
    actual += s.reps + heavier;
  }
  if (!counted) return 'same';
  if (actual < target - Math.max(2, 0.1 * target)) return 'worse';
  if (actual >= target) return 'better';
  return 'same';
}

export function setDelta({ soreness, pump, workload, perf, priority }) {
  const bad = soreness === 'still' || workload === 'too_much' || perf === 'worse';
  if (priority === 'maintain') return bad ? -1 : 0;
  if (bad) return -1;
  if (soreness === 'ontime') return (workload === 'easy' || (workload === 'good' && pump !== 'great')) ? 1 : 0;
  if (workload === 'easy') return pump === 'great' ? 1 : 2;
  if (workload === 'good') return 1;
  // Pushed my limits: that session was near this muscle's limit, so hold, unless it recovered
  // early and the pump was poor (the stimulus fell short while recovery had room to spare).
  return (soreness === 'none' || soreness === 'early') && pump === 'low' ? 1 : 0;
}

export function finishSession(state, meso, session) {
  session.status = 'done';
  session.finishedAt = Date.now();
  const nextWeek = session.week + 1;
  const accumulating = !session.isDeload && nextWeek < deloadWeek(meso);
  const day = meso.days[session.day];
  const muscles = [...new Set(session.exercises.map((e) => e.muscle))];
  const reasons = {};

  if (accumulating) {
    meso.weekSets[nextWeek] = meso.weekSets[nextWeek] || {};
    for (const m of muscles) {
      const exs = session.exercises.filter((e) => e.muscle === m);
      const perfs = exs.map(performance);
      const perf = perfs.includes('worse') ? 'worse' : perfs.every((p) => p === 'better') ? 'better' : 'same';
      const fb = session.feedback[m] || {};
      let delta = setDelta({
        soreness: session.soreness[m], pump: fb.pump, workload: fb.workload, perf,
        priority: meso.priorities?.[m] || 'grow',
      });
      const slots = day.slots.filter((s) => s.muscle === m);
      // Cap at MRV for the week and 12 sets per muscle per session.
      const lm = landmarks(state, m);
      const weekTotal = weekVolume(meso, nextWeek)[m] || 0;
      const sessionTotal = slots.reduce((a, s) => a + plannedSets(meso, session.week, s), 0);
      if (delta > 0) delta = Math.max(0, Math.min(delta, lm.mrv - weekTotal, 12 - sessionTotal));
      let applied = 0;
      for (let k = 0; k < Math.abs(delta); k += 1) {
        const ordered = slots
          .map((s) => ({ s, n: meso.weekSets[nextWeek][s.id] ?? plannedSets(meso, session.week, s) }))
          .filter(({ s }) => delta < 0 || !['mod', 'high'].includes(session.jointPain[s.id]))
          .sort((a, b) => (delta > 0 ? a.n - b.n : b.n - a.n));
        const pick = ordered.find(({ n }) => delta > 0 || n > 1);
        if (!pick) break;
        meso.weekSets[nextWeek][pick.s.id] = pick.n + Math.sign(delta);
        applied += Math.sign(delta);
      }
      for (const s of slots) {
        if (meso.weekSets[nextWeek][s.id] == null) meso.weekSets[nextWeek][s.id] = plannedSets(meso, session.week, s);
      }
      session.adjustments[m] = applied;
      reasons[m] = { perf, ...fb, soreness: session.soreness[m] };
      if (applied < 0 && (session.soreness[m] === 'still' || perf === 'worse')) {
        meso.flags[`fatigue-${m}`] = (meso.flags[`fatigue-${m}`] || 0) + 1;
      } else if (applied >= 0) {
        meso.flags[`fatigue-${m}`] = 0;
      }
    }
    // Recovery falling behind across muscles, or the same muscle twice in a row → suggest deload.
    const fatigued = Object.entries(meso.flags).filter(([k, v]) => k.startsWith('fatigue-') && v > 0);
    if (fatigued.some(([, v]) => v >= 2) || fatigued.length >= 3) meso.deloadSuggested = true;
  }
  for (const e of session.exercises) {
    if (['mod', 'high'].includes(session.jointPain[e.slotId])) meso.flags[`joint-${e.slotId}`] = true;
    else delete meso.flags[`joint-${e.slotId}`];
  }
  session.reasons = reasons;
  if (session.week >= deloadWeek(meso) && session.day === meso.days.length - 1) meso.status = 'complete';
  if (!nextSession(meso)) meso.status = 'complete';
}

export function skipSession(meso, week, day) {
  meso.sessions[sessionKey(week, day)] = {
    key: sessionKey(week, day), week, day, date: today(), status: 'skipped', exercises: [],
    startedAt: Date.now(), finishedAt: Date.now(),
  };
  if (!nextSession(meso)) meso.status = 'complete';
}

export function startDeloadNow(meso) {
  const ns = nextSession(meso);
  if (!ns || ns.week >= deloadWeek(meso)) return;
  if (ns.day === 0) {
    meso.deloadWeek = ns.week;
  } else {
    // Mid-week: rest through the rest of this week, then deload next week.
    for (let d = ns.day; d < meso.days.length; d += 1) {
      if (!meso.sessions[sessionKey(ns.week, d)]) skipSession(meso, ns.week, d);
    }
    meso.deloadWeek = ns.week + 1;
    meso.status = 'active';
  }
  meso.deloadSuggested = false;
}

// New mesocycle from a finished one: same structure, week-1 volume, loads re-derived at 3 RIR.
export function cloneMesocycle(state, prev, { rotate = false } = {}) {
  const meso = {
    ...JSON.parse(JSON.stringify(prev)),
    id: uid(), createdAt: today(), startDate: null, status: 'draft',
    weekSets: {}, sessions: {}, flags: {}, deloadWeek: undefined, deloadSuggested: false,
    name: prev.name.replace(/( #\d+)?$/, ` #${(prev.cycle || 1) + 1}`), cycle: (prev.cycle || 1) + 1,
  };
  meso.days.forEach((d) => {
    d.id = uid();
    const used = new Set();
    d.slots.forEach((s) => {
      s.id = uid();
      if (rotate) {
        const ex = pickExercise(state, s.muscle, {
          emphasis: prev.emphasis?.[s.muscle], coveredRegions: new Set(), index: 0,
          usedWeek: new Set([s.exerciseId]), usedSession: used,
        }, prev.equipment);
        if (ex) { s.exerciseId = ex.id; s.repMin = ex.repMin; s.repMax = ex.repMax; }
      }
      used.add(s.exerciseId);
    });
  });
  return meso;
}

// ---- Warm-ups & plates ----
export function warmups(state, ex, W) {
  if (!W || W <= 0 || !ex) return [];
  const st = state.training.settings;
  const inc = st.increments[ex.equip] || 5;
  const bar = ex.equip === 'barbell' ? st.barWeight : 0;
  const steps = ex.equip === 'barbell' && W >= bar * 2.5
    ? [[0, 10], [0.5, 8], [0.7, 5], [0.85, 3]]
    : [[0.5, 10], [0.75, 5]];
  const out = [];
  for (const [pct, reps] of steps) {
    const w = pct === 0 ? bar : Math.max(bar, round(W * pct, inc));
    if (w < W && !out.some((o) => o.w === w)) out.push({ w, reps });
  }
  return out;
}

export function platesPerSide(state, W) {
  const { barWeight, plates } = state.training.settings;
  let side = (W - barWeight) / 2;
  if (side < 0) return null;
  const out = [];
  for (const p of [...plates].sort((a, b) => b - a)) {
    while (side >= p - 1e-9) { out.push(p); side -= p; }
  }
  return { plates: out, leftover: Math.round(side * 2 * 100) / 100 };
}

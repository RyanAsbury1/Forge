// Motivation, built for training alone: daily/weekly/monthly quests that adapt to you (including
// quests generated from your own data, like breaking a plateau), smart streaks with shields,
// Ghost Mode (you vs. you), a coach that only states what's in your data, and your journey.
//
// Everything is derived from your logs, so history counts from day one and editing a log corrects
// it. The only stored bits are which quests each day/week/month got, so they don't change mid-period.
// Quests for a period are chosen only from data before that period started.
import {
  today, addDays, parseYmd, sum, mean, round, diffDays, fmt, clamp, ymd, weekday,
} from './lib.js';
import {
  allSessions, e1rm, totalWeeks, deloadWeek, plannedSets, nextSession, increment,
} from './training/engine.js';
import { getExercise, MUSCLES } from './training/library.js';
import { targetsOn } from './nutrition/algo.js';
import { entryTotals, trendSeries, latestTrend } from './nutrition/algo.js';
import {
  healthDay, tracking, series, latestDated, datedSeries, on, fmtH,
} from './health.js';

// ---- Calendar ----
export const weekStart = (d) => addDays(d, -((parseYmd(d).getDay() + 6) % 7)); // Monday
export const monthKey = (d) => d.slice(0, 7);
export const monthEnd = (ym) => { const [y, m] = ym.split('-').map(Number); return ymd(new Date(y, m, 0, 12)); };
export const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const nextMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];
const plural = (n, w, p = `${w}s`) => `${fmt(n)} ${n === 1 ? w : p}`;

// Default training weekdays (0 = Sunday) for a split with n days a week.
export const DEFAULT_TRAIN_DAYS = { 1: [1], 2: [1, 4], 3: [1, 3, 5], 4: [1, 2, 4, 5], 5: [1, 2, 3, 5, 6], 6: [1, 2, 3, 4, 5, 6], 7: [0, 1, 2, 3, 4, 5, 6] };
export const activeMesoOf = (s) => s.training.mesocycles.find((m) => m.id === s.training.activeMesoId) || null;
export function trainDays(s) {
  const set = s.training.settings.trainDays;
  if (Array.isArray(set) && set.length) return set;
  const n = activeMesoOf(s)?.days.length || 3;
  return DEFAULT_TRAIN_DAYS[clamp(n, 1, 7)];
}

// ---- Race your past self (inside a workout) ----
export const volumeOf = (sets) => sum(sets.filter((x) => x.done !== false && x.reps > 0), (x) => (x.w || 0) * x.reps);

export function compareSet(set, last) {
  if (!set?.done || !last || !(set.reps > 0)) return null;
  const w = set.w || 0;
  const lw = last.w || 0;
  const now = e1rm(w, set.reps);
  const before = e1rm(lw, last.reps);
  if (Math.abs(now - before) <= 0.5 && w === lw && set.reps === last.reps) return { kind: 'match', label: 'Matched' };
  if (now > before + 0.5 || (w >= lw && set.reps > last.reps) || (w > lw && set.reps >= last.reps)) {
    const dw = Math.round((w - lw) * 10) / 10;
    const dr = set.reps - last.reps;
    let label;
    if (dw > 0 && dr >= 0) label = `+${dw} lb`;
    else if (dr > 0 && dw >= 0) label = `+${dr} rep${dr === 1 ? '' : 's'}`;
    else label = 'Stronger';
    return { kind: 'beat', label };
  }
  return null;
}

export function ghostFor(state, session, lastPerformance) {
  const per = {};
  let total = 0;
  for (const e of session.exercises) {
    if (per[e.exerciseId]) continue;
    const lp = lastPerformance(state, e.exerciseId);
    if (lp) { per[e.exerciseId] = lp; total += volumeOf(lp.sets); }
  }
  const now = sum(session.exercises.filter((e) => per[e.exerciseId]), (e) => volumeOf(e.sets.filter((x) => x.done)));
  return { per, total, now, any: Object.keys(per).length > 0 };
}

// ---- Training history: per session, best lifts, records and "beat last time" ----
function analyzeSessions(state) {
  const bwTrend = latestTrend(state) || 180;
  const hist = {};
  const mesoById = Object.fromEntries(state.training.mesocycles.map((m) => [m.id, m]));
  const out = [];
  for (const s of allSessions(state).filter((x) => x.status === 'done')) {
    const exs = [];
    for (const e of s.exercises) {
      const sets = e.sets.filter((x) => x.done && x.reps > 0);
      if (!sets.length) continue;
      const bw = getExercise(state, e.exerciseId)?.equip === 'bodyweight' ? bwTrend : 0;
      const scored = sets.map((x) => ({ x, e1: e1rm((x.w || 0) + bw, x.reps, x.rir ?? s.rir ?? 0) - bw }));
      const top = scored.reduce((a, b) => (b.e1 > a.e1 ? b : a));
      const h = hist[e.exerciseId];
      let result = null;
      if (!s.isDeload && h) {
        if (top.e1 > h.max + 0.5) result = 'pr';
        else if (top.e1 > h.last + 0.5) result = 'beat';
      }
      if (!s.isDeload) hist[e.exerciseId] = { last: top.e1, max: Math.max(h ? h.max : -Infinity, top.e1) };
      exs.push({
        exerciseId: e.exerciseId, muscle: e.muscle, best: top.e1, top: { w: top.x.w || 0, reps: top.x.reps },
        topW: Math.max(...sets.map((x) => x.w || 0)), volume: volumeOf(sets), sets: sets.length, setList: sets, result,
      });
    }
    const meso = mesoById[s.mesoId];
    out.push({
      id: `${s.mesoId}:${s.key}`, mesoId: s.mesoId, key: s.key, day: s.day, week: s.week, date: s.date,
      isDeload: s.isDeload, exs, prs: exs.filter((x) => x.result === 'pr').length, beats: exs.filter((x) => x.result === 'beat').length,
      sets: sum(exs, (x) => x.sets), volume: sum(exs, (x) => x.volume), name: meso?.days[s.day]?.name || 'Workout',
    });
  }
  return out;
}

// When each mesocycle was running (for weekly workout targets).
function mesoWindows(state) {
  const list = state.training.mesocycles.filter((m) => m.startDate).map((m) => {
    const done = Object.values(m.sessions || {}).filter((x) => x.status === 'done').map((x) => x.date).sort();
    const last = done.length ? done[done.length - 1] : m.startDate;
    const open = m.id === state.training.activeMesoId && m.status !== 'complete';
    return { id: m.id, start: m.startDate, end: open ? null : last, days: m.days.length };
  }).sort((a, b) => (a.start < b.start ? -1 : 1));
  for (let i = 0; i + 1 < list.length; i += 1) {
    const cut = addDays(list[i + 1].start, -1);
    if (list[i].end == null || list[i].end > cut) list[i].end = cut < list[i].start ? list[i].start : cut;
  }
  return list;
}
function weekTarget(windows, ws) {
  let covered = 0;
  let planned = 0;
  let id = null;
  for (let i = 0; i < 7; i += 1) {
    const d = addDays(ws, i);
    const w = windows.find((x) => x.start <= d && (x.end == null || d <= x.end));
    if (w) { covered += 1; planned = Math.max(planned, w.days); id = w.id; }
  }
  if (!covered) return { covered: 0, planned: 0, target: 0, mesoId: null };
  return { covered, planned, target: Math.max(1, Math.round((planned * covered) / 7)), mesoId: id };
}

export function targetsAt(state, d) {
  // v6: targets come from the program (per weekday) once one exists.
  if (state.program) return targetsOn(state, d);
  let tg = null;
  for (const c of state.checkIns) if (c.date <= d) tg = c.targets;
  return tg || state.checkIns[0]?.targets || state.targets || null;
}

// Per-day facts: food, calories/protein vs target, weigh-ins, water, sleep, steps.
function buildFacts(state, t) {
  const facts = {};
  const f = (d) => { facts[d] = facts[d] || {}; return facts[d]; };
  for (const [d, entries] of Object.entries(state.foodLog)) {
    if (!entries?.length || d > t) continue;
    const x = f(d);
    const tot = entryTotals(entries);
    const tg = targetsAt(state, d);
    x.food = true;
    x.kcal = tot.kcal;
    x.proteinG = tot.protein;
    if (tg) {
      x.onTarget = state.dayStatus[d] !== 'partial' && Math.abs(tot.kcal - tg.kcal) <= tg.kcal * 0.1;
      x.protein = tot.protein >= tg.protein * 0.95;
    }
  }
  for (const d of Object.keys(state.weights)) if (d <= t) f(d).weigh = true;
  for (const [d, row] of Object.entries(state.health?.days || {})) {
    if (d > t) continue;
    const x = f(d);
    if (row.water != null) x.water = row.water;
    if (row.sleep != null) x.sleep = row.sleep;
    if (row.steps != null) x.steps = row.steps;
  }
  return facts;
}

// ---- Quest definitions ----
const MAJOR = { chest: ['chest'], back: ['back', 'traps'], shoulders: ['front_delts', 'side_delts', 'rear_delts'], legs: ['quads', 'hamstrings', 'glutes'], arms: ['biceps', 'triceps'] };
const MAJOR_LABEL = { chest: 'Chest', back: 'Back', shoulders: 'Shoulders', legs: 'Legs', arms: 'Arms' };
const majorOf = (m) => Object.keys(MAJOR).find((k) => MAJOR[k].includes(m));
const exName = (state, id) => getExercise(state, id)?.name || 'This lift';

const Q = {
  // daily
  workout: { icon: 'dumbbell', title: () => "Complete today's workout" },
  protein: { icon: 'protein', title: () => 'Hit your protein goal', sub: (p) => `${fmt(p.goal)} g protein`, unit: 'g' },
  weigh: { icon: 'scale', title: () => 'Log your weight' },
  water: { icon: 'drop', title: (p) => `Drink ${fmt(p.goal)} oz of water`, unit: 'oz' },
  sleep: { icon: 'moon', title: (p) => `Get ${fmt(p.goal, p.goal % 1 ? 1 : 0)}+ hours of sleep`, unit: 'h' },
  steps: { icon: 'shoe', title: (p) => `Walk ${fmt(p.goal)} steps` },
  // weekly core
  sessions: { icon: 'dumbbell', title: (p) => (p.deload ? 'Finish your deload week' : `Complete ${plural(p.goal, 'workout')}`) },
  muscles: { icon: 'body', title: () => 'Train every major muscle group', sub: (p) => p.groups.map((g) => MAJOR_LABEL[g]).join(' · ') },
  proteinDays: { icon: 'protein', title: (p) => `Hit your protein target ${p.goal} days` },
  beat: { icon: 'trendup', title: (p) => (p.goal === 1 ? 'Beat a previous lifting performance' : `Beat ${p.goal} previous lifting performances`) },
  consistency: { icon: 'target', title: () => 'Maintain your nutrition consistency', sub: (p) => `End ${p.goal} days within 10% of your calories` },
  build: { icon: 'dumbbell', title: () => 'Build and start a training block' },
  // weekly bonus (generated from your data)
  plateau: {
    icon: 'bolt', title: () => 'Break the Plateau',
    sub: (p, s) => `${exName(s, p.exerciseId)} has been at ${fmt(p.w)} lb for ${p.weeks} weeks. Complete ${p.sets} sets of ${p.reps} at ${fmt(p.w)} lb, then attempt ${fmt(p.next)} lb when Forge moves you up.`,
  },
  comeback: { icon: 'sparkle', title: () => 'Welcome back', sub: (p) => `Ease back in with ${plural(p.goal, 'workout')} this week.` },
  focus: { icon: 'target', title: (p) => `Bring up your ${MUSCLES[p.muscle]?.label.toLowerCase() || 'focus muscle'}`, sub: (p) => `It got fewer sets than planned last week. Do all ${p.goal} planned sets this week.` },
  proteinRun: { icon: 'protein', title: () => 'Protein comeback', sub: () => 'Protein slipped last week. Hit it 4 days in a row.' },
  sleepNights: { icon: 'moon', title: (p) => `Sleep ${fmt(p.hours, p.hours % 1 ? 1 : 0)}+ hours on ${p.goal} nights`, sub: () => 'Your sleep has been short lately. Recovery happens here.' },
  moveMore: { icon: 'shoe', title: (p) => `Average ${fmt(p.goal)} steps a day`, sub: () => 'Your steps dropped compared with last month.' },
  // monthly challenges
  mWorkouts: { icon: 'dumbbell', title: (p) => `Complete ${p.goal} workouts` },
  mVolume: { icon: 'weight', title: (p) => `Accumulate ${fmt(p.goal)} pounds of lifting volume`, unit: 'lb' },
  mAdherence: { icon: 'target', title: (p) => `Achieve ${p.pct}% nutrition adherence`, sub: (p) => `${p.goal} of ${p.days} days within 10% of your calories` },
  mPrs: { icon: 'trophy', title: (p) => (p.goal === 1 ? 'Set a new personal record' : `Set ${p.goal} new personal records`) },
};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---- Context: everything derived once per state ----
function buildContext(state, t) {
  const sessions = analyzeSessions(state);
  const facts = buildFacts(state, t);
  const windows = mesoWindows(state);
  const byDate = {};
  for (const s of sessions) (byDate[s.date] = byDate[s.date] || []).push(s);
  const inRange = (from, to) => sessions.filter((s) => s.date >= from && s.date <= to);
  const firstDates = [
    state.createdAt, Object.keys(state.foodLog).filter((d) => state.foodLog[d]?.length).sort()[0],
    Object.keys(state.weights).sort()[0], sessions[0]?.date,
  ].filter(Boolean).sort();
  const start = firstDates[0] && firstDates[0] < t ? firstDates[0] : t;
  return {
    state, t, sessions, facts, windows, byDate, inRange, start,
    trainDays: trainDays(state), tracking: tracking(state),
    mesoById: Object.fromEntries(state.training.mesocycles.map((m) => [m.id, m])),
  };
}
const daysBetween = (from, to) => { const out = []; for (let d = from; d <= to; d = addDays(d, 1)) out.push(d); return out; };

// ---- Daily quests ----
const DAILY_VALUE = {
  workout: (c, d) => (c.byDate[d] || []).length,
  protein: (c, d) => Math.round(c.facts[d]?.proteinG || 0),
  weigh: (c, d) => (c.facts[d]?.weigh ? 1 : 0),
  water: (c, d) => c.facts[d]?.water || 0,
  sleep: (c, d) => c.facts[d]?.sleep || 0,
  steps: (c, d) => c.facts[d]?.steps || 0,
};
function genDaily(c, d) {
  const s = c.state;
  const list = [];
  const meso = activeMesoOf(s);
  if (meso && nextSession(meso) && c.trainDays.includes(weekday(d))) list.push({ id: 'workout', goal: 1 });
  const tg = targetsAt(s, d);
  if (tg) list.push({ id: 'protein', goal: tg.protein });
  const tr = c.tracking;
  const pool = [['weigh', 1], ['water', tr.water], ['sleep', tr.sleep], ['steps', tr.steps]];
  const g = s.goal.type;
  const bias = g === 'lose' ? { steps: 0.6, weigh: 0.5 } : g === 'gain' ? { sleep: 0.6, water: 0.3 } : { water: 0.4, sleep: 0.3 };
  const pinned = s.quests?.daily || {};
  const recently = (id, k) => (pinned[addDays(d, -k)] || []).some((q) => q.id === id);
  const score = ([id, goal]) => {
    let miss = 0;
    for (let k = 1; k <= 7; k += 1) {
      const day = addDays(d, -k);
      if (day < c.start) continue;
      if (DAILY_VALUE[id](c, day) < goal) miss += 1;
    }
    return miss / 7 + (bias[id] || 0) - (recently(id, 1) ? 0.5 : 0) - (recently(id, 2) ? 0.3 : 0) + (hash(d + id) % 100) / 1000;
  };
  pool.sort((a, b) => score(b) - score(a));
  for (const [id, goal] of pool) { if (list.length >= 3) break; list.push({ id, goal }); }
  return list;
}

// ---- Weekly quests ----
function mesoForWeek(c, ws) {
  const wt = weekTarget(c.windows, ws);
  return { wt, meso: wt.mesoId ? c.mesoById[wt.mesoId] : null };
}
function weekIsDeload(c, ws, meso) {
  const list = c.inRange(ws, addDays(ws, 6)).filter((x) => x.mesoId === meso?.id);
  if (list.length) return list.every((x) => x.isDeload);
  if (ws !== weekStart(c.t) || !meso) return false;
  const ns = nextSession(meso);
  return !!ns && ns.week >= deloadWeek(meso);
}
const rate = (c, from, to, key) => {
  const days = daysBetween(from, to).filter((d) => c.facts[d]?.food);
  return days.length >= 5 ? days.filter((d) => c.facts[d][key]).length / days.length : null;
};

function genWeekly(c, ws) {
  const s = c.state;
  const core = [];
  const { wt, meso } = mesoForWeek(c, ws);
  const prevFrom = addDays(ws, -7);
  const prevTo = addDays(ws, -1);
  if (wt.covered && meso) {
    const deload = weekIsDeload(c, ws, meso);
    core.push({ id: 'sessions', goal: wt.target, deload });
    const groups = Object.keys(MAJOR).filter((g) => meso.days.some((d) => d.slots.some((x) => majorOf(x.muscle) === g)));
    if (groups.length >= 3) core.push({ id: 'muscles', goal: groups.length, groups });
    if (!deload) {
      const last = sum(c.inRange(prevFrom, prevTo), (x) => x.beats + x.prs);
      core.push({ id: 'beat', goal: last ? clamp(Math.round(last * 0.8), 1, 3) : 1 });
    }
  } else core.push({ id: 'build', goal: 1 });
  const tg = targetsAt(s, ws) || s.targets;
  if (tg) {
    const pr = rate(c, addDays(ws, -14), prevTo, 'protein');
    core.push({ id: 'proteinDays', goal: pr != null && pr < 0.4 ? 4 : 5 });
    const kr = rate(c, addDays(ws, -14), prevTo, 'onTarget');
    core.push({ id: 'consistency', goal: kr != null && kr < 0.4 ? 4 : 5 });
  }
  return { core, bonus: genBonus(c, ws, meso, wt) };
}

function genBonus(c, ws, meso, wt) {
  const s = c.state;
  const out = [];
  const prevTo = addDays(ws, -1);
  const prevFrom = addDays(ws, -7);
  const deload = meso ? weekIsDeload(c, ws, meso) : false;
  const before = c.sessions.filter((x) => x.date < ws);
  // Break the plateau: same top weight, no better estimated max, across 3+ weeks.
  if (meso && wt.covered && !deload) {
    let best = null;
    const seen = new Set();
    for (const slot of meso.days.flatMap((d) => d.slots)) {
      if (seen.has(slot.exerciseId)) continue;
      seen.add(slot.exerciseId);
      const hist = before.filter((x) => !x.isDeload && x.date >= addDays(ws, -42))
        .map((x) => ({ date: x.date, e: x.exs.find((e) => e.exerciseId === slot.exerciseId) })).filter((x) => x.e);
      if (hist.length < 3) continue;
      const W = hist[hist.length - 1].e.topW;
      if (!(W > 0)) continue;
      let i = hist.length - 1;
      while (i > 0 && hist[i - 1].e.topW === W) i -= 1;
      const run = hist.slice(i);
      const weeks = new Set(run.map((x) => weekStart(x.date))).size;
      const earlier = hist.slice(0, i);
      const runBest = Math.max(...run.map((x) => x.e.best));
      const firstBest = run[0].e.best;
      if (weeks < 3 || runBest > firstBest + 0.5 + firstBest * 0.01) continue;
      if (earlier.length && Math.max(...earlier.map((x) => x.e.best)) > runBest + 0.5) continue; // coming back from a dip, not a plateau
      const ex = getExercise(s, slot.exerciseId);
      const cand = {
        id: 'plateau', goal: 1, exerciseId: slot.exerciseId, w: W, reps: slot.repMax, sets: Math.max(2, Math.min(4, slot.sets)),
        next: W + increment(s, ex, slot), weeks, bestE1: runBest,
      };
      if (!best || weeks > best.weeks || (weeks === best.weeks && W > best.w)) best = cand;
    }
    if (best) out.push(best);
  }
  // Welcome back after a break.
  if (meso && wt.covered && before.length) {
    const last = before[before.length - 1].date;
    if (diffDays(last, ws) >= 10) out.push({ id: 'comeback', goal: Math.min(2, wt.target) });
  }
  // A focus muscle got fewer sets than planned last week.
  if (meso && wt.covered && !deload) {
    const lastWeek = c.inRange(prevFrom, prevTo).filter((x) => x.mesoId === meso.id && !x.isDeload);
    if (lastWeek.length) {
      const wk = Math.max(...lastWeek.map((x) => x.week));
      for (const [m, p] of Object.entries(meso.priorities || {})) {
        if (p !== 'focus') continue;
        const slots = meso.days.flatMap((d) => d.slots).filter((x) => x.muscle === m);
        const planned = sum(slots, (x) => plannedSets(meso, wk, x));
        const done = sum(lastWeek.flatMap((x) => x.exs).filter((e) => e.muscle === m), (e) => e.sets);
        if (planned > 0 && done < planned * 0.75) {
          const ns = nextSession(meso);
          out.push({ id: 'focus', muscle: m, goal: sum(slots, (x) => plannedSets(meso, ns?.week || wk, x)) || planned });
          break;
        }
      }
    }
  }
  // Protein slipped last week.
  if (targetsAt(s, ws)) {
    const days = daysBetween(prevFrom, prevTo).filter((d) => d >= c.start);
    const logged = days.filter((d) => c.facts[d]?.food).length;
    const hit = days.filter((d) => c.facts[d]?.protein).length;
    if (logged >= 3 && hit <= 3) out.push({ id: 'proteinRun', goal: 4 });
  }
  // Short sleep lately.
  const sl = series(s, 'sleep', prevFrom, prevTo);
  if (sl.length >= 4 && mean(sl.map((x) => x.v)) < c.tracking.sleep - 0.75) out.push({ id: 'sleepNights', goal: 4, hours: c.tracking.sleep });
  // Steps dropped vs. the month before.
  const st7 = series(s, 'steps', prevFrom, prevTo);
  const st28 = series(s, 'steps', addDays(ws, -35), addDays(ws, -8));
  if (st7.length >= 4 && st28.length >= 10) {
    const a = mean(st7.map((x) => x.v));
    const b = mean(st28.map((x) => x.v));
    if (a < b * 0.85) out.push({ id: 'moveMore', goal: Math.max(3000, round(b, 500)) });
  }
  return out.slice(0, 2);
}

function weeklyValue(c, ws, q) {
  const to = addDays(ws, 6) < c.t ? addDays(ws, 6) : c.t;
  const days = daysBetween(ws, to);
  const list = c.inRange(ws, to);
  const s = c.state;
  switch (q.id) {
    case 'sessions': case 'comeback': return list.length;
    case 'muscles': {
      const hit = new Set(list.flatMap((x) => x.exs.map((e) => majorOf(e.muscle))).filter(Boolean));
      return q.groups.filter((g) => hit.has(g)).length;
    }
    case 'beat': return sum(list, (x) => x.beats + x.prs);
    case 'proteinDays': return days.filter((d) => c.facts[d]?.protein).length;
    case 'consistency': return days.filter((d) => c.facts[d]?.onTarget).length;
    case 'build': return c.windows.some((w) => w.start <= to && (w.end == null || w.end >= ws)) ? 1 : 0;
    case 'plateau': {
      for (const x of list) {
        const e = x.exs.find((y) => y.exerciseId === q.exerciseId);
        if (!e) continue;
        const good = e.setList.filter((y) => (y.w || 0) >= q.w && y.reps >= q.reps).length;
        if (good >= q.sets || e.best > q.bestE1 + 0.5 || e.topW > q.w) return 1;
      }
      return 0;
    }
    case 'focus': return sum(list.flatMap((x) => x.exs).filter((e) => e.muscle === q.muscle), (e) => e.sets);
    case 'proteinRun': {
      let run = 0; let best = 0;
      for (const d of days) { run = c.facts[d]?.protein ? run + 1 : 0; best = Math.max(best, run); }
      return best;
    }
    case 'sleepNights': return days.filter((d) => (c.facts[d]?.sleep || 0) >= q.hours).length;
    case 'moveMore': {
      const xs = days.map((d) => c.facts[d]?.steps).filter((v) => v != null);
      return xs.length ? Math.round(mean(xs)) : 0;
    }
    default: return s ? 0 : 0;
  }
}
const weeklyDone = (c, ws, q, value) => {
  if (q.id === 'moveMore') {
    const to = addDays(ws, 6) < c.t ? addDays(ws, 6) : c.t;
    const n = daysBetween(ws, to).filter((d) => c.facts[d]?.steps != null).length;
    return n >= 4 && value >= q.goal;
  }
  return value >= q.goal;
};

// ---- Monthly challenges ----
function genMonthly(c, ym) {
  const s = c.state;
  const from = `${ym}-01`;
  const to = monthEnd(ym);
  const days = Number(to.slice(8));
  const pm = prevMonth(ym);
  const last = c.inRange(`${pm}-01`, monthEnd(pm));
  const out = [];
  let planned = 0;
  for (const w of c.windows) if (w.start <= to && (w.end == null || w.end >= from)) planned = Math.max(planned, w.days);
  if (planned) out.push({ id: 'mWorkouts', goal: Math.max(1, Math.floor((planned * days) / 7)) });
  else if (last.length) out.push({ id: 'mWorkouts', goal: last.length + 1 });
  const lastVol = sum(last, (x) => x.volume);
  if (lastVol > 0) {
    const v = lastVol * 1.05;
    out.push({ id: 'mVolume', goal: v >= 20000 ? Math.ceil(v / 5000) * 5000 : Math.ceil(v / 1000) * 1000 });
  }
  if (targetsAt(s, from) || s.targets) {
    const pdays = daysBetween(`${pm}-01`, monthEnd(pm));
    const logged = pdays.filter((d) => c.facts[d]?.food).length;
    const lr = logged >= 10 ? pdays.filter((d) => c.facts[d]?.onTarget).length / pdays.length : null;
    let pct = 85;
    if (lr != null && lr < 0.6) pct = clamp(round(lr * 100 + 15, 5), 50, 80);
    else if (lr != null && lr >= 0.85) pct = 90;
    out.push({ id: 'mAdherence', pct, days, goal: Math.ceil((pct / 100) * days) });
  }
  if (planned || last.length) {
    const lp = sum(last, (x) => x.prs);
    out.push({ id: 'mPrs', goal: lp ? clamp(lp, 1, 5) : 3 });
  }
  return out;
}
function monthlyValue(c, ym, q) {
  const to = monthEnd(ym) < c.t ? monthEnd(ym) : c.t;
  const list = c.inRange(`${ym}-01`, to);
  if (q.id === 'mWorkouts') return list.length;
  if (q.id === 'mVolume') return Math.round(sum(list, (x) => x.volume));
  if (q.id === 'mAdherence') return daysBetween(`${ym}-01`, to).filter((d) => c.facts[d]?.onTarget).length;
  if (q.id === 'mPrs') return sum(list, (x) => x.prs);
  return 0;
}

// Turn a stored quest into something to show.
function present(c, q, value, done, kind) {
  const def = Q[q.id] || { title: () => q.id, icon: 'star' };
  return {
    ...q, kind, icon: def.icon, title: def.title(q, c.state), sub: def.sub ? def.sub(q, c.state) : null,
    value, done, pct: q.goal ? clamp(value / q.goal, 0, 1) : 0, unit: def.unit || '',
  };
}

// ---- Pin the current day, week and month so quests don't change mid-period ----
export function ensurePinned(state) {
  const t = today();
  state.quests = state.quests || { daily: {}, weekly: {}, monthly: {} };
  const c = buildContext(state, t);
  let changed = false;
  if (!state.quests.daily[t]) { state.quests.daily[t] = genDaily(c, t); changed = true; }
  const ws = weekStart(t);
  if (!state.quests.weekly[ws]) { state.quests.weekly[ws] = genWeekly(c, ws); changed = true; }
  const ym = monthKey(t);
  if (!state.quests.monthly[ym]) { state.quests.monthly[ym] = genMonthly(c, ym); changed = true; }
  const cut = addDays(t, -400);
  for (const k of Object.keys(state.quests.daily)) if (k < cut) delete state.quests.daily[k];
  for (const k of Object.keys(state.quests.weekly)) if (k < cut) delete state.quests.weekly[k];
  return changed;
}
// A new routine or targets mid-week: refresh this week's quests if none are done yet.
export function refreshWeekIfUntouched(state) {
  const t = today();
  const ws = weekStart(t);
  const c = buildContext(state, t);
  const cur = state.quests?.weekly?.[ws];
  // 'build' doesn't count as progress: finishing it is exactly when the workout quests should arrive.
  if (cur && [...cur.core, ...cur.bonus].some((q) => q.id !== 'build' && weeklyValue(c, ws, q) >= q.goal)) return;
  state.quests = state.quests || { daily: {}, weekly: {}, monthly: {} };
  state.quests.weekly[ws] = genWeekly(c, ws);
  if (state.quests.daily[t] && !state.quests.daily[t].some((q) => DAILY_VALUE[q.id]?.(c, t) >= q.goal)) state.quests.daily[t] = genDaily(c, t);
}

// ---- The whole picture ----
const cache = new WeakMap();
export function motivation(state) {
  const t = today();
  const hit = cache.get(state);
  if (hit && hit.t === t) return hit.v;
  const v = compute(state, t);
  cache.set(state, { t, v });
  return v;
}

function dailyFor(c, d) {
  const stored = c.state.quests?.daily?.[d];
  const list = stored || genDaily(c, d);
  return list.filter((q) => Q[q.id]).map((q) => {
    const value = DAILY_VALUE[q.id](c, d);
    return present(c, q, value, value >= q.goal, 'daily');
  });
}
function weeklyFor(c, ws) {
  const stored = c.state.quests?.weekly?.[ws];
  const w = stored || genWeekly(c, ws);
  const ev = (q, bonus) => { const v = weeklyValue(c, ws, q); return { ...present(c, q, v, weeklyDone(c, ws, q, v), 'weekly'), bonus }; };
  return { core: w.core.filter((q) => Q[q.id]).map((q) => ev(q, false)), bonus: w.bonus.filter((q) => Q[q.id]).map((q) => ev(q, true)) };
}
function monthlyFor(c, ym) {
  const stored = c.state.quests?.monthly?.[ym];
  const list = stored || genMonthly(c, ym);
  return list.filter((q) => Q[q.id]).map((q) => { const v = monthlyValue(c, ym, q); return present(c, q, v, v >= q.goal, 'monthly'); });
}

const STREAK_MARKS = { days: [7, 14, 30, 60, 100, 150, 200, 365], workouts: [10, 25, 50, 100, 150, 200], weeks: [4, 8, 12, 26, 52] };

function compute(state, t) {
  const c = buildContext(state, t);
  const ws = weekStart(t);
  const events = []; // for the journey
  // Weekly results since the start (for the weekly-goal streak, shields and history).
  const weeks = [];
  for (let w = weekStart(c.start); w <= ws; w = addDays(w, 7)) {
    const r = weeklyFor(c, w);
    weeks.push({ ws: w, ...r, allCore: r.core.length > 0 && r.core.every((q) => q.done), wt: weekTarget(c.windows, w) });
  }
  // Streaks, day by day. A shield covers one missed day (all daily streaks) or one missed week.
  const st = {
    workouts: { cur: 0, best: 0 }, protein: { cur: 0, best: 0 }, logging: { cur: 0, best: 0 }, weekly: { cur: 0, best: 0 },
  };
  let shields = 0;
  const shieldLog = [];
  const mark = (key, unit, d) => {
    const s = st[key];
    s.best = Math.max(s.best, s.cur);
    if (STREAK_MARKS[unit].includes(s.cur) && s.cur > (s.marked || 0)) { s.marked = s.cur; events.push({ date: d, kind: 'streak', key, value: s.cur, unit }); }
  };
  for (let d = c.start; d < t; d = addDays(d, 1)) {
    const f = c.facts[d] || {};
    const hasTg = !!targetsAt(state, d);
    const missL = !f.food;
    const missP = hasTg && !f.protein;
    const protect = (missL && st.logging.cur >= 3) || (missP && st.protein.cur >= 3);
    const useShield = protect && shields > 0;
    if (useShield) { shields -= 1; shieldLog.push({ date: d, what: missL ? 'food logging' : 'protein' }); }
    if (!missL) { st.logging.cur += 1; mark('logging', 'days', d); } else if (!useShield) st.logging.cur = 0;
    if (hasTg) { if (!missP) { st.protein.cur += 1; mark('protein', 'days', d); } else if (!useShield) st.protein.cur = 0; }
    if (weekday(d) === 0) { // Sunday: close the week
      const wk = weeks.find((x) => x.ws === weekStart(d));
      if (wk) {
        const done = c.inRange(wk.ws, d).length;
        if (wk.wt.covered) {
          if (done >= wk.wt.target) { st.workouts.cur += done; mark('workouts', 'workouts', d); } else if (st.workouts.cur > 0 && shields > 0) {
            shields -= 1; st.workouts.cur += done; shieldLog.push({ date: d, what: 'workouts' });
          } else st.workouts.cur = done >= wk.wt.target ? done : 0;
        }
        if (wk.core.length) {
          if (wk.allCore) { st.weekly.cur += 1; mark('weekly', 'weeks', d); } else if (st.weekly.cur > 0 && shields > 0) {
            shields -= 1; shieldLog.push({ date: d, what: 'weekly goals' });
          } else st.weekly.cur = 0;
          if (wk.allCore && shields < 3) { shields += 1; shieldLog.push({ date: d, earned: true }); }
        }
      }
    }
  }
  // Today and this week are still open: count what's done, never break.
  const ft = c.facts[t] || {};
  const thisWeek = weeks[weeks.length - 1];
  const doneThisWeek = c.inRange(ws, t).length;
  const streaks = {
    workouts: { ...st.workouts, cur: st.workouts.cur + (thisWeek?.wt.covered ? doneThisWeek : 0) },
    protein: { ...st.protein, cur: st.protein.cur + (ft.protein ? 1 : 0), today: !!ft.protein },
    logging: { ...st.logging, cur: st.logging.cur + (ft.food ? 1 : 0), today: !!ft.food },
    weekly: { ...st.weekly, cur: st.weekly.cur + (thisWeek?.allCore ? 1 : 0), today: !!thisWeek?.allCore },
  };
  for (const k of Object.keys(streaks)) streaks[k].best = Math.max(streaks[k].best, streaks[k].cur);
  const week = { ws, target: thisWeek?.wt.target || 0, covered: !!thisWeek?.wt.covered, done: doneThisWeek };

  // Months (challenge history)
  const months = [];
  for (let ym = monthKey(c.start); ym <= monthKey(t); ym = nextMonth(ym)) months.push({ ym, list: monthlyFor(c, ym) });

  // Daily history: completed quests per day
  const dailyDone = {};
  for (let d = c.start; d <= t; d = addDays(d, 1)) {
    const qs = dailyFor(c, d);
    dailyDone[d] = { done: qs.filter((q) => q.done).length, total: qs.length };
  }

  const totals = {
    workouts: c.sessions.length, volume: sum(c.sessions, (x) => x.volume), prs: sum(c.sessions, (x) => x.prs),
    daysLogged: Object.values(c.facts).filter((f) => f.food).length,
    questsDone: sum(Object.values(dailyDone), (x) => x.done) + sum(weeks, (w) => [...w.core, ...w.bonus].filter((q) => q.done).length),
    challengesDone: sum(months, (m) => m.list.filter((q) => q.done).length),
  };
  return {
    c, t, daily: dailyFor(c, t), weekly: thisWeek ? { core: thisWeek.core, bonus: thisWeek.bonus } : { core: [], bonus: [] },
    monthly: months[months.length - 1]?.list || [], weeks, months, dailyDone, streaks, shields, shieldLog, week, totals,
    events, sessions: c.sessions, sessionById: Object.fromEntries(c.sessions.map((x) => [x.id, x])),
    daysLeftInWeek: 6 - ((parseYmd(t).getDay() + 6) % 7),
  };
}

// ---- Ghost Mode: you vs. you ----
// Compares the last 30 days with a 30-day window that ended `ago` days back ('start' = your first 30 days).
export function ghost(state, ago = 30) {
  const m = motivation(state);
  const c = m.c;
  const t = c.t;
  const nowFrom = addDays(t, -29);
  let thenTo = ago === 'start' ? addDays(c.start, 29) : addDays(t, -ago);
  let thenFrom = addDays(thenTo, -29);
  if (ago === 'start') { thenFrom = c.start; thenTo = addDays(c.start, 29); }
  const enough = thenTo < nowFrom || ago !== 'start';
  const A = windowStats(state, c, thenFrom, thenTo);
  const B = windowStats(state, c, nowFrom, t);
  const goal = state.goal.type;
  const rows = [];
  const add = (key, label, a, b, f, better, short) => {
    if (a == null || b == null) return;
    const diff = b - a;
    const pct = a ? (diff / Math.abs(a)) * 100 : null;
    const win = better === 0 || Math.abs(diff) < 1e-9 ? null : (better > 0 ? diff > 0 : diff < 0);
    rows.push({ key, label, then: f(a), now: f(b), diff, pct, win, short: short(diff, pct) });
  };
  const pctTxt = (p, more, less) => `${p >= 0 ? '+' : '−'}${Math.abs(Math.round(p))}% ${p >= 0 ? more : less}`;
  add('weight', 'Average weight', A.weight, B.weight, (v) => `${fmt(v, 1)} lb`, goal === 'lose' ? -1 : goal === 'gain' ? 1 : 0,
    (d) => `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d), 1)} lb average weight`);
  for (const lift of B.lifts.filter((l) => A.liftMap[l.exerciseId]).slice(0, 3)) {
    const a = A.liftMap[lift.exerciseId];
    rows.push({
      key: `lift-${lift.exerciseId}`, label: getExercise(state, lift.exerciseId)?.name || 'Lift', then: `${fmt(a.top.w)} × ${a.top.reps}`, now: `${fmt(lift.top.w)} × ${lift.top.reps}`,
      diff: lift.best - a.best, pct: a.best ? ((lift.best - a.best) / a.best) * 100 : null, win: Math.abs(lift.best - a.best) < 0.5 ? null : lift.best > a.best,
      short: `${getExercise(state, lift.exerciseId)?.name || 'Lift'} ${lift.top.w - a.top.w >= 0 ? '+' : '−'}${fmt(Math.abs(lift.top.w - a.top.w))} lb`,
    });
  }
  add('consistency', 'Workout consistency', A.consistency, B.consistency, (v) => `${Math.round(v)}%`, 1, (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))} pts consistency`);
  add('volume', 'Weekly volume', A.volume, B.volume, (v) => `${fmt(v)} lb`, 1, (d, p) => pctTxt(p ?? 0, 'more volume', 'less volume'));
  add('sets', 'Weekly sets', A.sets, B.sets, (v) => fmt(v, 0), 1, (d, p) => pctTxt(p ?? 0, 'more sets', 'fewer sets'));
  add('protein', 'Protein target days', A.protein, B.protein, (v) => `${Math.round(v)}%`, 1, (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))} pts protein days`);
  add('calories', 'Calorie target days', A.calories, B.calories, (v) => `${Math.round(v)}%`, 1, (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))} pts calorie days`);
  add('steps', 'Daily steps', A.steps, B.steps, (v) => fmt(v), 1, (d, p) => pctTxt(p ?? 0, 'more steps', 'fewer steps'));
  add('sleep', 'Sleep', A.sleep, B.sleep, (v) => fmtH(v), 1, (d) => `${d >= 0 ? '+' : '−'}${Math.round(Math.abs(d) * 60)} min sleep`);
  add('rhr', 'Resting heart rate', A.rhr, B.rhr, (v) => `${Math.round(v)} bpm`, -1, (d) => `${d >= 0 ? '+' : '−'}${Math.abs(Math.round(d))} bpm resting HR`);
  add('vo2', 'VO₂ max', A.vo2, B.vo2, (v) => fmt(v, 1), 1, (d) => `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d), 1)} VO₂ max`);
  add('bodyFat', 'Body fat', A.bodyFat, B.bodyFat, (v) => `${fmt(v, 1)}%`, -1, (d) => `${d >= 0 ? '+' : '−'}${fmt(Math.abs(d), 1)}% body fat`);
  const wins = rows.filter((r) => r.win === true).length;
  const losses = rows.filter((r) => r.win === false).length;
  // Headline: biggest wins first; if none, the most important comparisons as they are.
  const order = ['volume', 'sets', 'consistency', 'weight', 'protein', 'calories', 'steps', 'sleep', 'vo2', 'rhr', 'bodyFat'];
  const headline = rows.filter((r) => r.win).sort((a, b) => Math.abs(b.pct ?? 0) - Math.abs(a.pct ?? 0)).slice(0, 2);
  if (headline.length < 2) {
    for (const k of order) {
      const r = rows.find((x) => x.key === k);
      if (r && !headline.includes(r) && headline.length < 2) headline.push(r);
    }
  }
  return { rows, wins, losses, headline, from: thenFrom, to: thenTo, enough: enough && c.start <= thenTo, ago };
}

function windowStats(state, c, from, to) {
  const days = daysBetween(from, to);
  const tr = trendSeries(state.weights, to).filter((x) => x.date >= addDays(to, -6) && x.date <= to && x.trend != null);
  const anyWeigh = days.some((d) => state.weights[d] != null);
  const list = c.inRange(from, to);
  let planned = 0;
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) planned += weekTarget(c.windows, w).target;
  const weeks = 30 / 7;
  const foodDays = days.filter((d) => c.facts[d]?.food);
  const lifts = {};
  for (const sx of list) {
    for (const e of sx.exs) {
      const l = lifts[e.exerciseId] || { exerciseId: e.exerciseId, n: 0, best: -Infinity, top: null, compound: !!getExercise(state, e.exerciseId)?.compound };
      l.n += 1;
      if (e.best > l.best) { l.best = e.best; l.top = e.top; }
      lifts[e.exerciseId] = l;
    }
  }
  const liftList = Object.values(lifts).sort((a, b) => (b.compound - a.compound) || (b.n - a.n));
  const avg = (key) => { const xs = series(state, key, from, to).map((x) => x.v); return xs.length >= 3 ? mean(xs) : null; };
  const lastIn = (key) => { const xs = datedSeries(state, key).filter((x) => x.date >= from && x.date <= to); return xs.length ? xs[xs.length - 1].v : null; };
  return {
    weight: anyWeigh && tr.length ? mean(tr.map((x) => x.trend)) : null,
    consistency: planned ? clamp((list.length / planned) * 100, 0, 100) : null,
    volume: list.length ? sum(list, (x) => x.volume) / weeks : null,
    sets: list.length ? sum(list, (x) => x.sets) / weeks : null,
    protein: foodDays.length >= 5 ? (foodDays.filter((d) => c.facts[d].protein).length / days.length) * 100 : null,
    calories: foodDays.length >= 5 ? (foodDays.filter((d) => c.facts[d].onTarget).length / days.length) * 100 : null,
    steps: avg('steps'), sleep: avg('sleep'), rhr: on(state, 'rhr') ? avg('rhr') : null,
    vo2: on(state, 'vo2') ? lastIn('vo2') : null, bodyFat: on(state, 'bodyFat') ? lastIn('bodyFat') : null,
    lifts: liftList, liftMap: lifts,
  };
}

// ---- Coach: notes written from your real numbers, never made up ----
const UPPER = new Set(['chest', 'back', 'traps', 'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms']);
const LOWER = new Set(['quads', 'hamstrings', 'glutes', 'calves', 'adductors']);
const regionOf = (session) => {
  let u = 0; let l = 0;
  for (const e of session.exs) { if (UPPER.has(e.muscle)) u += e.sets; else if (LOWER.has(e.muscle)) l += e.sets; }
  if (l > u * 1.5) return 'lower';
  if (u > l * 1.5) return 'upper';
  return 'full';
};
const regionVolume = (list, region) => sum(list.flatMap((x) => x.exs).filter((e) => (region === 'upper' ? UPPER : region === 'lower' ? LOWER : { has: () => true }).has(e.muscle)), (e) => e.volume);

export function workoutNote(state, sessionId) {
  const m = motivation(state);
  const s = m.sessionById[sessionId];
  if (!s) return null;
  if (s.isDeload) return 'Deload done. Lighter weeks let fatigue drop, so your next block starts fresh and strong.';
  const bits = [];
  const prev = m.sessions.filter((x) => x.mesoId === s.mesoId && x.day === s.day && x.date < s.date && !x.isDeload).pop();
  if (prev && prev.volume > 0) {
    const p = ((s.volume - prev.volume) / prev.volume) * 100;
    if (Math.abs(p) >= 1) bits.push(`You moved ${Math.abs(Math.round(p))}% ${p > 0 ? 'more' : 'less'} total weight than last ${s.name}.`);
    else bits.push(`You matched last ${s.name}'s total volume.`);
  }
  // Records first (the most concrete win), then the weekly trend for this body region.
  const prs = s.exs.filter((e) => e.result === 'pr');
  if (prs.length) bits.push(`New best on ${getExercise(state, prs[0].exerciseId)?.name}: ${fmt(prs[0].top.w)} × ${prs[0].top.reps}${prs.length > 1 ? `, plus ${plural(prs.length - 1, 'more record')}` : ''}.`);
  else if (s.beats) bits.push(`You beat last time on ${plural(s.beats, 'lift')}.`);
  const reg = regionOf(s);
  const ws = weekStart(s.date);
  const thisWk = m.sessions.filter((x) => x.date >= ws && x.date <= s.date && !x.isDeload);
  const lastWk = m.sessions.filter((x) => x.date >= addDays(ws, -7) && x.date <= addDays(s.date, -7) && !x.isDeload);
  const a = regionVolume(lastWk, reg);
  const b = regionVolume(thisWk, reg);
  if (a > 0 && reg !== 'full') {
    const p = ((b - a) / a) * 100;
    if (p >= 3) bits.push(`Your ${reg}-body volume is up ${Math.round(p)}% on last week, trending the right way.`);
  }
  if (!bits.length) bits.push(`${s.name} logged: ${plural(s.sets, 'set')} and ${fmt(s.volume)} lb moved.`);
  return bits.slice(0, 2).join(' ');
}

const MILESTONES = [1, 10, 25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];
function mainLift(state, m) {
  const count = {};
  for (const s of m.sessions) for (const e of s.exs) if (getExercise(state, e.exerciseId)?.compound) count[e.exerciseId] = (count[e.exerciseId] || 0) + 1;
  const id = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
  if (!id) return null;
  const hist = m.sessions.flatMap((s) => s.exs.filter((e) => e.exerciseId === id).map((e) => ({ date: s.date, w: e.topW })));
  return { id, first: hist[0], best: Math.max(...hist.map((h) => h.w)) };
}

// All coach notes, newest first: { date, kind, title, text }.
export function coachNotes(state) {
  const m = motivation(state);
  const c = m.c;
  const t = c.t;
  const notes = [];
  for (const s of m.sessions.slice(-30)) notes.push({ date: s.date, kind: 'workout', title: s.name, text: workoutNote(state, s.id), ref: s.id });
  // Workout milestones
  m.sessions.forEach((s, i) => {
    const n = i + 1;
    if (!MILESTONES.includes(n) || n === 1) return;
    let text = `You've logged ${n} workouts since starting.`;
    const ml = mainLift({ ...state }, { sessions: m.sessions.slice(0, n) });
    if (ml && ml.first && ml.best > ml.first.w) text += ` Your ${getExercise(state, ml.id)?.name.toLowerCase()} has increased ${fmt(ml.best - ml.first.w)} lb during that time.`;
    notes.push({ date: s.date, kind: 'milestone', title: `${n} workouts`, text });
  });
  // Weekly recaps (Mondays, for the week before)
  for (const wk of m.weeks) {
    const end = addDays(wk.ws, 6);
    if (end >= t || !wk.wt.covered) continue;
    const done = c.inRange(wk.ws, end).length;
    const target = wk.wt.target;
    const ym = monthKey(end);
    const monthCount = c.inRange(`${ym}-01`, end).length;
    const prior = [];
    for (let p = prevMonth(ym); p >= monthKey(c.start); p = prevMonth(p)) prior.push(c.inRange(`${p}-01`, monthEnd(p)).length);
    const best = prior.length && monthCount > Math.max(...prior);
    let text;
    if (done >= target) {
      const beats = sum(c.inRange(wk.ws, end), (x) => x.beats + x.prs);
      text = `You completed all ${plural(target, 'planned workout')} last week${beats ? ` and beat your previous performance on ${plural(beats, 'lift')}` : ''}.`;
    } else {
      text = `You only completed ${done} of your ${target} planned workouts last week. That's okay.`;
      if (monthCount >= 3) text += ` You've still completed ${monthCount} workouts this month${best ? ', which is your best monthly total so far' : ''}.`;
    }
    notes.push({ date: addDays(end, 1), kind: 'week', title: 'Last week', text });
  }
  // Nutrition slipping: calories on target but protein short most of the last 7 days
  for (let d = addDays(t, -28); d <= t; d = addDays(d, 7)) {
    if (d < c.start) continue;
    const days = daysBetween(addDays(d, -6), d);
    const logged = days.filter((x) => c.facts[x]?.food);
    const kcalOk = logged.filter((x) => c.facts[x].onTarget).length;
    const short = logged.filter((x) => c.facts[x].protein === false).length;
    if (logged.length >= 5 && kcalOk >= 4 && short >= 4) {
      notes.push({ date: d, kind: 'nutrition', title: 'Protein', text: `You've been consistently hitting your calorie target, but protein has been below your goal ${short} days this week. Let's see if we can improve that next week.` });
    }
  }
  // Recovery (today)
  const sl = series(state, 'sleep', addDays(t, -6), t);
  const rhrNow = healthDay(state, t).rhr;
  const rhrBase = series(state, 'rhr', addDays(t, -20), addDays(t, -7)).map((x) => x.v);
  const parts = [];
  if (sl.length >= 4 && mean(sl.map((x) => x.v)) < c.tracking.sleep - 0.75) parts.push(`Sleep has averaged ${fmtH(mean(sl.map((x) => x.v)))} this week, below your ${fmtH(c.tracking.sleep)} target`);
  if (rhrNow != null && rhrBase.length >= 5 && rhrNow >= mean(rhrBase) + 5) parts.push(`your resting heart rate is up ${Math.round(rhrNow - mean(rhrBase))} bpm`);
  if (parts.length) notes.push({ date: t, kind: 'recovery', title: 'Recovery', text: `${parts.join(', and ')}. Consider a lighter session today.`.replace(/^./, (x) => x.toUpperCase()) });
  return notes.filter((n) => n.text).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// The one note for Home.
export function currentNote(state) {
  const m = motivation(state);
  const t = m.t;
  const notes = coachNotes(state);
  const pick = (kind, days) => notes.find((n) => n.kind === kind && diffDays(n.date, t) <= days);
  const n = pick('recovery', 0) || pick('workout', 0) || pick('milestone', 2) || pick('week', 2) || pick('nutrition', 3) || pick('workout', 1);
  if (n) return n;
  if (m.week.covered) {
    const left = Math.max(0, m.week.target - m.week.done);
    return {
      date: t, kind: 'week', title: 'This week',
      text: left ? `${m.week.done} of ${plural(m.week.target, 'workout')} done this week. ${left} to go by Sunday, and rest days don't break your streak.` : `All ${plural(m.week.target, 'planned workout')} done this week. Recover well and keep your nutrition steady.`,
    };
  }
  if (!m.sessions.length && !m.totals.daysLogged) return { date: t, kind: 'hello', title: 'Welcome', text: 'Log your first meal and build a routine. I\'ll start tracking your progress from there.' };
  return { date: t, kind: 'hello', title: 'Keep going', text: 'Build a training block on the Train tab so I can track your consistency and strength.' };
}

// ---- Journey: everything you've accomplished, newest first ----
export function journey(state) {
  const m = motivation(state);
  const c = m.c;
  const t = c.t;
  const ev = [];
  const weights = Object.keys(state.weights).sort();
  const tr = trendSeries(state.weights, t).filter((x) => x.trend != null);
  ev.push({ date: c.start, kind: 'start', icon: 'flag', title: 'Started Forge', text: weights.length ? `Starting weight ${fmt(state.weights[weights[0]], 1)} lb` : 'Day one' });
  // Weight milestones, every 5 lb in your goal's direction
  if (tr.length) {
    const start = tr[0].trend;
    const dir = state.goal.type === 'gain' ? 1 : state.goal.type === 'lose' ? -1 : 0;
    if (dir) {
      let next = 5;
      for (const p of tr) {
        if ((p.trend - start) * dir >= next) { ev.push({ date: p.date, kind: 'weight', icon: 'scale', title: `${dir < 0 ? 'Down' : 'Up'} ${next} lb`, text: `Trend weight ${fmt(p.trend, 1)} lb` }); next += 5; }
      }
    }
    const gw = state.goal.goalWeight;
    if (gw && dir) {
      const hit = tr.find((p) => (dir < 0 ? p.trend <= gw : p.trend >= gw));
      if (hit) ev.push({ date: hit.date, kind: 'weight', icon: 'flag', title: 'Goal weight reached', text: `${fmt(gw)} lb` });
    }
  }
  // Workouts and records
  m.sessions.forEach((s, i) => {
    if (MILESTONES.includes(i + 1)) ev.push({ date: s.date, kind: 'training', icon: 'dumbbell', title: i ? `${i + 1} workouts` : 'First workout', text: s.name });
  });
  // Records: the latest best per lift per month, grouped into one entry per workout.
  const prByMonth = {};
  for (const s of m.sessions) for (const e of s.exs) if (e.result === 'pr') prByMonth[`${monthKey(s.date)}|${e.exerciseId}`] = { s, e };
  const prBySession = new Map();
  for (const { s, e } of Object.values(prByMonth)) prBySession.set(s, [...(prBySession.get(s) || []), e]);
  for (const [s, es] of prBySession) {
    const nm = (e) => getExercise(state, e.exerciseId)?.name;
    ev.push(es.length === 1
      ? { date: s.date, kind: 'strength', icon: 'trophy', title: `New best: ${nm(es[0])}`, text: `${fmt(es[0].top.w)} lb × ${es[0].top.reps}` }
      : { date: s.date, kind: 'strength', icon: 'trophy', title: `${es.length} new bests in ${s.name}`, text: es.map((e) => `${nm(e)} ${fmt(e.top.w)}×${e.top.reps}`).join(' · ') });
  }
  for (const meso of state.training.mesocycles) {
    if (meso.status !== 'complete') continue;
    const done = Object.values(meso.sessions || {}).filter((x) => x.status === 'done').map((x) => x.date).sort();
    if (done.length) ev.push({ date: done[done.length - 1], kind: 'training', icon: 'medal', title: 'Mesocycle complete', text: `${meso.name} · ${plural(done.length, 'workout')}` });
  }
  // Measurements vs. your first
  const ms = [...state.measurements].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (ms.length > 1) {
    const first = ms[0];
    for (const x of ms.slice(1)) {
      const ch = Object.entries(x.values).filter(([k, v]) => first.values[k] != null && v != null && Math.abs(v - first.values[k]) >= 0.25)
        .map(([k, v]) => `${k[0].toUpperCase()}${k.slice(1)} ${v - first.values[k] > 0 ? '+' : '−'}${fmt(Math.abs(v - first.values[k]), 1)} in`);
      if (ch.length) ev.push({ date: x.date, kind: 'body', icon: 'ruler', title: 'Measurements', text: `${ch.slice(0, 3).join(' · ')} since start` });
    }
  }
  for (const p of state.photos) ev.push({ date: p.date, kind: 'photo', icon: 'camera', title: 'Progress photo', photoId: p.id });
  // Monthly nutrition consistency and challenges (finished months)
  for (const mo of m.months) {
    const end = monthEnd(mo.ym);
    if (end >= t) continue;
    const days = daysBetween(`${mo.ym}-01`, end);
    const logged = days.filter((d) => c.facts[d]?.food).length;
    if (logged >= 7) {
      const k = Math.round((days.filter((d) => c.facts[d]?.onTarget).length / days.length) * 100);
      const p = Math.round((days.filter((d) => c.facts[d]?.protein).length / days.length) * 100);
      ev.push({ date: end, kind: 'nutrition', icon: 'apple', title: `${monthName(mo.ym)} nutrition`, text: `Calories on target ${k}% of days · protein ${p}%` });
    }
    for (const q of mo.list.filter((x) => x.done)) ev.push({ date: end, kind: 'challenge', icon: 'medal', title: 'Challenge complete', text: q.title });
  }
  const label = { workouts: 'workout streak', protein: 'day protein streak', logging: 'day logging streak', weekly: 'week goal streak' };
  for (const e of m.events) ev.push({ date: e.date, kind: 'streak', icon: 'flame', title: `${e.value}-${label[e.key]}`.replace('-workout', ' workout'), text: e.key === 'workouts' ? `${e.value} workouts in a row on schedule` : '' });
  // VO2 max highs
  let hi = -Infinity;
  for (const x of datedSeries(state, 'vo2')) {
    if (x.v > hi && hi !== -Infinity) ev.push({ date: x.date, kind: 'body', icon: 'vo2', title: 'New VO₂ max high', text: fmt(x.v, 1) });
    hi = Math.max(hi, x.v);
  }
  const bf = datedSeries(state, 'bodyFat');
  if (bf.length > 1) {
    const d = bf[bf.length - 1].v - bf[0].v;
    if (Math.abs(d) >= 1) ev.push({ date: bf[bf.length - 1].date, kind: 'body', icon: 'bodyfat', title: `Body fat ${d < 0 ? 'down' : 'up'} ${fmt(Math.abs(d), 1)}%`, text: `${fmt(bf[bf.length - 1].v, 1)}% now` });
  }
  return ev.filter((e) => e.date <= t).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export const QUEST_DEFS = Q;
export const latestVo2 = (s) => latestDated(s, 'vo2');

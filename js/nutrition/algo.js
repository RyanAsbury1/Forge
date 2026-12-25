// Adaptive nutrition engine.
//
// Expenditure is estimated by energy balance, the same principle MacroFactor uses:
//   expenditure ≈ average intake − (rate of weight change × energy per lb)
// computed over a rolling 21-day window, then blended with the previous estimate
// according to how much data the window has, and smoothed so it moves gradually.
// Watch/step data is deliberately not used: intake and scale weight are the signal.
import {
  addDays, clamp, dateRange, diffDays, linreg, mean, round, today, weekday,
} from '../lib.js';

export const KCAL_PER_LB = 3500;
export const TREND_ALPHA = 0.1; // smoothing for the displayed trend weight
const WINDOW_DAYS = 28;

export const ACTIVITY = {
  sedentary: { f: 1.25, label: 'Mostly sitting', hint: 'Desk job, under ~5k steps' },
  light: { f: 1.4, label: 'Lightly active', hint: 'Desk job + lifting, 5–8k steps' },
  moderate: { f: 1.55, label: 'Active', hint: 'Lifting 3–5×/wk, 8–12k steps' },
  very: { f: 1.7, label: 'Very active', hint: 'On your feet all day, or lots of cardio' },
  extreme: { f: 1.9, label: 'Extremely active', hint: 'Manual labor + hard training' },
};

export const DIET_STYLES = {
  balanced: { label: 'Balanced', hint: '~30% of calories from fat' },
  lowfat: { label: 'Low fat', hint: '~20% fat, more carbs' },
  lowcarb: { label: 'Low carb', hint: '~20% carbs, more fat' },
  keto: { label: 'Keto', hint: '~30 g carbs, rest from fat' },
};

export const PROTEIN_LEVELS = [
  { v: 0.7, label: 'Moderate', hint: '0.7 g per lb' },
  { v: 0.85, label: 'High', hint: '0.85 g per lb' },
  { v: 1.0, label: 'Very high', hint: '1.0 g per lb (RP-style default)' },
  { v: 1.2, label: 'Extra high', hint: '1.2 g per lb (hard cuts)' },
];

// ---- Basics ----
export const lbToKg = (lb) => lb * 0.45359237;
export function bmr(profile, weightLb) {
  const age = new Date().getFullYear() - profile.birthYear;
  const kg = lbToKg(weightLb);
  const cm = profile.heightIn * 2.54;
  return 10 * kg + 6.25 * cm - 5 * age + (profile.sex === 'female' ? -161 : 5);
}
export const formulaExpenditure = (profile, weightLb) =>
  bmr(profile, weightLb) * (ACTIVITY[profile.activity]?.f ?? 1.5);

export function entryTotals(entries) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of entries || []) {
    t.kcal += e.n.kcal || 0;
    t.protein += e.n.protein || 0;
    t.carbs += e.n.carbs || 0;
    t.fat += e.n.fat || 0;
  }
  return t;
}

// A day counts toward expenditure if it's finished and fully logged.
export function dayIncluded(state, date) {
  if (date >= today()) return false;
  const status = state.dayStatus[date];
  if (status === 'partial') return false;
  if (status === 'complete') return true;
  return (state.foodLog[date] || []).length > 0;
}

export const firstDate = (state) => {
  const ds = [
    ...Object.keys(state.weights),
    ...Object.keys(state.foodLog).filter((d) => state.foodLog[d].length),
  ].sort();
  return ds[0] || state.createdAt || today();
};

// ---- Trend weight (exponential moving average, carried across missing days) ----
export function trendSeries(weights, to = today()) {
  const dates = Object.keys(weights).sort();
  if (!dates.length) return [];
  const out = [];
  let t = null;
  for (const d of dateRange(dates[0], to)) {
    const w = weights[d];
    if (w != null) t = t == null ? w : t + TREND_ALPHA * (w - t);
    out.push({ date: d, trend: t, weight: w ?? null });
  }
  return out;
}

export function latestTrend(state) {
  const s = trendSeries(state.weights);
  return s.length ? s[s.length - 1].trend : null;
}

// ---- Expenditure ----
let cache = { key: null, value: null };

export function expenditureSeries(state) {
  const key = `${state._rev}|${today()}`;
  if (cache.key === key && cache.value) return cache.value;

  const start = firstDate(state);
  const end = addDays(today(), -1);
  const firstWeighIn = Object.keys(state.weights).sort()[0];
  const firstW = firstWeighIn ? state.weights[firstWeighIn] : 170;
  const prior = state.profile.startExpenditure
    || formulaExpenditure(state.profile, firstW);

  let E = prior;
  const out = [];
  if (start <= end) {
    for (const d of dateRange(start, end)) {
      const ws = d < addDays(start, WINDOW_DAYS - 1) ? start : addDays(d, -(WINDOW_DAYS - 1));
      const days = dateRange(ws, d);
      const intakes = days.filter((x) => dayIncluded(state, x))
        .map((x) => entryTotals(state.foodLog[x]).kcal);
      const pts = days.filter((x) => state.weights[x] != null)
        .map((x) => [diffDays(ws, x), state.weights[x]]);
      let obs = null;
      let conf = 0;
      if (intakes.length >= 4 && pts.length >= 3) {
        const span = pts[pts.length - 1][0] - pts[0][0];
        const reg = span >= 8 ? linreg(pts) : null;
        if (reg) {
          obs = mean(intakes) - reg.slope * KCAL_PER_LB;
          // Short windows give noisy slopes, so trust grows with logged days, weigh-ins and span.
          conf = Math.min(1, intakes.length / 18) * Math.min(1, pts.length / 12)
            * Math.min(1, span / 18);
          const target = E + conf * (obs - E);
          const maxStep = Math.max(40, 0.02 * E);
          E += clamp(0.25 * (target - E), -maxStep, maxStep);
          E = clamp(E, 900, 7000);
        }
      }
      out.push({ date: d, tdee: E, obs, conf });
    }
  }
  const value = { prior, series: out, current: out.length ? out[out.length - 1].tdee : prior };
  cache = { key, value };
  return value;
}

// How much the estimate is driven by your data (0–1), from the last 3 weeks.
export function dataQuality(state) {
  const end = addDays(today(), -1);
  const days = dateRange(addDays(end, -20), end);
  const logged = days.filter((d) => dayIncluded(state, d)).length;
  const weighed = days.filter((d) => state.weights[d] != null).length;
  return { logged, weighed, days: days.length };
}

// ---- Targets ----
export function computeTargets(state, expenditure, weightLb) {
  const g = state.goal;
  const sign = g.type === 'lose' ? -1 : g.type === 'gain' ? 1 : 0;
  const weeklyLb = sign * (g.ratePct / 100) * weightLb;
  const floor = state.profile.sex === 'female' ? 1200 : 1500;
  let kcal = round(Math.max(floor, expenditure + (weeklyLb * KCAL_PER_LB) / 7), 10);
  const protein = round(g.proteinPerLb * weightLb, 5);
  let fat;
  let carbs;
  const minFat = 0.3 * weightLb;
  const afterProtein = kcal - protein * 4;
  if (g.dietStyle === 'keto' || g.dietStyle === 'lowcarb') {
    carbs = g.dietStyle === 'keto' ? 30 : (0.2 * kcal) / 4;
    fat = Math.max(minFat, (afterProtein - carbs * 4) / 9);
  } else {
    const pct = g.dietStyle === 'lowfat' ? 0.2 : 0.3;
    fat = Math.max(minFat, (pct * kcal) / 9);
    carbs = (afterProtein - fat * 9) / 4;
  }
  if (carbs < 0) { carbs = 0; fat = Math.max(0, afterProtein / 9); }
  kcal = round(protein * 4 + round(carbs) * 4 + round(fat) * 9, 10);
  return {
    kcal,
    protein,
    carbs: round(carbs),
    fat: round(fat),
    fiber: round((14 * kcal) / 1000),
    expenditure: round(expenditure, 10),
    weeklyLb: Math.round(weeklyLb * 100) / 100,
    date: today(),
  };
}

// Next scheduled check-in on the chosen weekday, at least 4 days after the last.
export function nextCheckInDate(state) {
  if (!state.targets) return today();
  let d = addDays(state.targets.date, 4);
  while (weekday(d) !== Number(state.goal.checkInDay)) d = addDays(d, 1);
  return d;
}

function weekSummary(state, endDate) {
  const days = dateRange(addDays(endDate, -6), endDate);
  const kcals = days.filter((d) => dayIncluded(state, d))
    .map((d) => entryTotals(state.foodLog[d]).kcal);
  const tr = trendSeries(state.weights, endDate);
  const at = (d) => tr.find((x) => x.date === d)?.trend ?? null;
  const tNow = at(endDate);
  const tThen = at(addDays(endDate, -7));
  return {
    avgIntake: kcals.length ? round(mean(kcals)) : null,
    daysLogged: kcals.length,
    trendWeight: tNow,
    weeklyChange: tNow != null && tThen != null ? tNow - tThen : null,
  };
}

// Creates first targets, or runs the weekly check-in when due. Returns the new check-in or null.
export function runCheckInIfDue(state, { force = false } = {}) {
  const weight = latestTrend(state);
  if (weight == null) return null;
  const { current } = expenditureSeries(state);
  if (!state.targets) {
    state.targets = computeTargets(state, current, weight);
    state.checkIns.push({
      date: today(), type: 'start', expenditure: state.targets.expenditure,
      targets: { ...state.targets }, seen: true,
    });
    return null;
  }
  if (!force && today() < nextCheckInDate(state)) return null;
  const prev = state.targets;
  const summary = weekSummary(state, addDays(today(), -1));
  const next = computeTargets(state, current, weight);
  const ci = {
    date: today(), type: force ? 'manual' : 'weekly', ...summary,
    prevExpenditure: prev.expenditure, expenditure: next.expenditure,
    prevKcal: prev.kcal, targets: { ...next }, seen: force,
  };
  state.targets = next;
  state.checkIns.push(ci);
  return ci;
}

// Re-derive targets right away (goal or diet settings changed), without a check-in summary.
export function retarget(state) {
  const weight = latestTrend(state);
  if (weight == null) return;
  const { current } = expenditureSeries(state);
  const keepDate = state.targets?.date;
  state.targets = { ...computeTargets(state, current, weight), date: keepDate || today() };
}

export function goalEta(state) {
  const w = latestTrend(state);
  const gw = state.goal.goalWeight;
  if (!w || !gw || state.goal.type === 'maintain') return null;
  const weekly = (state.goal.ratePct / 100) * w;
  const diff = gw - w;
  if ((state.goal.type === 'lose' && diff >= 0) || (state.goal.type === 'gain' && diff <= 0)) {
    return { reached: true };
  }
  const weeks = Math.abs(diff) / weekly;
  return { reached: false, weeks, date: addDays(today(), Math.round(weeks * 7)) };
}


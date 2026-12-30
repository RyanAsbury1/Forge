// Forge's adaptive nutrition engine.
//
// Built from "Adaptive Fitness & Nutrition Engine, Production Specification v1.0" (Dec 2026).
// The loop: collect → validate → estimate the weight trend → infer expenditure → set targets →
// evaluate progress → adjust cautiously. Section numbers in comments point at that document.
//
// It estimates what is happening; it does not measure metabolism. Every number it shows comes
// with a range and a confidence state, and targets only change when the evidence is good enough.
import {
  addDays, clamp, dateRange, diffDays, mean, round, today, weekday, parseYmd,
} from '../lib.js';

export const MODEL_VERSION = 'forge-engine-1.0';

// ---- §4 Units: lb, in, mi, fl oz on screen; SI only inside the equations ----
export const LB_PER_KG = 2.2046226218;
export const lbToKg = (lb) => lb / LB_PER_KG;
export const kgToLb = (kg) => kg * LB_PER_KG;
export const inToCm = (i) => i * 2.54;
export const cmToIn = (c) => c / 2.54;
export const miToKm = (mi) => mi * 1.609344;
export const flozToMl = (oz) => oz * 29.5735296;

// ---- §5 Activity bands (a starting PAL range, not a measured multiplier) ----
export const ACTIVITY = {
  sedentary: { pal: 1.35, lo: 1.25, hi: 1.45, label: 'Mostly sedentary', hint: 'Usually under 5,000 steps a day' },
  light: { pal: 1.45, lo: 1.35, hi: 1.55, label: 'Lightly active', hint: 'Around 5,000 steps a day', hidden: true },
  moderate: { pal: 1.5, lo: 1.4, hi: 1.65, label: 'Moderately active', hint: 'Usually 5,000–15,000 steps a day' },
  very: { pal: 1.7, lo: 1.6, hi: 1.85, label: 'Very active', hint: 'Usually over 15,000 steps a day' },
  extreme: { pal: 1.9, lo: 1.75, hi: 2.1, label: 'Extremely active', hint: 'A physical job plus hard training', hidden: true },
};
// Exercise sessions per week (sports, cardio or lifting) nudge the band up.
export const SESSIONS = [
  { v: 0, add: 0, label: '0 sessions a week' },
  { v: 2, add: 0.05, label: '1–3 sessions a week' },
  { v: 5, add: 0.1, label: '4–6 sessions a week' },
  { v: 7, add: 0.15, label: '7+ sessions a week' },
];
const sessionsAdd = (v) => (SESSIONS.find((x) => x.v === Number(v)) || SESSIONS[2]).add;

// Things that move scale weight without changing tissue (§3 Context, §6 disturbances).
export const CONTEXT_TAGS = [
  ['travel', 'Travel'], ['illness', 'Illness'], ['salty', 'Big salty or carb-heavy day'],
  ['training', 'Unusually hard training'], ['creatine', 'Started creatine'], ['cycle', 'Menstrual cycle'],
  ['meds', 'Medication change'],
];

// ---- Profile basics ----
export function ageOf(profile, on = today()) {
  const d = parseYmd(on);
  if (profile.birthDate) {
    const b = parseYmd(profile.birthDate);
    let a = d.getFullYear() - b.getFullYear();
    if (d.getMonth() < b.getMonth() || (d.getMonth() === b.getMonth() && d.getDate() < b.getDate())) a -= 1;
    return a;
  }
  return d.getFullYear() - (profile.birthYear || 1995);
}

// §5 Mifflin–St Jeor in kg and cm. With sex unknown, the midpoint of the two equations
// (and a wider prior) instead of guessing.
export function rmr(profile, weightLb) {
  const base = 10 * lbToKg(weightLb) + 6.25 * inToCm(profile.heightIn || 68) - 5 * ageOf(profile);
  const s = profile.sex === 'male' ? 5 : profile.sex === 'female' ? -161 : -78;
  return base + s;
}
export const bmr = rmr;

// Body fat: a recent measured value beats the onboarding visual estimate (§3: don't overinterpret either).
export function latestBodyFat(state, upTo = today()) {
  const xs = Object.entries(state.health?.bodyFat || {}).filter(([d]) => d <= upTo && d >= addDays(upTo, -120)).sort();
  if (xs.length) return { pct: xs[xs.length - 1][1], measured: true };
  const v = state.profile?.bodyFatPct;
  return v ? { pct: v, measured: false } : null;
}

// §5 Prior: RMR × PAL band, as a wide normal distribution.
export function prior(state, weightLb) {
  const p = state.profile;
  const R = rmr(p, weightLb);
  const a = ACTIVITY[p.activity] || ACTIVITY.moderate;
  const pal = a.pal + sessionsAdd(p.sessions);
  let m = R * pal;
  let sd = Math.hypot(0.08 * m, ((a.hi - a.lo) / 2) * R);
  const age = ageOf(p);
  if (!p.heightIn || !['male', 'female'].includes(p.sex) || age < 18 || age > 80) sd *= 1.4;
  // You can correct the starting estimate in onboarding; it moves with body size from there.
  if (p.startExpenditure && p.startWeight) {
    m = p.startExpenditure * (R / rmr(p, p.startWeight));
    sd = Math.max(0.1 * m, sd * 0.8);
  }
  return { mean: m, sd, rmr: R, pal };
}

// §7 Energy in a pound of weight change is not a fixed 3,500 kcal. Forbes' rule: the lean share of a
// change is 10.4 / (10.4 + fat mass in kg); fat ≈ 9,440 kcal/kg and lean tissue ≈ 1,816 kcal/kg (Hall 2008).
export function energyDensity(state, weightLb) {
  const bf = latestBodyFat(state);
  const pct = bf ? bf.pct : state.profile?.sex === 'female' ? 32 : state.profile?.sex === 'male' ? 22 : 27;
  const fmKg = (lbToKg(weightLb) * pct) / 100;
  const lean = 10.4 / (10.4 + fmKg);
  const perKg = lean * 1816 + (1 - lean) * 9440;
  return { perLb: perKg / LB_PER_KG, relSd: bf ? 0.12 : 0.18, leanShare: lean, bfPct: pct, bfKnown: !!bf };
}

// ---- Food log ----
export function entryTotals(entries) {
  const t = { kcal: 0, protein: 0, carbs: 0, fat: 0 };
  for (const e of entries || []) {
    t.kcal += e.n?.kcal || 0;
    t.protein += e.n?.protein || 0;
    t.carbs += e.n?.carbs || 0;
    t.fat += e.n?.fat || 0;
  }
  return t;
}
const isEstimate = (e) => !!(e.quick || e.source === 'ai');

// §3 A missing log is not zero intake. Statuses: complete, fasted (logged as zero on purpose),
// partial (you said something's missing), suspect (looks incomplete; under 60% of your resting
// burn and not confirmed), unlogged, open (today or later).
export function dayInfo(state, d, rmrRef) {
  const entries = state.foodLog[d] || [];
  const tot = entryTotals(entries);
  const kcalEst = entries.filter(isEstimate).reduce((a, e) => a + (e.n?.kcal || 0), 0);
  const est = tot.kcal > 0 ? kcalEst / tot.kcal : 0;
  const st = state.dayStatus[d];
  if (d >= today()) return { status: 'open', kcal: tot.kcal, est };
  if (st === 'partial') return { status: 'partial', kcal: tot.kcal, est };
  if (st === 'complete' || st === 'fasted') return { status: entries.length ? 'complete' : 'fasted', kcal: tot.kcal, est };
  if (!entries.length) return { status: 'unlogged', kcal: null, est: 0 };
  if (rmrRef && tot.kcal < 0.6 * rmrRef) return { status: 'suspect', kcal: tot.kcal, est };
  return { status: 'complete', kcal: tot.kcal, est };
}
const counts = (info) => info.status === 'complete' || info.status === 'fasted';
export function dayIncluded(state, d) {
  return counts(dayInfo(state, d, refRmr(state)));
}
export function refRmr(state) {
  const w = latestTrend(state) || state.profile?.startWeight || 170;
  return rmr(state.profile, w);
}

export const firstDate = (state) => {
  const ds = [
    ...Object.keys(state.weights),
    ...Object.keys(state.foodLog).filter((d) => state.foodLog[d].length),
  ].sort();
  return ds[0] || state.createdAt || today();
};

export function contextSet(state) {
  const out = new Set();
  for (const [d, tags] of Object.entries(state.context || {})) if (tags?.length) out.add(d);
  return out;
}

// ---- §6 Weight trend: local linear trend Kalman filter with a Student-t (robust) observation ----
// y(t) = level(t) + noise; level moves by slope each day; both drift slowly. One odd weigh-in is
// down-weighted instead of dragging the trend. Days tagged with a disturbance get 4× the noise.
const TF = { qLevel: 0.05 ** 2, qSlope: 0.004 ** 2, nu: 4, noise: 0.0055 };
export function trendSeries(weights, to = today(), disturbed = null) {
  const dates = Object.keys(weights).filter((d) => d <= to).sort();
  if (!dates.length) return [];
  let L = weights[dates[0]];
  let S = 0;
  let P00 = (TF.noise * L) ** 2;
  let P01 = 0;
  let P11 = 0.05 ** 2;
  const out = [];
  for (const d of dateRange(dates[0], to)) {
    if (d !== dates[0]) {
      L += S;
      const n00 = P00 + 2 * P01 + P11 + TF.qLevel;
      const n01 = P01 + P11;
      P11 += TF.qSlope;
      P00 = n00;
      P01 = n01;
    }
    const y = weights[d];
    let outlier = false;
    if (y != null && d !== dates[0]) {
      const R = (TF.noise * L) ** 2 * (disturbed?.has(d) ? 4 : 1);
      const v = y - L;
      let w = 1;
      for (let k = 0; k < 3; k += 1) w = (TF.nu + 1) / (TF.nu + (v * v) / (P00 + R / w));
      outlier = (v * v) / (P00 + R) > 3.5 ** 2;
      const Sinn = P00 + R / w;
      const K0 = P00 / Sinn;
      const K1 = P01 / Sinn;
      L += K0 * v;
      S += K1 * v;
      const n11 = P11 - K1 * P01;
      const n01 = (1 - K0) * P01;
      P00 = (1 - K0) * P00;
      P01 = n01;
      P11 = n11;
    }
    out.push({
      date: d, weight: y ?? null, trend: L, sd: Math.sqrt(Math.max(0, P00)), slope: S,
      slopeSd: Math.sqrt(Math.max(0, P11)), outlier,
    });
  }
  return out;
}

export function trendModel(state) {
  return cached(state, 'trend', () => trendSeries(state.weights, today(), contextSet(state)));
}
export function latestTrend(state) {
  const s = trendModel(state);
  return s.length ? s[s.length - 1].trend : null;
}
export function trendOn(state, d) {
  const s = trendModel(state);
  let r = null;
  for (const x of s) { if (x.date > d) break; r = x; }
  return r;
}

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// Robust (Huber) line through [x, y] points, with a standard error for the slope.
export function robustSlope(pts) {
  const n = pts.length;
  if (n < 3) return null;
  const xs = pts.map((p) => p[0]);
  const span = Math.max(...xs) - Math.min(...xs);
  if (span < 3) return null;
  let w = pts.map(() => 1);
  let slope = 0;
  let icpt = 0;
  for (let it = 0; it < 6; it += 1) {
    const sw = w.reduce((a, b) => a + b, 0);
    const mx = pts.reduce((a, p, i) => a + w[i] * p[0], 0) / sw;
    const my = pts.reduce((a, p, i) => a + w[i] * p[1], 0) / sw;
    let sxy = 0;
    let sxx = 0;
    pts.forEach((p, i) => { sxy += w[i] * (p[0] - mx) * (p[1] - my); sxx += w[i] * (p[0] - mx) ** 2; });
    if (!sxx) return null;
    slope = sxy / sxx;
    icpt = my - slope * mx;
    const r = pts.map((p) => p[1] - (icpt + slope * p[0]));
    const s = Math.max(0.3, 1.4826 * median(r.map(Math.abs)));
    const k = 1.345 * s;
    w = r.map((x) => (Math.abs(x) <= k ? 1 : k / Math.abs(x)));
  }
  const sw = w.reduce((a, b) => a + b, 0);
  const mx = pts.reduce((a, p, i) => a + w[i] * p[0], 0) / sw;
  const sxx = pts.reduce((a, p, i) => a + w[i] * (p[0] - mx) ** 2, 0);
  const rss = pts.reduce((a, p, i) => a + w[i] * (p[1] - (icpt + slope * p[0])) ** 2, 0);
  // Never claim the scale is quieter than about half a pound a day.
  const sigma = Math.max(0.5, Math.sqrt(rss / Math.max(1, n - 2)));
  return { slope, intercept: icpt, se: sigma / Math.sqrt(sxx), n, span };
}

// Slope of your raw weigh-ins over the last `days` days (lb/day), robust to outliers.
export function weightRate(state, days, end = addDays(today(), -1)) {
  const from = addDays(end, -(days - 1));
  const pts = dateRange(from, end).filter((d) => state.weights[d] != null).map((d) => [diffDays(from, d), state.weights[d]]);
  if (pts.length < 4) return null;
  const r = robustSlope(pts);
  if (!r || r.span < Math.min(days * 0.5, 10)) return null;
  return { ...r, from, to: end, days };
}

// ---- §8 Activity baseline: steps and watch calories against your own normal ----
// Watch calories (Apple Health active + resting energy) are a supporting signal only; they are
// never added to your targets (§8: do not let wearable calories override intake + weight evidence).
export function watchKcal(row) {
  if (!row) return null;
  if (row.totalKcal != null) return row.totalKcal;
  if (row.activeKcal != null && row.restingKcal != null) return row.activeKcal + row.restingKcal;
  return null;
}
export function activityState(state, end = addDays(today(), -1)) {
  const days = state.health?.days || {};
  const pick = (from, to, f) => dateRange(from, to).map((d) => f(days[d])).filter((v) => v != null);
  const win = (f) => {
    const base = pick(addDays(end, -27), end, f);
    const recent = pick(addDays(end, -6), end, f);
    const out = { base: base.length ? mean(base) : null, recent: recent.length ? mean(recent) : null, dev: null, n: base.length };
    if (base.length >= 14 && recent.length >= 5) out.dev = out.recent - out.base;
    return out;
  };
  return { steps: win((r) => r?.steps ?? null), watch: win(watchKcal) };
}
// The 28-day window already contains your usual activity, so only a sustained change in the last
// week shifts the current estimate, shrunk toward zero and capped at ±150 kcal.
function activityAdjustment(state, weightLb, end) {
  const a = activityState(state, end);
  let adj = 0;
  let source = null;
  if (a.watch.dev != null) { adj = 0.4 * a.watch.dev; source = 'watch'; } else if (a.steps.dev != null) {
    adj = 0.5 * a.steps.dev * 0.0004 * lbToKg(weightLb);
    source = 'steps';
  }
  if (Math.abs(adj) < 25) return { adj: 0, source: null, activity: a };
  return { adj: clamp(adj, -150, 150), source, activity: a };
}

// ---- §7 Expenditure: prior × energy-balance likelihood, per day over a rolling 28-day window ----
const WIN = 28;
function confidenceOf({ nDays, nL, cov, nW, span, sd }) {
  if (nDays < 10 || nL < 7 || nW < 4 || (span ?? 0) < 9) return 'insufficient';
  if (nDays >= 21 && nL >= 15 && cov >= 0.7 && nW >= 8 && span >= 17 && sd <= 230) return 'established';
  return 'developing';
}
export const CONFIDENCE = {
  insufficient: { label: 'Provisional', hint: 'Not enough logged days and weigh-ins yet, so targets stay put.' },
  developing: { label: 'Developing', hint: 'Some useful data but still a wide range, so only small, cautious changes.' },
  established: { label: 'Established', hint: 'Enough consistent data for normal weekly updates.' },
};

export function expenditureModel(state) {
  return cached(state, 'exp', () => {
    const end = addDays(today(), -1);
    const start = firstDate(state);
    const disturbed = contextSet(state);
    const tr = trendSeries(state.weights, end, disturbed);
    const trAt = Object.fromEntries(tr.map((x) => [x.date, x]));
    const refW = tr.length ? tr[tr.length - 1].trend : (state.profile.startWeight || 170);
    const rmrRef = rmr(state.profile, refW);
    const series = [];
    if (start <= end) {
      const info = {};
      for (const d of dateRange(start, end)) info[d] = dayInfo(state, d, rmrRef);
      for (const d of dateRange(start, end)) {
        const ws = diffDays(start, d) < WIN ? start : addDays(d, -(WIN - 1));
        const days = dateRange(ws, d);
        const logged = days.filter((x) => counts(info[x]));
        const nL = logged.length;
        const pts = days.filter((x) => state.weights[x] != null).map((x) => [diffDays(ws, x), state.weights[x]]);
        const wNow = trAt[d]?.trend ?? refW;
        const pr = prior(state, wNow);
        const reg = pts.length >= 4 ? robustSlope(pts) : null;
        let obs = null;
        let vo = null;
        let intake = null;
        const cov = nL / days.length;
        if (nL >= 3 && reg) {
          intake = mean(logged.map((x) => info[x].kcal));
          const est = mean(logged.map((x) => info[x].est));
          const ed = energyDensity(state, wNow);
          const vI = (0.10 * intake) ** 2 / nL + ((0.22 * intake) ** 2 * (1 - cov)) / nL
            + (0.05 * intake) ** 2 + (0.15 * est * intake) ** 2;
          obs = intake - ed.perLb * reg.slope;
          vo = vI + (ed.perLb * reg.se) ** 2 + (reg.slope * ed.perLb * ed.relSd) ** 2;
          vo *= 1 + 2 * (days.filter((x) => disturbed.has(x)).length / days.length);
        }
        // Provisional windows barely move the estimate (§12: don't act on too little data).
        const pre = confidenceOf({ nDays: days.length, nL, cov, nW: pts.length, span: reg?.span, sd: 0 });
        if (vo && pre === 'insufficient') vo *= 4;
        let m = pr.mean;
        let v = pr.sd ** 2;
        if (obs != null && Number.isFinite(obs)) {
          const pv = 1 / (1 / v + 1 / vo);
          m = pv * (pr.mean / v + obs / vo);
          v = pv;
        }
        const sd = Math.sqrt(v);
        series.push({
          date: d, tdee: m, sd, lo: m - 1.28 * sd, hi: m + 1.28 * sd, obs, prior: pr.mean, intake, nL, nW: pts.length,
          cov, state: confidenceOf({ nDays: days.length, nL, cov, nW: pts.length, span: reg?.span, sd }),
        });
      }
    }
    const pr0 = prior(state, refW);
    const last = series[series.length - 1];
    const base = last || { tdee: pr0.mean, sd: pr0.sd, state: 'insufficient', nL: 0, nW: 0, cov: 0 };
    const act = activityAdjustment(state, refW, end);
    const cur = base.tdee + act.adj;
    const current = {
      tdee: cur, sd: base.sd, lo: cur - 1.28 * base.sd, hi: cur + 1.28 * base.sd, state: base.state,
      activityAdj: act.adj, activitySource: act.source, activity: act.activity, nL: base.nL, nW: base.nW, cov: base.cov,
      display: round(cur, 25), displayLo: round(cur - 1.28 * base.sd, 25), displayHi: round(cur + 1.28 * base.sd, 25),
    };
    return { series, current, prior: pr0 };
  });
}
// Old name, same idea.
export function expenditureSeries(state) {
  const m = expenditureModel(state);
  return { prior: m.prior.mean, series: m.series, current: m.current.tdee };
}

// §12 Structured data quality over the last 28 days.
export function dataQuality(state, end = addDays(today(), -1)) {
  const days = dateRange(addDays(end, -27), end).filter((d) => d >= firstDate(state));
  const rr = refRmr(state);
  const info = days.map((d) => dayInfo(state, d, rr));
  const ctx = contextSet(state);
  const inWin = new Set(days);
  return {
    days: days.length,
    logged: info.filter(counts).length,
    partial: info.filter((x) => x.status === 'partial').length,
    suspect: info.filter((x) => x.status === 'suspect').length,
    weighed: days.filter((d) => state.weights[d] != null).length,
    outliers: trendModel(state).filter((x) => x.outlier && inWin.has(x.date)).length,
    disturbed: days.filter((d) => ctx.has(d)).length,
    state: expenditureModel(state).current.state,
  };
}

// ---- §9 Goals ----
export const GOALS = {
  lose: { label: 'Lose weight', title: 'Weight Loss Goal', sign: -1 },
  maintain: { label: 'Maintain weight', title: 'Maintenance Goal', sign: 0 },
  gain: { label: 'Gain weight', title: 'Weight Gain Goal', sign: 1 },
  recomp: { label: 'Recomposition', title: 'Recomposition Goal', sign: -1 },
};
export const RATE_LIMITS = { lose: [0.1, 1], gain: [0.05, 0.5], recomp: [0, 0.25], maintain: [0, 0] };
export const RATE_PRESETS = {
  lose: [[0.25, 'Gentle'], [0.5, 'Standard'], [0.75, 'Faster'], [1, 'Fastest']],
  gain: [[0.1, 'Slow'], [0.25, 'Standard'], [0.5, 'Faster']],
  recomp: [[0, 'Maintenance'], [0.15, 'Slight deficit'], [0.25, 'Small deficit']],
  maintain: [[0, 'Maintain']],
};
// Slower for leaner or highly trained people (§9).
export function recommendedRate(state, type) {
  const bf = latestBodyFat(state)?.pct;
  const lean = bf != null && bf < (state.profile.sex === 'female' ? 22 : 13);
  const lift = state.profile.liftExp;
  if (type === 'lose') return lean || lift === 'advanced' ? 0.35 : 0.5;
  if (type === 'gain') return lift === 'advanced' ? 0.15 : lift === 'none' || lift === 'beginner' ? 0.35 : 0.25;
  if (type === 'recomp') return 0.1;
  return 0;
}
export function rateLabel(type, pct, rec) {
  const ps = RATE_PRESETS[type] || RATE_PRESETS.maintain;
  let best = ps[0];
  for (const p of ps) if (Math.abs(p[0] - pct) < Math.abs(best[0] - pct)) best = p;
  return rec != null && Math.abs(pct - rec) < 0.03 ? `${best[1]} (Recommended)` : best[1];
}
export const weeklyLb = (type, pct, weightLb) => ((GOALS[type]?.sign ?? 0) * (pct || 0) * weightLb) / 100;

// §13 Safety screens: these route to professional support instead of adult deficit defaults.
export function safety(state) {
  const p = state.profile || {};
  const sf = p.safety || {};
  const reasons = [];
  if (ageOf(p) < 18) reasons.push('under18');
  if (sf.pregnant === 'yes') reasons.push('pregnancy');
  if (sf.ed === 'yes') reasons.push('eating');
  const medical = sf.medical === 'yes';
  return { maintainOnly: reasons.length > 0, reasons, medical, maxRate: medical ? 0.5 : null, cap: medical ? 100 : 150 };
}
export const SAFETY_TEXT = {
  under18: 'Forge’s calorie coaching is built for adults. If you’re under 18, please plan any changes with a doctor or registered dietitian.',
  pregnancy: 'Energy needs change quickly during pregnancy and breastfeeding. Please set any calorie goal with your doctor or a registered dietitian.',
  eating: 'With an eating-disorder history, calorie targets can do more harm than good. Please work with a clinician on any goal. Forge will only show maintenance.',
  medical: 'Because a medical condition or medication affects your weight, Forge keeps changes small. Check any goal with your clinician.',
};

export function calorieFloor(state, weightLb) {
  return Math.max(1200, Math.floor(rmr(state.profile, weightLb) / 50) * 50);
}

// §9 Target = adaptive expenditure + planned adjustment, within guardrails.
export function planCalories(state, { type, ratePct, tdee, weightLb }) {
  const sf = safety(state);
  const t = sf.maintainOnly ? 'maintain' : type;
  const pct = sf.maxRate != null ? Math.min(ratePct, sf.maxRate) : ratePct;
  const ed = energyDensity(state, weightLb);
  let adj = (weeklyLb(t, pct, weightLb) * ed.perLb) / 7;
  const notes = [];
  if (adj < -0.25 * tdee) { adj = -0.25 * tdee; notes.push('capped'); } else if (adj < -0.2 * tdee) notes.push('large');
  if (adj > 0.15 * tdee) { adj = 0.15 * tdee; notes.push('capped'); }
  let kcal = tdee + adj;
  const floor = calorieFloor(state, weightLb);
  if (kcal < floor) { kcal = floor; notes.push('floor'); }
  kcal = round(kcal, 25);
  return { kcal, adj: kcal - tdee, floor, notes, perLb: ed.perLb, lbPerWeek: ((kcal - tdee) * 7) / ed.perLb, maintainOnly: sf.maintainOnly };
}

// Expected finish as a range (§17: no overconfident dates). Percent-of-body-weight rates shrink in
// pounds as you get lighter, so the weeks are compounded; the late end assumes 70% of the pace.
export function goalEta(state, goal = state.goal, weightLb = latestTrend(state)) {
  const gw = goal?.goalWeight;
  if (!weightLb || !gw || !['lose', 'gain'].includes(goal.type) || !goal.ratePct) return null;
  const sign = GOALS[goal.type].sign;
  if ((sign < 0 && gw >= weightLb) || (sign > 0 && gw <= weightLb)) return { reached: true };
  const r = goal.ratePct / 100;
  const weeks = (f) => Math.log(gw / weightLb) / Math.log(1 + sign * r * f);
  const early = weeks(1);
  const late = weeks(0.7);
  return {
    reached: false, weeks: early, weeksLate: late,
    date: addDays(today(), Math.round(early * 7)), dateLate: addDays(today(), Math.round(late * 7)),
  };
}

// ---- §10 Macros: protein first, a fat guardrail, carbs get the rest ----
export const DIET_STYLES = {
  balanced: { label: 'Balanced', hint: 'An even mix of carbs and fat' },
  lowfat: { label: 'Low-fat', hint: 'Less fat, so more room for carbs' },
  lowcarb: { label: 'Low-carb', hint: 'Fewer carbs, more fat' },
  keto: { label: 'Keto', hint: 'Carbs kept very low (about 30 g), the rest from fat' },
};
export const PROTEIN_LEVELS = [
  { key: 'low', v: 0.7, label: 'Low', hint: 'The low end of the useful range (0.7 g per lb)' },
  { key: 'moderate', v: 0.8, label: 'Moderate', hint: 'The middle of the range (0.8 g per lb)' },
  { key: 'high', v: 0.9, label: 'High', hint: 'The high end, good while dieting (0.9 g per lb)' },
  { key: 'extra', v: 1.0, label: 'Extra high', hint: 'The most Forge suggests (1.0 g per lb)' },
];
export const TRAINING = {
  none: { label: 'None or light activity' }, lifting: { label: 'Lifting' }, cardio: { label: 'Cardio' }, both: { label: 'Cardio and lifting' },
};

export function proteinBaseWeight(state, weightLb, base = state.program?.proteinBase) {
  const bf = latestBodyFat(state);
  // On lean mass: the weight you'd be at 15% body fat. Only when a body-fat value exists.
  if (base === 'lean' && bf) return (weightLb * (1 - bf.pct / 100)) / 0.85;
  return weightLb;
}

export function allocateMacros({
  kcal, weightLb, refWeightLb, diet = 'balanced', proteinPerLb = 0.8, training = 'lifting',
}) {
  const endurance = training === 'cardio' || training === 'both';
  let protein = round(proteinPerLb * (refWeightLb || weightLb), 5);
  protein = Math.min(protein, round((0.4 * kcal) / 4, 5));
  const rest = kcal - protein * 4;
  const minFat = Math.max(0.25 * weightLb, (0.2 * kcal) / 9);
  let fat;
  let carbs;
  if (diet === 'keto') { carbs = 30; fat = (rest - carbs * 4) / 9; } else if (diet === 'lowcarb') {
    carbs = (0.2 * kcal) / 4;
    fat = (rest - carbs * 4) / 9;
  } else {
    const pct = diet === 'lowfat' ? 0.2 : endurance ? 0.25 : 0.3;
    fat = Math.max(minFat, (pct * kcal) / 9);
    carbs = (rest - fat * 9) / 4;
  }
  if (carbs < 0) { carbs = 0; fat = Math.max(0, rest / 9); }
  fat = round(fat, 5);
  carbs = diet === 'keto' ? 30 : Math.max(0, round((kcal - protein * 4 - fat * 9) / 4, 5));
  const sumKcal = protein * 4 + carbs * 4 + fat * 9;
  return { kcal, protein, fat, carbs, fiber: round((14 * kcal) / 1000), sumKcal };
}

// ---- Programs: coached (adaptive) or manual, even or shifted across the week ----
export const DOW_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
export function defaultProgram() {
  return {
    mode: 'coached', diet: 'balanced', training: 'lifting', proteinPerLb: 0.8, proteinBase: 'weight',
    distribution: 'even', highDays: [], shiftPct: 0.15, avgKcal: null, manual: null, start: today(), lastChange: today(),
  };
}

// One week of targets indexed by weekday (0 = Sunday).
export function weekPlan(state, program = state.program, weightLb = latestTrend(state) || state.profile.startWeight || 170) {
  if (!program) return null;
  if (program.mode === 'manual' && program.manual) {
    return [0, 1, 2, 3, 4, 5, 6].map((wd) => {
      const m = program.manual.days?.[wd] || program.manual.all;
      return { ...m, fiber: round((14 * m.kcal) / 1000) };
    });
  }
  const avg = program.avgKcal || 2000;
  const ctx = {
    weightLb, refWeightLb: proteinBaseWeight(state, weightLb, program.proteinBase), diet: program.diet,
    proteinPerLb: program.proteinPerLb, training: program.training,
  };
  const base = allocateMacros({ ...ctx, kcal: avg });
  const hd = (program.highDays || []).filter((d) => d >= 0 && d <= 6);
  if (program.distribution !== 'shift' || !hd.length || hd.length === 7) return [0, 1, 2, 3, 4, 5, 6].map(() => ({ ...base }));
  const floor = calorieFloor(state, weightLb);
  const k = hd.length;
  let high = avg * (1 + (program.shiftPct || 0.15));
  let low = (7 * avg - k * high) / (7 - k);
  if (low < floor) { low = floor; high = (7 * avg - (7 - k) * low) / k; }
  // Protein and fat stay put; carbs carry the difference (§10, periodized carbohydrate).
  const day = (kc) => {
    const kcal = round(kc, 25);
    const carbs = Math.max(0, round((kcal - base.protein * 4 - base.fat * 9) / 4, 5));
    return {
      kcal, protein: base.protein, fat: base.fat, carbs, fiber: round((14 * kcal) / 1000), sumKcal: base.protein * 4 + base.fat * 9 + carbs * 4,
    };
  };
  return [0, 1, 2, 3, 4, 5, 6].map((wd) => day(hd.includes(wd) ? high : low));
}

// Targets for a date: from the program that was running then.
export function programOn(state, d) {
  const hist = state.programHistory || [];
  let p = null;
  for (const h of hist) if (h.from <= d) p = h;
  return p || hist[0] || state.program || null;
}
export function targetsOn(state, d = today()) {
  return cached(state, `tg:${d}`, () => {
    const p = programOn(state, d);
    if (!p) return state.targets || null;
    const tr = trendOn(state, d);
    const plan = weekPlan(state, p, tr?.trend || latestTrend(state) || state.profile.startWeight || 170);
    return plan ? { ...plan[weekday(d)], date: d } : null;
  });
}

// Save the program and keep a dated copy so past days keep the targets they had.
export function commitProgram(state, patch = {}, { routine = false } = {}) {
  const t = today();
  state.program = { ...(state.program || defaultProgram()), ...patch };
  if (!routine) state.program.lastChange = t;
  const snap = { ...state.program, from: t };
  state.programHistory = [...(state.programHistory || []).filter((h) => h.from !== t), snap].sort((a, b) => (a.from < b.from ? -1 : 1));
  syncTargets(state);
}

// Coached starting target for a goal from the current expenditure estimate.
export function startingPlan(state, goal = state.goal, program = state.program) {
  const w = latestTrend(state) || state.profile.startWeight || 170;
  const exp = expenditureModel(state).current;
  const plan = planCalories(state, { type: goal.type, ratePct: goal.ratePct, tdee: exp.tdee, weightLb: w });
  const week = weekPlan(state, { ...(program || defaultProgram()), mode: 'coached', avgKcal: plan.kcal }, w);
  return {
    ...plan, tdee: exp.tdee, tdeeLo: exp.lo, tdeeHi: exp.hi, state: exp.state, week, weightLb: w,
  };
}

// Keep the old `state.targets` (today's numbers) for screens that read it directly.
export function syncTargets(state) {
  bust(state);
  const tg = targetsOn(state, today());
  if (tg) {
    const exp = expenditureModel(state).current;
    state.targets = {
      ...tg, expenditure: round(exp.tdee, 25), weeklyLb: weeklyLb(state.goal.type, state.goal.ratePct, latestTrend(state) || 170), date: state.program?.lastChange || today(),
    };
  }
}

// ---- §11 Weekly check-in: a cautious feedback controller ----
export function nextCheckIn(state) {
  const day = Number(state.goal?.checkInDay ?? 1);
  const last = [...(state.checkIns || [])].reverse().find((c) => c.type !== 'start')?.date
    || state.program?.start || today();
  let d = addDays(last, 5);
  while (weekday(d) !== day) d = addDays(d, 1);
  return d;
}
export const checkInDue = (state) => !!(state.onboarded && state.program && !state.settings?.pauseCoaching && today() >= nextCheckIn(state));

// Goal band around the target rate (lb/week), wider for small targets (§11 deadband).
export function goalBand(type, targetLbWk, weightLb) {
  if (type === 'maintain' || (type === 'recomp' && !targetLbWk)) {
    const h = Math.max(0.2, 0.0015 * weightLb);
    return [-h, h];
  }
  if (type === 'gain') {
    const h = Math.max(0.15, 0.5 * targetLbWk);
    return [targetLbWk - h, targetLbWk + 1.2 * h];
  }
  const h = Math.max(0.2, 0.35 * Math.abs(targetLbWk));
  return [targetLbWk - h, targetLbWk + h];
}

// Strength across lifts you repeated in the last 4 weeks: average % change in estimated 1RM.
export function performanceTrend(state, end = today()) {
  const from = addDays(end, -27);
  const by = {};
  for (const meso of state.training?.mesocycles || []) {
    for (const s of Object.values(meso.sessions || {})) {
      if (s.status !== 'done' || s.isDeload || !s.date || s.date < from || s.date > end) continue;
      for (const ex of s.exercises || []) {
        const best = Math.max(0, ...(ex.sets || []).filter((x) => x.done && x.reps > 0 && x.w > 0)
          .map((x) => x.w * (1 + (x.reps + (x.rir ?? s.rir ?? 2)) / 30)));
        if (best > 0) (by[ex.exerciseId] = by[ex.exerciseId] || []).push([s.date, best]);
      }
    }
  }
  const changes = [];
  for (const xs of Object.values(by)) {
    if (xs.length < 3) continue;
    xs.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const first = mean(xs.slice(0, 2).map((x) => x[1]));
    const last = mean(xs.slice(-2).map((x) => x[1]));
    changes.push((last - first) / first);
  }
  return changes.length >= 2 ? { change: mean(changes), lifts: changes.length } : null;
}

function recoveryLowDays(state, end) {
  let low = 0;
  for (const d of dateRange(addDays(end, -6), end)) {
    const r = state.health?.days?.[d];
    if (!r) continue;
    const bad = (r.sleep != null && r.sleep < (state.tracking?.sleep || 7) - 1.5) || (r.energy != null && r.energy <= 2);
    if (bad) low += 1;
  }
  return low;
}

export const REASONS = {
  legacy: 'Earlier version of Forge',
  insufficient: 'Not enough data yet',
  within: 'On track',
  hold: 'Too soon after the last change',
  adherence: 'Intake differed from the plan',
  logging: 'Logs look incomplete',
  context: 'Unusual week',
  performance: 'Protecting performance',
  down: 'Target lowered',
  up: 'Target raised',
  small: 'Change too small to matter',
  manual: 'Manual program',
  paused: 'Coaching paused',
};

// Decide this week's check-in without changing anything. commitCheckIn applies it.
export function reviewCheckIn(state, { at = today() } = {}) {
  const end = addDays(at, -1);
  const p = state.program;
  const g = state.goal;
  const w = latestTrend(state) || state.profile.startWeight || 170;
  const exp = expenditureModel(state).current;
  const q = dataQuality(state, end);
  const plan = p ? weekPlan(state) : null;
  const old = p?.mode === 'manual' ? Math.round(mean(plan.map((x) => x.kcal))) : p?.avgKcal;
  const base = {
    date: at, type: 'weekly', mode: p?.mode, model: MODEL_VERSION, oldKcal: old, newKcal: old, delta: 0,
    tdee: round(exp.tdee, 25), tdeeLo: round(exp.lo, 25), tdeeHi: round(exp.hi, 25), confidence: exp.state,
    weighIns: q.weighed, logged: q.logged, windowDays: q.days, partial: q.partial, suspect: q.suspect,
    goalType: g.type, trendWeight: w, notes: [],
  };
  // Observed rate: a 21-day window when possible (§11), 14 days at minimum.
  const rate = weightRate(state, 21, end) || weightRate(state, 14, end);
  const target = weeklyLb(g.type, g.ratePct, w);
  const band = goalBand(g.type, target, w);
  Object.assign(base, {
    targetRate: target, band,
    observedRate: rate ? rate.slope * 7 : null, observedSe: rate ? rate.se * 7 : null, evidenceDays: rate?.days || null,
    window: rate ? [rate.from, rate.to] : [addDays(end, -20), end],
  });
  // Intake vs plan over the evidence window.
  const from = base.window[0];
  const rr = rmr(state.profile, w);
  const ds = dateRange(from, end).filter((d) => counts(dayInfo(state, d, rr)));
  const intake = ds.length ? mean(ds.map((d) => entryTotals(state.foodLog[d]).kcal)) : null;
  const planned = ds.length ? mean(ds.map((d) => targetsOn(state, d)?.kcal || old || 0)) : null;
  base.avgIntake = intake != null ? Math.round(intake) : null;
  base.avgTarget = planned ? Math.round(planned) : null;
  const act = activityState(state, end);
  if (act.steps.dev != null && act.steps.base && Math.abs(act.steps.dev) > 0.3 * act.steps.base) base.notes.push('activity');
  if (act.watch.dev != null && Math.abs(act.watch.dev) > 250) base.notes.push('watch');
  const done = (reason, extra = {}) => ({ ...base, reason, ...extra });

  if (state.settings?.pauseCoaching) return done('paused');
  if (!p || p.mode === 'manual') return done('manual');
  const sf = safety(state);
  // 1. Data sufficiency first.
  if (exp.state === 'insufficient' || !rate) return done('insufficient');
  const obs = base.observedRate;
  // Losing much faster than 1.25% a week is a safety signal on its own (§13).
  const rapid = obs < -0.0125 * w;
  if (rapid) base.notes.push('rapid');
  // 2. Inside the goal band, allowing for the uncertainty in the measured rate: no change.
  const se = base.observedSe;
  const inBand = obs + se >= band[0] && obs - se <= band[1];
  if (inBand && !rapid) return done('within');
  // 3. Hold period: no routine change within 14 days of the last one.
  const since = p.lastChange ? diffDays(p.lastChange, at) : 99;
  if (since < 14 && !rapid) return done('hold', { holdUntil: addDays(p.lastChange, 14) });
  // 4. Adherence and logging before reading slow progress as low expenditure.
  if (!rapid && (q.logged / Math.max(1, q.days) < 0.7 || q.suspect >= 4)) return done('logging');
  if (!rapid && intake != null && planned && Math.abs(intake - planned) > 0.12 * planned) return done('adherence');
  // 5. Disturbances.
  if (!rapid && q.disturbed >= 4) return done('context');
  // 6. Size the change: Δkcal = Kp × (target − observed), Kp at 60% of the energy in that rate.
  const ed = energyDensity(state, w);
  const kp = (0.6 * ed.perLb) / 7;
  const cap = exp.state === 'established' ? sf.cap : Math.min(100, sf.cap);
  let delta = kp * (target - obs);
  if (rapid) delta = Math.max(delta, 100);
  delta = round(clamp(delta, -cap, cap), 25);
  // 7. Performance and recovery: don't cut further while lifts are sliding or recovery is poor.
  const perf = performanceTrend(state, end);
  const lowRec = recoveryLowDays(state, end);
  if (delta < 0 && ((perf && perf.change < -0.04) || lowRec >= 4)) {
    return done('performance', { perf: perf && perf.change < -0.04 ? perf.change : null, lowRecovery: lowRec });
  }
  if (Math.abs(delta) < 50) return done('small');
  const floor = calorieFloor(state, w);
  let next = old + delta;
  if (delta < 0) next = Math.max(next, floor, round(exp.tdee * 0.75, 25));
  if (delta > 0 && g.type === 'gain') next = Math.min(next, round(exp.tdee * 1.15, 25));
  next = round(next, 25);
  delta = next - old;
  if (Math.abs(delta) < 25) return done('small');
  return done(delta < 0 ? 'down' : 'up', { newKcal: next, delta, rapid });
}

export function commitCheckIn(state, ci) {
  const rec = { ...ci, id: `${ci.date}-${(state.checkIns || []).length}`, seen: true };
  state.checkIns = [...(state.checkIns || []), rec];
  if (ci.delta && state.program?.mode === 'coached') commitProgram(state, { avgKcal: ci.newKcal });
  else syncTargets(state);
  return rec;
}

// §17 Short, evidence-based explanations, including when nothing changes.
const lbw = (x) => `${x > 0 ? '+' : x < 0 ? '−' : ''}${Math.abs(Math.round(x * 100) / 100).toFixed(2)} lb a week`;
export function explain(ci) {
  const win = ci.evidenceDays ? `${ci.evidenceDays}-day` : 'recent';
  const obs = ci.observedRate != null ? `Your ${win} weight trend is ${lbw(ci.observedRate)}` : '';
  const tgt = `your goal is ${ci.goalType === 'maintain' ? 'to hold steady' : lbw(ci.targetRate)}`;
  const n = (x) => (x ?? 0).toLocaleString();
  switch (ci.reason) {
    case 'legacy': return `Check-in from an earlier version of Forge. Expenditure was about ${n(Math.round(ci.tdee || 0))} cal${ci.newKcal ? `, and your target was set to ${n(ci.newKcal)} cal` : ''}.`;
    case 'paused': return 'Coaching is paused, so your targets stay as they are.';
    case 'manual': return `You're on a manual program, so Forge doesn't change your targets.${obs ? ` ${obs}, and ${tgt}.` : ''}`;
    case 'insufficient': return `There isn't enough data to judge yet: ${ci.weighIns} weigh-ins and ${ci.logged} complete food days in the last ${ci.windowDays} days. Your targets stay the same. Weighing in most mornings and logging whole days will get things moving.`;
    case 'within': return `${obs}, and ${tgt}. That's inside your target range, so the plan stays the same. Day-to-day scale changes are normal.`;
    case 'hold': return `${obs}. Your targets changed recently, so Forge waits until ${ci.holdUntil} before changing them again. That gives the last change time to show.`;
    case 'logging': return `${obs}, but only ${ci.logged} of the last ${ci.windowDays} days look fully logged. Rather than guess, the plan stays the same. Mark days you know are incomplete so they're left out.`;
    case 'adherence': return `${obs}. Your intake averaged ${n(ci.avgIntake)} cal against a plan of ${n(ci.avgTarget)}, so the gap is about intake, not your expenditure. The plan stays the same.`;
    case 'context': return `${obs}, but several days were tagged as unusual (travel, illness and so on), and those can move the scale without any fat change. The plan stays the same this week.`;
    case 'performance': return `${obs}, which is slower than planned. ${ci.perf != null ? `Your lifts are down about ${Math.round(-ci.perf * 100)}%` : 'Your recovery has been low'} lately, so Forge isn't cutting calories further this week. Sleep, stress and programming can explain this too.`;
    case 'small': return `${obs}, close enough to the plan that a change would be smaller than the noise. Your targets stay the same.`;
    case 'down': return `${obs}, and ${tgt}. Your logging was consistent, so your daily average target goes down ${n(Math.abs(ci.delta))} cal to ${n(ci.newKcal)}. Forge will reassess in two weeks.`;
    case 'up': return ci.rapid
      ? `${obs}, faster than is wise. Your daily average target goes up ${n(ci.delta)} cal to ${n(ci.newKcal)}. If you're losing weight you didn't plan to, or feel dizzy or unusually tired, check in with a doctor.`
      : `${obs}, and ${tgt}. Your daily average target goes up ${n(ci.delta)} cal to ${n(ci.newKcal)}. Forge will reassess in two weeks.`;
    default: return '';
  }
}

// Called at launch: fills in today's targets from the program.
export function runCheckInIfDue(state) {
  if (state.program) syncTargets(state);
  return null;
}
export function retarget(state) { syncTargets(state); }

// ---- Cache: models are recomputed once per data change and day ----
const caches = new WeakMap();
function cached(state, key, fn) {
  const k = `${state._rev}|${today()}`;
  let c = caches.get(state);
  if (!c || c.k !== k) { c = { k, v: {} }; caches.set(state, c); }
  if (!(key in c.v)) c.v[key] = fn();
  return c.v[key];
}
function bust(state) { caches.delete(state); }

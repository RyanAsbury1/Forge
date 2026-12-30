// Health data you enter yourself (or paste from an Apple Health Shortcut): water, sleep, steps,
// resting heart rate, HRV, energy, body fat, VO2 max and cardio sessions, plus the recovery signal
// built from them. Web apps can't read Apple Health or Health Connect directly.
import {
  today, addDays, mean, round, uid,
} from './lib.js';

export const METRICS = {
  rhr: { label: 'Resting Heart Rate', short: 'Resting HR', unit: 'bpm', icon: 'heart', color: '#34c68e' },
  hrv: { label: 'HRV', short: 'HRV', unit: 'ms', icon: 'pulse', color: '#34c68e' },
  bodyFat: { label: 'Body Fat %', short: 'Body fat', unit: '%', icon: 'bodyfat', color: '#c9b8ff' },
  cardio: { label: 'Cardio', short: 'Cardio', unit: 'min', icon: 'cardio', color: '#34c68e' },
  vo2: { label: 'VO2 Max', short: 'VO₂ max', unit: '', icon: 'vo2', color: '#34c68e' },
  watchKcal: { label: 'Watch Calories', short: 'Watch calories', unit: 'cal', icon: 'flame', color: '#ff8a4c' },
};

export const CARDIO_TYPES = [
  ['walk', 'Walk'], ['run', 'Run'], ['cycle', 'Cycle'], ['row', 'Row'], ['elliptical', 'Elliptical'],
  ['stairs', 'Stairs'], ['swim', 'Swim'], ['hiit', 'HIIT'], ['sport', 'Sport'], ['other', 'Other'],
];

export const defaultTracking = () => ({
  water: 90, sleep: 7, steps: 7500, glass: 8,
  metrics: { rhr: true, hrv: true, bodyFat: false, cardio: true, vo2: true, watchKcal: true },
  shortcut: false,
});
export const defaultHealth = () => ({ days: {}, bodyFat: {}, vo2: {}, cardio: [] });

// About half your body weight in ounces, rounded to 5.
export const suggestedWater = (weightLb) => (weightLb ? Math.max(48, round(weightLb * 0.55, 5)) : 90);

export const tracking = (s) => s.tracking || defaultTracking();
export const on = (s, key) => !!tracking(s).metrics?.[key];
export const healthDay = (s, d) => s.health?.days?.[d] || {};

export function setDay(s, d, patch) {
  s.health = s.health || defaultHealth();
  const cur = { ...(s.health.days[d] || {}) };
  for (const [k, v] of Object.entries(patch)) {
    if (v == null || v === '' || Number.isNaN(v)) delete cur[k]; else cur[k] = v;
  }
  if (Object.keys(cur).length) s.health.days[d] = cur; else delete s.health.days[d];
}
export function addWater(s, oz, d = today()) {
  const cur = healthDay(s, d).water || 0;
  setDay(s, d, { water: Math.max(0, round(cur + oz, 0.1)) || null });
}
export function setDated(s, key, d, v) {
  s.health = s.health || defaultHealth();
  s.health[key] = s.health[key] || {};
  if (v == null) delete s.health[key][d]; else s.health[key][d] = v;
}
export function addCardio(s, c) {
  s.health = s.health || defaultHealth();
  const row = { id: c.id || uid(), date: c.date || today(), type: c.type || 'other', minutes: c.minutes, hr: c.hr || null };
  s.health.cardio = [...s.health.cardio.filter((x) => x.id !== row.id), row].sort((a, b) => (a.date < b.date ? -1 : 1));
}
export const removeCardio = (s, id) => { s.health.cardio = s.health.cardio.filter((x) => x.id !== id); };

// Values of one daily metric over a date range: [{ date, v }].
export function series(s, key, from, to = today()) {
  const out = [];
  for (const [d, row] of Object.entries(s.health?.days || {})) {
    if (d >= from && d <= to && row[key] != null) out.push({ date: d, v: row[key] });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}
export function datedSeries(s, key) {
  return Object.entries(s.health?.[key] || {}).map(([date, v]) => ({ date, v })).sort((a, b) => (a.date < b.date ? -1 : 1));
}
export const latestDated = (s, key, upTo = today()) => {
  const xs = datedSeries(s, key).filter((x) => x.date <= upTo);
  return xs.length ? xs[xs.length - 1] : null;
};
export const avgOf = (s, key, from, to) => {
  const xs = series(s, key, from, to).map((x) => x.v);
  return xs.length ? mean(xs) : null;
};

// Recovery: today's sleep, resting HR, HRV and energy against your own 2-week normal.
// "low" when two or more are off at once; "fair" with one; "good" otherwise.
export function recoveryFor(s, d = today()) {
  const row = healthDay(s, d);
  const tr = tracking(s);
  const prev = (key) => series(s, key, addDays(d, -15), addDays(d, -1)).map((x) => x.v);
  const flags = [];
  let checked = 0;
  if (row.sleep != null) {
    checked += 1;
    if (row.sleep < tr.sleep - 1) flags.push({ key: 'sleep', text: `You slept ${fmtH(row.sleep)}, under your ${fmtH(tr.sleep)} target.` });
  }
  if (row.rhr != null && on(s, 'rhr')) {
    checked += 1;
    const base = prev('rhr');
    if (base.length >= 5) {
      const m = median(base);
      if (row.rhr >= m + 5) flags.push({ key: 'rhr', text: `Your resting heart rate is ${Math.round(row.rhr - m)} bpm above normal.` });
    }
  }
  if (row.hrv != null && on(s, 'hrv')) {
    checked += 1;
    const base = prev('hrv');
    if (base.length >= 5) {
      const m = mean(base);
      if (row.hrv < m * 0.85) flags.push({ key: 'hrv', text: 'Your HRV is lower than normal.' });
    }
  }
  if (row.energy != null) {
    checked += 1;
    if (row.energy <= 2) flags.push({ key: 'energy', text: `You rated your energy ${row.energy} out of 5.` });
  }
  if (!checked) return null;
  const status = flags.length >= 2 ? 'low' : flags.length === 1 ? 'fair' : 'good';
  return { status, flags, checked };
}
// Several low-recovery days lately: time to think about an earlier deload.
export function recoveryTrend(s, d = today()) {
  let low = 0;
  let days = 0;
  for (let i = 0; i < 7; i += 1) {
    const r = recoveryFor(s, addDays(d, -i));
    if (r) { days += 1; if (r.status === 'low') low += 1; }
  }
  return { low, days, deload: low >= 3 };
}

const median = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
export const fmtH = (h) => {
  if (h == null) return '–';
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60);
  return mm ? `${hh}h ${mm}m` : `${hh} h`;
};

// ---- Apple Health Shortcut: parse the text it copies ----
// Accepts "forge steps=8123 sleep=7.4 rhr=56 hrv=48 weight=171.2 bodyfat=18.2 vo2=44.1 active=640 restingenergy=1780",
// with any separators, decimal commas, and units (e.g. "7.4 hr", "56 bpm") after the numbers.
const KEYS = {
  steps: 'steps', step: 'steps', stepcount: 'steps', sleep: 'sleep', sleepanalysis: 'sleep',
  rhr: 'rhr', resting: 'rhr', restinghr: 'rhr', restingheartrate: 'rhr', hrv: 'hrv', heartratevariability: 'hrv',
  weight: 'weight', bodymass: 'weight', bodyfat: 'bodyFat', bodyfatpercentage: 'bodyFat', fat: 'bodyFat', bf: 'bodyFat', vo2: 'vo2', vo2max: 'vo2',
  // Apple Watch energy (yesterday's totals): active + resting = the total Apple Fitness shows.
  active: 'activeKcal', activeenergy: 'activeKcal', activeenergyburned: 'activeKcal', activecalories: 'activeKcal', move: 'activeKcal',
  restingenergy: 'restingKcal', basalenergy: 'restingKcal', basalenergyburned: 'restingKcal', restingcalories: 'restingKcal',
  total: 'totalKcal', totalenergy: 'totalKcal', totalcalories: 'totalKcal',
};
export function parseHealthText(text) {
  const out = {};
  const re = /([a-z][a-z0-9 _]*?)\s*[:=]\s*(-?\d+(?:[.,]\d+)?)/gi;
  let m;
  while ((m = re.exec(String(text || '')))) {
    // The label may carry leftovers before it ("forge steps", "56 bpm hrv"): try the full label, then drop leading words.
    const words = m[1].toLowerCase().split(/[\s_]+/).filter(Boolean);
    let k = null;
    for (let i = 0; i < words.length && !k; i += 1) k = KEYS[words.slice(i).join('')] || null;
    if (!k) continue;
    let v = parseFloat(m[2].replace(',', '.'));
    if (!Number.isFinite(v)) continue;
    if (k === 'rhr' && v > 250) k = 'restingKcal'; // "resting=1780" is resting energy, not a heart rate
    if (k === 'bodyFat' && v > 0 && v < 1) v *= 100; // Health exports body fat as a fraction
    if (k === 'sleep' && v > 24) v /= 60; // minutes → hours
    out[k] = ['steps', 'rhr', 'hrv', 'activeKcal', 'restingKcal', 'totalKcal'].includes(k) ? Math.round(v) : Math.round(v * 10) / 10;
  }
  return out;
}

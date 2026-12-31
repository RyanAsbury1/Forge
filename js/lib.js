// Shared helpers: UI library re-exports, dates, numbers, ids.
export {
  h, html, render, Component, useState, useEffect, useRef, useMemo, useCallback, useLayoutEffect,
} from './vendor/preact-htm.js';

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// ---- Dates: always local calendar days as 'YYYY-MM-DD' ----
const pad = (n) => String(n).padStart(2, '0');
export const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseYmd = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12); // noon avoids DST edge cases
};
// Tests can pin "today" to replay weeks of check-ins.
let fixedToday = null;
export const setToday = (d) => { fixedToday = d || null; };
export const today = () => fixedToday || ymd(new Date());
export const addDays = (s, n) => {
  const d = parseYmd(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
export const diffDays = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 86400000); // b - a
export const weekday = (s) => parseYmd(s).getDay(); // 0 = Sunday
export const dateRange = (from, to) => {
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const fmtDate = (s, opts = {}) => {
  const d = parseYmd(s);
  const t = today();
  if (!opts.noRelative) {
    if (s === t) return 'Today';
    if (s === addDays(t, -1)) return 'Yesterday';
    if (s === addDays(t, 1)) return 'Tomorrow';
  }
  return `${DOW[d.getDay()]}, ${MON[d.getMonth()]} ${d.getDate()}`;
};
export const fmtShort = (s) => {
  const d = parseYmd(s);
  return `${MON[d.getMonth()]} ${d.getDate()}`;
};

// ---- Numbers ----
export const round = (n, step = 1) => Math.round(n / step) * step;
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const fmt = (n, dp = 0) =>
  n == null || Number.isNaN(n) ? '–' : Number(n).toLocaleString(undefined, {
    minimumFractionDigits: dp, maximumFractionDigits: dp,
  });
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (f(x) || 0), 0);
export const mean = (arr) => (arr.length ? sum(arr) / arr.length : null);
export const num = (v) => {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
export const fmtTime = (sec) => {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

export const cls = (...xs) => xs.filter(Boolean).join(' ');

// ---- Platform ----
const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent || '';
export const isAndroid = /Android/i.test(ua);
export const isIOS = /iPad|iPhone|iPod/.test(ua) || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

// Compact numbers for stats: 1,240 · 12.4k · 1.2M
export const fmtCompact = (n) => {
  if (n == null || Number.isNaN(n)) return '–';
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return Math.round(n).toLocaleString();
};

// Least-squares slope of y over x. Returns null with fewer than 2 points.
export function linreg(points) {
  const n = points.length;
  if (n < 2) return null;
  const mx = mean(points.map((p) => p[0]));
  const my = mean(points.map((p) => p[1]));
  let sxy = 0;
  let sxx = 0;
  for (const [x, y] of points) {
    sxy += (x - mx) * (y - my);
    sxx += (x - mx) ** 2;
  }
  if (sxx === 0) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx };
}

// A light tap of haptic feedback. Android uses the Vibration API. iOS Safari has none, but
// toggling a native switch control plays the system haptic (iOS 18+), so we click a hidden one.
// It only works during a tap or touch handler.
export const haptic = () => {
  try {
    if (navigator.vibrate) { navigator.vibrate(8); return; }
    const label = document.createElement('label');
    label.ariaHidden = 'true';
    label.style.display = 'none';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.setAttribute('switch', '');
    label.appendChild(input);
    document.head.appendChild(label);
    label.click();
    label.remove();
  } catch { /* no haptics */ }
};

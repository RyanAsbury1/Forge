// Appearance: Dark / Light / Match phone, plus Forge's own accent palettes.
// The choice lives in settings.theme and is mirrored to localStorage so the
// next launch paints the right colors before the data store has loaded.

export const PALETTES = [
  { id: 'graphite', name: 'Graphite', a: '#1e1e26', b: '#ececf1' },
  { id: 'forge', name: 'Forge', a: '#5b3cf0', b: '#9c88ff' },
  { id: 'ember', name: 'Ember', a: '#d4451f', b: '#ff9b72' },
  { id: 'tide', name: 'Tide', a: '#1d74e5', b: '#74b4ff' },
  { id: 'jade', name: 'Jade', a: '#0b8762', b: '#52d8a8' },
  { id: 'orchid', name: 'Orchid', a: '#cf3b8c', b: '#ff8bc8' },
  { id: 'solar', name: 'Solar', a: '#e3a500', b: '#ffd45e' },
];
export const MODES = [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match phone']];
export const PAGE_COLOR = { dark: '#0a0a0c', light: '#f2f2f5' };
const KEY = 'forge-theme';

// ---- Custom color: derive the accent family from one picked color ----
const hexToRgb = (h) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(h || '').trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (c) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mixRgb = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const lum = (c) => {
  const f = (v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
};
const W = [255, 255, 255];
const K = [0, 0, 0];
const contrast = (a, b) => { const x = lum(a); const y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
// The darkest surface accent text sits on in Dark mode, and the darkest one in Light mode.
const TEXT_BG = { dark: [0x22, 0x22, 0x2c], light: [0xe9, 0xe9, 0xef] };
// Lighter on dark backgrounds, darker on light ones, until it reads (WCAG 4.5:1 for text).
const readable = (c, mode, target = 4.5) => {
  const to = mode === 'light' ? K : W;
  let out = c;
  for (let t = 0.05; contrast(out, TEXT_BG[mode]) < target && t <= 1; t += 0.05) out = mixRgb(c, to, t);
  return out;
};
// Icons and text drawn on an accent fill: white on deep fills, near-black on light ones.
const inkFor = (fill) => (contrast(fill, W) >= 4 ? '#ffffff' : '#111116');
// The icon color for a two-color swatch, judged at its middle.
export const inkOn = (hexA, hexB = hexA) => { const a = hexToRgb(hexA); const b = hexToRgb(hexB) || a; return a ? inkFor(mixRgb(a, b, 0.5)) : '#ffffff'; };

// Contrast-safe accent text and on-accent colors for any accent, in either mode.
export function themeVars(accentHex, accent2Hex, mode) {
  const a = hexToRgb(accentHex);
  if (!a) return null;
  const base2 = (mode !== 'light' && hexToRgb(accent2Hex)) || (mode === 'light' ? mixRgb(a, K, 0.16) : mixRgb(a, W, 0.42));
  return { '--accent-2': toHex(readable(base2, mode)), '--accent-ink': inkFor(a) };
}

export const isHex = (h) => !!hexToRgb(h);
export const normHex = (h) => { const c = hexToRgb(h); return c ? toHex(c) : null; };

// The CSS variables for a custom accent in a given mode. Very light picks are
// deepened in Light mode and very dark ones lifted in Dark mode so buttons and
// selected states stay visible against the page.
export function customVars(hex, mode) {
  let a = hexToRgb(hex) || [91, 60, 240];
  const gray = Math.max(...a) - Math.min(...a) < 24;
  // Too light for Light mode: deepen it (grays become near-black, like Graphite).
  if (mode === 'light' && lum(a) > 0.55) {
    if (gray) a = [30, 30, 38];
    else { const c = a; for (let t = 0.05; lum(a) > 0.25 && t <= 1; t += 0.05) a = mixRgb(c, K, t); }
  }
  // Too dark for Dark mode: lift it (grays become near-white, like Graphite).
  if (mode !== 'light' && lum(a) < 0.03) {
    if (gray) a = [232, 232, 238];
    else { const c = a; for (let t = 0.05; lum(a) < 0.07 && t <= 1; t += 0.05) a = mixRgb(c, W, t); }
  }
  return {
    '--accent': toHex(a),
    '--accent-3': toHex(mixRgb(a, mode === 'light' ? K : W, 0.22)),
    ...themeVars(toHex(a), null, mode),
  };
}
const CUSTOM_PROPS = ['--accent', '--accent-2', '--accent-3', '--accent-ink'];

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
let current = { mode: 'dark', palette: 'graphite' };

export const resolvedMode = (mode) => (mode === 'system' ? (mq?.matches ? 'light' : 'dark') : mode === 'light' ? 'light' : 'dark');

export function applyTheme(theme) {
  current = { mode: theme?.mode || 'dark', palette: theme?.palette || 'graphite', custom: normHex(theme?.custom) };
  if (current.palette === 'custom' && !current.custom) current.palette = 'graphite';
  const el = document.documentElement;
  const m = resolvedMode(current.mode);
  if (el.dataset.mode !== m) el.dataset.mode = m;
  if (current.palette === 'forge') delete el.dataset.palette;
  else if (el.dataset.palette !== current.palette) el.dataset.palette = current.palette;
  // Start from the stylesheet's palette, then layer the contrast-safe values on top.
  for (const k of CUSTOM_PROPS) el.style.removeProperty(k);
  let vars;
  if (current.palette === 'custom') {
    vars = { dark: customVars(current.custom, 'dark'), light: customVars(current.custom, 'light') };
  } else {
    const cs = getComputedStyle(el);
    vars = { [m]: themeVars(normHex(cs.getPropertyValue('--accent')), normHex(cs.getPropertyValue('--accent-2')), m) };
  }
  if (vars[m]) for (const [k, v] of Object.entries(vars[m])) el.style.setProperty(k, v);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', PAGE_COLOR[m]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', m);
  document.body.style.background = PAGE_COLOR[m];
  try { localStorage.setItem(KEY, JSON.stringify({ ...current, vars, v: 2 })); } catch { /* private mode */ }
}

mq?.addEventListener?.('change', () => { if (current.mode === 'system') applyTheme(current); });

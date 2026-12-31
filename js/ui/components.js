import {
  html, useEffect, useRef, useState, useMemo, cls, render, haptic, isAndroid,
} from '../lib.js';
import { useStore, getPhoto } from '../store.js';

// ---- Hash router with push/pop transitions and scroll memory ----
const routeListeners = new Set();
// Old addresses (the v5 Home Screen icon opens #/today, old quest links, bookmarks) map straight to
// their new screens. Done here, not with a redirect after drawing, so a launch never renders an empty page.
const REDIRECTS = { '/today': '/dash', '/food/add': '/log' };
export function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/dash';
  const [p, qs] = raw.split('?');
  const path = REDIRECTS[p] || p;
  return { path, params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
// Show the new address too, without adding a history step or firing a hashchange.
function tidyHash() {
  const raw = location.hash.replace(/^#/, '');
  const p = raw.split('?')[0];
  if (REDIRECTS[p]) history.replaceState(history.state, '', `#${REDIRECTS[p]}${raw.slice(p.length)}`);
}
tidyHash();
const depth = (p) => p.split('/').filter(Boolean).length;
const scrollMemory = {};
let currentPath = parseRoute().path;
let skipNextAnimation = false;
let navTimer = null;

function setNav(dir) {
  const root = document.documentElement;
  clearTimeout(navTimer);
  if (dir) root.dataset.nav = dir; else delete root.dataset.nav;
  navTimer = setTimeout(() => { delete root.dataset.nav; }, 450);
}

window.addEventListener('hashchange', () => {
  tidyHash();
  const next = parseRoute();
  if (next.path === currentPath) { routeListeners.forEach((l) => l(next)); return; }
  scrollMemory[currentPath] = window.scrollY;
  const d0 = depth(currentPath);
  const d1 = depth(next.path);
  const dir = d1 > d0 ? 'push' : d1 < d0 ? 'pop' : 'tab';
  setNav(skipNextAnimation ? null : dir);
  skipNextAnimation = false;
  const y = dir === 'pop' ? (scrollMemory[next.path] || 0) : 0;
  if (dir !== 'pop') delete scrollMemory[next.path];
  currentPath = next.path;
  routeListeners.forEach((l) => l(next));
  window.scrollTo(0, y);
  requestAnimationFrame(() => { window.scrollTo(0, y); onScroll(); });
});
export function useRoute() {
  const [r, setR] = useState(parseRoute());
  useEffect(() => {
    routeListeners.add(setR);
    // The address may have changed between the first draw and subscribing: catch up.
    const now = parseRoute();
    setR((r) => (r.path === now.path && JSON.stringify(r.params) === JSON.stringify(now.params) ? r : now));
    return () => routeListeners.delete(setR);
  }, []);
  return r;
}
export const go = (path) => { location.hash = path; };
export const back = (fallback = '/dash') => {
  if (history.length > 1) history.back();
  else go(fallback);
};

// ---- Page-level behaviors ----
function onScroll() { document.body.classList.toggle('scrolled', window.scrollY > 12); }
window.addEventListener('scroll', onScroll, { passive: true });

// Hide the dock while the keyboard is up.
const isTextField = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]):not([type=date]), textarea');
document.addEventListener('focusin', (e) => { if (isTextField(e.target)) document.body.classList.add('typing'); });
document.addEventListener('focusout', () => {
  setTimeout(() => { if (!isTextField(document.activeElement)) document.body.classList.remove('typing'); }, 60);
});

// Swipe from the left edge to go back on iPhone. Android has its own system back gesture.
let currentBack = null;
let swipe = null;
const scrollsSideways = (el) => {
  for (let n = el; n && n !== document.body; n = n.parentElement) {
    if (n.scrollWidth > n.clientWidth + 2 && getComputedStyle(n).overflowX !== 'visible') return true;
  }
  return false;
};
document.addEventListener('touchstart', (e) => {
  const t = e.touches[0];
  if (isAndroid || !currentBack || e.touches.length > 1 || t.clientX > 28 || document.querySelector('.sheet-backdrop, .celebrate')) return;
  if (scrollsSideways(e.target)) return;
  const el = document.querySelector('.screen');
  if (!el) return;
  swipe = { x0: t.clientX, y0: t.clientY, dx: 0, v: 0, t: performance.now(), active: false, el };
}, { passive: true });
document.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x0;
  const dy = t.clientY - swipe.y0;
  if (!swipe.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
    if (dx < 10) return;
    swipe.active = true;
    swipe.el.style.transition = 'none';
    swipe.el.classList.add('swipe-shadow');
  }
  e.preventDefault();
  const now = performance.now();
  const nx = Math.max(0, dx);
  swipe.v = (nx - swipe.dx) / Math.max(1, now - swipe.t);
  swipe.dx = nx;
  swipe.t = now;
  swipe.el.style.transform = `translateX(${nx}px)`;
}, { passive: false });
function endSwipe() {
  if (!swipe) return;
  const s = swipe;
  swipe = null;
  if (!s.active) return;
  const w = window.innerWidth;
  s.el.style.transition = 'transform .28s cubic-bezier(.32,.72,0,1)';
  if (s.dx > w * 0.35 || s.v > 0.55) {
    s.el.style.transform = `translateX(${w}px)`;
    const backFn = currentBack;
    setTimeout(() => { skipNextAnimation = true; backFn?.(); }, 200);
  } else {
    s.el.style.transform = '';
    setTimeout(() => { s.el.style.transition = ''; s.el.classList.remove('swipe-shadow'); }, 300);
  }
}
document.addEventListener('touchend', endSwipe);
document.addEventListener('touchcancel', endSwipe);

// Android's back button / gesture closes the top sheet or overlay instead of leaving the screen.
export function useCloseWatcher(active, onClose) {
  const cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => {
    if (!active || typeof window.CloseWatcher !== 'function') return undefined;
    let w;
    try {
      w = new window.CloseWatcher();
      w.onclose = () => cb.current?.();
    } catch { return undefined; }
    return () => w.destroy();
  }, [active]);
}

// ---- Install prompt (Android Chrome and other Chromium browsers) ----
let installEvt = null;
const installListeners = new Set();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvt = e;
  installListeners.forEach((l) => l());
});
window.addEventListener('appinstalled', () => { installEvt = null; installListeners.forEach((l) => l()); });
export function useInstallPrompt() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    installListeners.add(l);
    return () => installListeners.delete(l);
  }, []);
  if (!installEvt) return null;
  return async () => {
    const e = installEvt;
    e.prompt();
    const r = await e.userChoice.catch(() => null);
    installEvt = null;
    installListeners.forEach((l) => l());
    return r?.outcome === 'accepted';
  };
}

// ---- Toast ----
let toastHost = null;
let toastTimer = null;
export function toast(msg) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    document.body.appendChild(toastHost);
  }
  render(null, toastHost);
  render(html`<div class="toast" role="status">${msg}</div>`, toastHost);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => render(null, toastHost), 2600);
}

// ---- Photos (progress photos and the profile picture live as blobs in IndexedDB) ----
export async function resizeImage(file, max = 1400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
export function PhotoImg({ id, style, alt = '' }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    let live = true;
    setSrc(null);
    if (id) getPhoto(id).then((b) => { if (b && live) { url = URL.createObjectURL(b); setSrc(url); } });
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [id]);
  return src ? html`<img src=${src} alt=${alt} style=${style} />` : html`<div style=${`${style || ''};background:var(--surface-2)`}></div>`;
}

// ---- Headers ----
// Root screens: a big title on the left and your profile picture on the right (opens You).
export function ProfileButton() {
  const s = useStore();
  const av = s.profile.avatar;
  return html`<button class="profile-btn" onClick=${() => { haptic(); go('/more'); }} aria-label="You">
    ${av ? html`<${PhotoImg} id=${av} />` : html`<${Glyph} name="person" />`}</button>`;
}
export function TopBar({ title, over, right, profile = true }) {
  useEffect(() => { currentBack = null; });
  return html`<header class="topbar">
    <div class="tb-row">
      <div class="tb-text">${over && html`<div class="tb-over">${over}</div>`}<h1>${title}</h1></div>
      <div class="tb-right">${right}${profile && html`<${ProfileButton} />`}</div>
    </div>
  </header>`;
}

// Pushed screens: a round back button, a centered title, and optional actions.
// backTo "" means "go back in history". Without backTo it renders a plain root header.
// large: a big page title under the bar that hands off to the small centered one as you scroll.
export function Header({ title, backTo, right, sub, large = true }) {
  const isRoot = backTo === undefined;
  const doBack = () => (backTo ? go(backTo) : back());
  useEffect(() => {
    currentBack = isRoot ? null : doBack;
    return () => { if (currentBack === doBack) currentBack = null; };
  });
  if (isRoot) {
    return html`<header class="topbar"><div class="tb-row"><div class="tb-text"><h1>${title}</h1></div><div class="tb-right">${right}</div></div></header>
      ${sub && html`<p class="page-intro">${sub}</p>`}`;
  }
  return html`
    <header class="nav">
      <div class="nav-bar">
        <div class="nav-left"><button class="nav-back" onClick=${doBack} aria-label="Back"><${Icon} name="left" /></button></div>
        <div class=${cls('nav-title', large && 'fade')}>${title}</div>
        <div class="nav-right">${right}</div>
      </div>
    </header>
    ${large ? html`<div class="page-title"><h1>${title}</h1>${sub && html`<p class="page-intro">${sub}</p>`}</div>`
      : sub && html`<p class="page-intro">${sub}</p>`}`;
}

// ---- Bottom sheet: slides up, swipe down, tap outside, or Android back to dismiss ----
let lockCount = 0;
function lockScroll() {
  if (lockCount++ === 0) document.documentElement.style.overflow = 'hidden';
}
function unlockScroll() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0) document.documentElement.style.overflow = '';
}

export function Sheet({ open, onClose, title, children, actions, panel }) {
  const sheetRef = useRef(null);
  const drag = useRef(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    lockScroll();
    return unlockScroll;
  }, [open]);
  const close = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => { onClose?.(); setClosing(false); }, 220);
  };
  useCloseWatcher(open && !closing, close);
  if (!open) return null;
  const onTouchStart = (e) => {
    const el = sheetRef.current;
    drag.current = {
      y0: e.touches[0].clientY, dy: 0, v: 0, t: performance.now(), active: false,
      fromTop: !!e.target.closest('.sheet-top'), atTop: el.scrollTop <= 0,
    };
  };
  const onTouchMove = (e) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.touches[0].clientY - d.y0;
    if (!d.active) {
      if (dy > 8 && (d.fromTop || (d.atTop && sheetRef.current.scrollTop <= 0))) {
        d.active = true;
        sheetRef.current.style.transition = 'none';
        sheetRef.current.style.animation = 'none';
      } else if (Math.abs(dy) > 8) { drag.current = null; return; } else return;
    }
    e.preventDefault();
    const now = performance.now();
    const ny = Math.max(0, dy);
    d.v = (ny - d.dy) / Math.max(1, now - d.t);
    d.dy = ny;
    d.t = now;
    sheetRef.current.style.transform = `translateY(${ny}px)`;
  };
  const onTouchEnd = () => {
    const d = drag.current;
    drag.current = null;
    if (!d?.active) return;
    const el = sheetRef.current;
    if (d.dy > 120 || d.v > 0.6) {
      el.style.transition = 'transform .22s ease-in';
      el.style.transform = 'translateY(100%)';
      setClosing(true);
      setTimeout(() => { onClose?.(); setClosing(false); }, 200);
    } else {
      el.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)';
      el.style.transform = '';
    }
  };
  return html`<div class=${cls('sheet-backdrop', panel && 'panel', closing && 'closing')} onClick=${(e) => e.target === e.currentTarget && close()}>
    <div class=${cls('sheet', panel && 'panel')} role="dialog" aria-modal="true" aria-label=${title} ref=${sheetRef}
      onTouchStart=${onTouchStart} onTouchMove=${onTouchMove} onTouchEnd=${onTouchEnd} onTouchCancel=${onTouchEnd}>
      <div class="sheet-top">
        <div class="grabber"></div>
        <div class="sheet-head">
          <h2 class="grow">${title}</h2>
          ${actions}
          <button class="icon-btn" onClick=${close} aria-label="Close"><${Icon} name="close" /></button>
        </div>
      </div>
      ${children}
    </div>
  </div>`;
}

// options: [value, label] or [value, label, icon]
export function Seg({ options, value, onChange, small }) {
  const icons = options.some((o) => o[2]);
  const at = options.findIndex(([v]) => v === value);
  return html`<div class=${cls('seg', icons && 'icons')} role="tablist" style=${`--n:${options.length};--i:${Math.max(0, at)}`}>
    ${at >= 0 && html`<i class="seg-thumb" aria-hidden="true"></i>`}
    ${options.map(([v, label, icon]) => html`<button role="tab" aria-selected=${v === value}
      class=${cls(v === value && 'on')} style=${small && !icons ? 'min-height:32px' : ''}
      onClick=${() => { if (v !== value) haptic(); onChange(v); }}>${icon && html`<${Icon} name=${icon} />`}${label}</button>`)}
  </div>`;
}

// options: [value, label, count?]. scroll = one horizontally scrolling row.
export function Chips({ options, value, onChange, multi, small, scroll }) {
  const isOn = (v) => (multi ? (value || []).includes(v) : value === v);
  const click = (v) => {
    if (!multi) return onChange(v === value ? null : v);
    const set = new Set(value || []);
    if (set.has(v)) set.delete(v); else set.add(v);
    return onChange([...set]);
  };
  return html`<div class=${cls('chips', scroll && 'scroll')}>
    ${options.map(([v, label, count]) => html`<button class=${cls('chip', isOn(v) && 'on', small && 'sm')}
      aria-pressed=${isOn(v)} onClick=${() => click(v)}>${label}${count != null && html`<span class="count">${count}</span>`}</button>`)}
  </div>`;
}

export function Field({ label, opt, children, hint }) {
  return html`<div class="field"><label>${label}${opt && html` <span class="opt">(${opt})</span>`}</label>${children}${hint && html`<div class="tiny muted" style="padding-left:4px">${hint}</div>`}</div>`;
}

// A native <select> dressed as the mockup's value row: value on the left, chevron on the right.
// options: [value, label]. display: what to show (defaults to the selected label).
export function Picker({ value, options, onChange, display, icon, ariaLabel, right }) {
  const cur = options.find(([v]) => String(v) === String(value));
  return html`<label class=${cls('picker', right && 'right')}>
    ${icon && html`<span class="pi"><${Icon} name=${icon} /></span>`}
    <span class="pv">${display ?? cur?.[1] ?? 'Choose'}</span>
    <${Icon} name="chevdown" />
    <select aria-label=${ariaLabel} value=${value ?? ''} onChange=${(e) => {
      const raw = e.target.value;
      const hit = options.find(([v]) => String(v) === raw);
      onChange(hit ? hit[0] : raw);
    }}>
      ${value == null && html`<option value="" disabled>Choose</option>`}
      ${options.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
    </select>
  </label>`;
}

// Value with − and + on either side (protein per lb, targets).
export function StepField({ value, onChange, step = 1, min = -Infinity, max = Infinity, format = (v) => v, ariaLabel }) {
  const fix = (v) => Math.round(Math.min(max, Math.max(min, v)) * 1000) / 1000;
  return html`<div class="picker" role="group" aria-label=${ariaLabel}>
    <span class="pv">${format(value)}</span>
    <button class="icon-btn sm" onClick=${() => { haptic(); onChange(fix(value - step)); }} disabled=${value <= min} aria-label="Decrease"><${Icon} name="minus" /></button>
    <button class="icon-btn sm" onClick=${() => { haptic(); onChange(fix(value + step)); }} disabled=${value >= max} aria-label="Increase"><${Icon} name="plus" /></button>
  </div>`;
}

export function Toggle({ checked, onChange, label }) {
  return html`<span class="switch"><input type="checkbox" role="switch" checked=${!!checked} aria-label=${label}
    onChange=${(e) => { haptic(); onChange(e.target.checked); }} /><i></i></span>`;
}

// Numeric text input that keeps what you type and reports parsed numbers.
export function NumInput({ value, onChange, placeholder, suffix, small, decimal = true, autoFocus, ariaLabel }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => {
    const parsed = parseFloat(text.replace(',', '.'));
    const local = Number.isFinite(parsed) ? parsed : null;
    if (local !== (value ?? null)) setText(value == null ? '' : String(value));
  }, [value]);
  return html`<div class="input-wrap">
    <input class=${cls('input', small && 'sm')} type="text" inputmode=${decimal ? 'decimal' : 'numeric'}
      enterkeyhint="done" value=${text} placeholder=${placeholder} aria-label=${ariaLabel || placeholder}
      autoFocus=${autoFocus}
      onFocus=${(e) => e.target.select()}
      onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); }}
      onInput=${(e) => {
        const t = e.target.value;
        setText(t);
        const n = parseFloat(t.replace(',', '.'));
        onChange(Number.isFinite(n) ? n : null);
      }} />
    ${suffix && html`<span class="suffix">${suffix}</span>`}
  </div>`;
}

export function Stepper({ value, onChange, min = 0, max = 99 }) {
  return html`<div class="stepper">
    <button onClick=${() => onChange(Math.max(min, value - 1))} aria-label="Decrease" disabled=${value <= min}>−</button>
    <span class="val">${value}</span>
    <button onClick=${() => onChange(Math.min(max, value + 1))} aria-label="Increase" disabled=${value >= max}>+</button>
  </div>`;
}

export function Bar({ value, max, color, thick }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = max > 0 && value > max * 1.05;
  return html`<div class=${cls('bar', thick && 'thick')} role="progressbar" aria-valuenow=${Math.round(value)} aria-valuemax=${Math.round(max)}>
    <i style=${`width:${pct}%;background:${over ? 'var(--over)' : color || 'var(--accent-grad)'}`}></i>
  </div>`;
}

// ---- Rings ----
let gradN = 0;
// rings: [{ pct, color }] drawn outside-in. color may be 'grad' for the accent.
export function Rings({ size = 120, stroke = 10, gap = 4, rings, children, label }) {
  const id = useMemo(() => `rg${(gradN += 1)}`, []);
  const c = size / 2;
  return html`<div class="ring-wrap" style=${`width:${size}px;height:${size}px`} role=${label ? 'img' : undefined} aria-label=${label}>
    <svg viewBox=${`0 0 ${size} ${size}`} aria-hidden="true">
      ${rings.map((r, i) => {
        const rad = c - stroke / 2 - i * (stroke + gap);
        const circ = 2 * Math.PI * rad;
        const pct = Math.max(0, Math.min(1, r.pct || 0));
        const color = r.color === 'grad' ? 'var(--accent-2)' : r.color;
        return html`<g>
          <circle cx=${c} cy=${c} r=${rad} fill="none" stroke=${r.track || 'var(--track)'} stroke-width=${stroke} />
          ${pct > 0 && html`<circle cx=${c} cy=${c} r=${rad} fill="none" stroke=${color} stroke-width=${stroke} stroke-linecap="round"
            stroke-dasharray=${`${circ * pct} ${circ}`} transform=${`rotate(-90 ${c} ${c})`} />`}
        </g>`;
      })}
    </svg>
    ${children && html`<div class="ring-center">${children}</div>`}
  </div>`;
}

// A tiny trend line with a soft fill under it.
export function Sparkline({ values, color = 'var(--series-1)', height = 40 }) {
  const id = useMemo(() => `sp${(gradN += 1)}`, []);
  const pts = values.filter((v) => v != null);
  if (pts.length < 2) return html`<svg class="spark" style=${`height:${height}px`} aria-hidden="true"></svg>`;
  const w = 100;
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const span = hi - lo || 1;
  const xy = pts.map((v, i) => [(i / (pts.length - 1)) * w, height - 4 - ((v - lo) / span) * (height - 8)]);
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(2)},${y.toFixed(2)}`).join('');
  const last = xy[xy.length - 1];
  return html`<svg class="spark" viewBox=${`0 0 ${w} ${height}`} preserveAspectRatio="none" style=${`height:${height}px`} aria-hidden="true">
    <defs><linearGradient id=${id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color=${color} stop-opacity=".35" /><stop offset="1" stop-color=${color} stop-opacity="0" /></linearGradient></defs>
    <path d=${`${line}L${w},${height}L0,${height}Z`} fill=${`url(#${id})`} />
    <path d=${line} fill="none" stroke=${color} stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    <circle cx=${last[0]} cy=${last[1]} r="2.6" fill=${color} vector-effect="non-scaling-stroke" />
  </svg>`;
}

const ICONS = {
  today: 'M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.2v-6h-5.6v6H5A1.5 1.5 0 0 1 3.5 19z',
  food: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-1.7 0-3 2-3 5s1 4 3 4v9',
  train: 'M2.5 10v4M6 6.5v11M9.5 12h5M18 6.5v11M21.5 10v4',
  progress: 'M5 20v-6M12 20V9M19 20V4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 11v5M12 7.6v.1',
  swap: 'M7 4 3 8l4 4M3 8h13M17 12l4 4-4 4M21 16H8',
  close: 'M6 6l12 12M18 6 6 18',
  up: 'M12 19V5M5.5 11.5 12 5l6.5 6.5',
  down: 'M12 5v14M18.5 12.5 12 19l-6.5-6.5',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  chevdown: 'M6 9l6 6 6-6',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  star: 'M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z',
  play: 'M7.5 4.8v14.4L19 12z',
  pause: 'M8 5v14M16 5v14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  note: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  scale: 'M5 4h14l1 16H4zM9 9a3 3 0 0 1 6 0M12 9l1.5-2',
  flame: 'M12 21c3.9 0 7-2.8 7-6.6 0-3.6-2.6-5.5-3.6-8.9-1.7 1.2-2.4 3-2.4 4.7-1.4-.9-2-2.7-1.7-5.2C8 7 5 10.5 5 14.4 5 18.2 8.1 21 12 21z',
  target: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0zM12 12h.01',
  user: 'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4.5 20.5a7.5 7.5 0 0 1 15 0',
  sliders: 'M4 7h9M17 7h3M15 4.5v5M4 17h3M11 17h9M9 14.5v5',
  gauge: 'M3.6 17a9 9 0 1 1 16.8 0M12 13l3.5-4',
  apple: 'M12 7.5c-1.7-1.6-6.5-1.6-6.5 3.6 0 4 3 8.9 6.5 8.9s6.5-4.9 6.5-8.9c0-5.2-4.8-5.2-6.5-3.6zM12 7.5c0-2.2 1.1-3.6 3-4',
  book: 'M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14H7.5A2.5 2.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-4',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  cloud: 'M7 18.5a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.7 8.6 4 4 0 0 1 17.5 18.5M12 12.5v8M9 15.5l3-3 3 3',
  help: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM9.6 9.4a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2-2.4 3.6M12 17.2v.1',
  reset: 'M4 4.5V10h5.5M4.6 15a8 8 0 1 0 1.8-8.2L4 10',
  search: 'M16.5 10.5a6 6 0 1 1-12 0 6 6 0 0 1 12 0zM15 15l5 5',
  ghost: 'M5 20.5V11a7 7 0 0 1 14 0v9.5l-2.35-1.6-2.3 1.6L12 18.9l-2.35 1.6-2.3-1.6zM9.5 10.5v1M14.5 10.5v1',
  trophy: 'M7 4h10v4.5a5 5 0 0 1-10 0zM7 6H4v1.5A3.5 3.5 0 0 0 7.5 11M17 6h3v1.5a3.5 3.5 0 0 1-3.5 3.5M12 13.5V17M8 20.5h8M9.5 20.5c0-2 1-3.5 2.5-3.5s2.5 1.5 2.5 3.5',
  bolt: 'M13 2.5 4.5 13.5H12l-1 8 8.5-11H12z',
  chat: 'M4 5.5h16v10H9l-5 4z',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z',
  protein: 'M14.5 4a5.5 5.5 0 0 1 5.5 5.5c0 3.6-3.4 5.6-6.6 5.4L10.5 18a2.2 2.2 0 1 1-2.6 2.6 2.2 2.2 0 1 1-2.5-2.5A2.2 2.2 0 1 1 8 15.5l3.1-2.9C10.9 8.4 12.4 4 14.5 4z',
  shield: 'M12 3 4.5 6v5.5c0 4.5 3.2 8 7.5 9.5 4.3-1.5 7.5-5 7.5-9.5V6z',
  medal: 'M7.5 3h9l-3 6.2M10.5 9.2 7.5 3M17.5 15.5a5.5 5.5 0 1 1-11 0 5.5 5.5 0 0 1 11 0z',
  camera: 'M4 8h3l2-2.5h6L17 8h3v11H4zM15.5 13.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0z',
  barcode: 'M4 7V4.5h3M17 4.5h3V7M20 17v2.5h-3M7 19.5H4V17M8 8.5v7M11 8.5v7M14 8.5v7M17 8.5v7',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM12 7v5l3 2',
  bookmark: 'M6.5 3.5h11V21L12 17l-5.5 4z',
  calendar: 'M4 6.5h16V20H4zM4 10.5h16M8 3.5v5M16 3.5v5',
  crown: 'M3.5 8 8 12l4-6.5 4 6.5 4.5-4-1.5 10.5h-14z',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  trendup: 'M4 16l5-5 4 4 7-7M15 8h5v5',
  trenddown: 'M4 8l5 5 4-4 7 7M15 16h5v-5',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  upload: 'M12 20V9M7 13.5l5-5 5 5M5 4h14',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  chart: 'M4 20V11M10 20V5M16 20v-6M21 20H3',
  drop: 'M12 3.5c3.2 3.8 6 7.4 6 10.6a6 6 0 0 1-12 0c0-3.2 2.8-6.8 6-10.6z',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  pulse: 'M3 12h4l2-5 4 10 2-5h6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 13.5l1.6 1.2-2 3.4-1.9-.7a7.7 7.7 0 0 1-1.7 1l-.3 2h-4l-.3-2a7.7 7.7 0 0 1-1.7-1l-1.9.7-2-3.4 1.6-1.2a7.6 7.6 0 0 1 0-2L3 10.3l2-3.4 1.9.7a7.7 7.7 0 0 1 1.7-1l.3-2h4l.3 2a7.7 7.7 0 0 1 1.7 1l1.9-.7 2 3.4-1.6 1.2a7.6 7.6 0 0 1 0 2z',
  flag: 'M5 21V4M5 4.5h11l-2 4 2 4H5',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM6 15V9.5A3.5 3.5 0 0 1 9.5 6H16M8 17h6.5a3.5 3.5 0 0 0 0-7H12',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.5 1.1 1.3 1.1 2.2h5c0-.9.4-1.7 1.1-2.2A6 6 0 0 0 12 3z',
  warning: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17.2v.1',
  shoe: 'M3 16.5V11l3-1 2 2.5 4-1.5 5 2.5 4 1v2.5H3zM3 19.5h18',
  ruler: 'M3 16 16 3l5 5L8 21zM7 12l2 2M10 9l2 2M13 6l2 2',
  person: 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 21a7.5 7.5 0 0 1 15 0',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M4.6 4.6 6 6M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4',
  lungs: 'M12 4v8M12 12c-2 0-3-1.5-3-3.5M12 12c2 0 3-1.5 3-3.5M8.5 7C6 7 4 11 4 15.5 4 18 5 20 7 20s3-1.5 3-4v-5M15.5 7C18 7 20 11 20 15.5c0 2.5-1 4.5-3 4.5s-3-1.5-3-4v-5',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01',
  install: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  share: 'M12 15V3.5M8 7.5l4-4 4 4M6 11H4.5v9.5h15V11H18',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  basket: 'M3.5 9.5h17l-1.8 10H5.3zM8 9.5 11 4M16 9.5 13 4M9 13.5v3M15 13.5v3M12 13.5v3',
  dots: 'M12 5h.01M12 12h.01M12 19h.01',
  compass: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM15.5 8.5l-2 5-5 2 2-5z',
  keyboard: 'M3 6.5h18v11H3zM7 10h.01M10 10h.01M13 10h.01M16 10h.01M8 14h8',
  torch: 'M8 3h8l-1 6H9zM9 9h6v12H9zM12 13v3',
  label: 'M5 3.5h14v17H5zM8 7.5h8M8 10.5h8M8 13.5h5M8 16.5h3',
  ai: 'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8zM5.5 15l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z',
  filter: 'M4 5h16l-6 7.5V19l-4 1.5v-8z',
  sort: 'M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5',
  heartfill: 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  shutter: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
  collapse: 'M6 15l6-6 6 6',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  pause2: 'M9 5v14M15 5v14',
  eyeoff: 'M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c5 0 9 6 9 6a17 17 0 0 1-2.6 3.2M6.6 7.6C4.4 9.2 3 12 3 12s4 6 9 6c1.4 0 2.7-.4 3.9-1M9.9 9.9a3 3 0 0 0 4.2 4.2',
  key: 'M14.5 9.5a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM13.3 12.3 20 19M17 16l2-2M18.5 17.5l1.5-1.5',
};
// filled: solid shape instead of an outline (stars, play, flame).
export function Icon({ name, filled, size, label }) {
  return html`<svg viewBox="0 0 24 24" width=${size} height=${size} fill=${filled ? 'currentColor' : 'none'} stroke="currentColor"
    stroke-width=${name === 'more' ? 3.4 : 1.8} stroke-linecap="round" stroke-linejoin="round"
    aria-hidden=${label ? undefined : 'true'} role=${label ? 'img' : undefined} aria-label=${label}><path d=${ICONS[name]} /></svg>`;
}

// Glyphs: the mockup's solid, two-tone icons (streaks, quick log, settings rows, tiles).
// Each draws in currentColor with a lighter second tone, so one color prop themes it.
const GLYPHS = {
  dumbbell: html`<rect x="1.5" y="9" width="3" height="6" rx="1.2" opacity=".7" /><rect x="4" y="6" width="4" height="12" rx="1.6" /><rect x="16" y="6" width="4" height="12" rx="1.6" /><rect x="19.5" y="9" width="3" height="6" rx="1.2" opacity=".7" /><rect x="7.5" y="10.6" width="9" height="2.8" rx="1" opacity=".85" />`,
  food: html`<rect x="3.5" y="3" width="17" height="18" rx="4" /><path d="M9 7v4.2a1.6 1.6 0 0 0 1.6 1.6V17M10.6 7v3.5M12.2 7v4.2a1.6 1.6 0 0 1-1.6 1.6M15.8 17V7c-1.4.6-2 2.2-2 4 0 1.2.6 2 2 2" fill="none" stroke="#0b0b12" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".75" />`,
  scan: html`<path d="M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /><rect x="6.5" y="6.5" width="11" height="11" rx="2" opacity=".8" />`,
  quick: html`<path d="M14.5 2.5 5 13.6h6.2L9.6 21.5 19 10.2h-6.2z" />`,
  weigh: html`<rect x="3" y="4" width="18" height="17" rx="6" /><circle cx="12" cy="10" r="4.2" fill="#0b0b12" opacity=".35" /><path d="M12 10l2.2-2.4" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".9" />`,
  camera: html`<path d="M3 8.5A2.5 2.5 0 0 1 5.5 6h2l1.6-2.2h5.8L16.5 6h2A2.5 2.5 0 0 1 21 8.5v9A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5z" /><circle cx="12" cy="13" r="3.8" fill="#0b0b12" opacity=".55" /><circle cx="12" cy="13" r="2" opacity=".9" />`,
  drop: html`<path d="M12 2.5c3.6 4.2 7 8.2 7 11.8a7 7 0 0 1-14 0c0-3.6 3.4-7.6 7-11.8z" /><path d="M8.6 14.6a3.6 3.6 0 0 0 3 3.3" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".55" />`,
  checkin: html`<circle cx="12" cy="12" r="9.5" opacity=".35" /><path d="M12 3.5a8.5 8.5 0 1 0 7.8 11.8A6.5 6.5 0 0 1 12 3.5z" />`,
  cardio: html`<path d="M12 21s-8.5-5.2-8.5-11.6A4.9 4.9 0 0 1 12 6.3a4.9 4.9 0 0 1 8.5 3.1C20.5 15.8 12 21 12 21z" /><path d="M4.5 12.2h3.6l1.6-3 2.6 5.6 1.8-2.6h5.6" fill="none" stroke="#0b0b12" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".6" />`,
  flame: html`<path d="M12 22c4.4 0 8-3.2 8-7.5 0-4.1-3-6.3-4.1-10.2-2 1.4-2.8 3.4-2.8 5.4-1.6-1-2.3-3.1-1.9-6C6.4 6.3 4 10.3 4 14.5 4 18.8 7.6 22 12 22z" /><path d="M12 22c-2.1 0-3.6-1.5-3.6-3.4 0-2.1 1.6-3 2.3-4.9 1 .8 1.3 1.8 1.3 2.7.8-.5 1.2-1.6 1-2.9 1.6 1.1 2.6 2.8 2.6 4.9C15.6 20.5 14.1 22 12 22z" fill="#fff" opacity=".45" />`,
  drumstick: html`<path d="M15 3a6 6 0 0 1 6 6c0 4-3.8 6.2-7.3 6l-3.3 3.3a2.4 2.4 0 1 1-2.9 2.8 2.4 2.4 0 1 1-2.7-2.7 2.4 2.4 0 1 1 2.8-2.9l3.4-3.3C10.7 7.8 12.6 3 15 3z" /><path d="M15.5 5.6a3.6 3.6 0 0 1 2.9 3.2" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" opacity=".5" />`,
  logged: html`<circle cx="12" cy="12" r="9.5" /><path d="M7.4 12.4l3.1 3.1 6.2-6.7" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />`,
  shield: html`<path d="M12 2.5 3.8 5.6v6c0 5 3.5 8.8 8.2 10.4 4.7-1.6 8.2-5.4 8.2-10.4v-6z" /><path d="M12 2.5v19.5c4.7-1.6 8.2-5.4 8.2-10.4v-6z" fill="#fff" opacity=".22" />`,
  home: html`<path d="M3 10.4 12 3l9 7.4V19a2 2 0 0 1-2 2h-4.5v-6.2h-5V21H5a2 2 0 0 1-2-2z" />`,
  bars: html`<rect x="3" y="13" width="4.2" height="8" rx="1.5" /><rect x="9.9" y="8" width="4.2" height="13" rx="1.5" /><rect x="16.8" y="3" width="4.2" height="18" rx="1.5" />`,
  forkknife: html`<path d="M5 2.5v7a2.6 2.6 0 0 0 2 2.5v9.5h2V12a2.6 2.6 0 0 0 2-2.5v-7H9.6v6H8.7v-6H7.3v6h-.9v-6zM17.5 2.5c-2.4 0-3.7 3-3.7 6.6 0 2 .9 3.4 2.5 3.8v8.6h2.2V2.5z" />`,
  trophy: html`<path d="M6.5 3h11v5.6a5.5 5.5 0 0 1-11 0z" /><path d="M6.5 5H3.5v1.8a4 4 0 0 0 3.6 4M17.5 5h3v1.8a4 4 0 0 1-3.6 4" fill="none" stroke="currentColor" stroke-width="1.8" opacity=".7" /><path d="M10.8 14h2.4v3.3h-2.4zM7.5 18.5h9v2.5h-9z" opacity=".8" />`,
  bulb: html`<path d="M12 2.5a6.8 6.8 0 0 0-4 12.3c.7.5 1 1.2 1 2V18h6v-1.2c0-.8.4-1.5 1-2A6.8 6.8 0 0 0 12 2.5z" /><rect x="9" y="19.2" width="6" height="2.3" rx="1.1" opacity=".7" />`,
  warning: html`<path d="M10.3 3.6a2 2 0 0 1 3.4 0l8.4 14.6a2 2 0 0 1-1.7 3H3.6a2 2 0 0 1-1.7-3z" /><path d="M12 9v5M12 17.3v.1" stroke="#2a2000" stroke-width="2.4" stroke-linecap="round" />`,
  gear: html`<path d="M10.3 2.5h3.4l.5 2.4c.6.2 1.2.5 1.7.9l2.3-.8 1.7 2.9-1.8 1.6c.1.6.1 1.3 0 2l1.8 1.6-1.7 2.9-2.3-.8c-.5.4-1.1.7-1.7.9l-.5 2.4h-3.4l-.5-2.4a7 7 0 0 1-1.7-.9l-2.3.8-1.7-2.9 1.8-1.6a7 7 0 0 1 0-2L3.9 7.9l1.7-2.9 2.3.8c.5-.4 1.1-.7 1.7-.9z" transform="translate(0 1.5)" /><circle cx="12" cy="12" r="3" fill="#0b0b12" opacity=".6" />`,
  journey: html`<path d="M5 21.5V3.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /><path d="M6 4h12.5l-2.6 4.3 2.6 4.3H6z" />`,
  achievement: html`<path d="M7 2.5h10l-3.2 6.3h-3.6z" opacity=".65" /><circle cx="12" cy="15" r="6.5" /><path d="M12 11.6l1.1 2.2 2.4.3-1.8 1.7.5 2.4-2.2-1.2-2.2 1.2.5-2.4-1.8-1.7 2.4-.3z" fill="#fff" opacity=".7" />`,
  help: html`<circle cx="12" cy="12" r="9.5" /><path d="M9.5 9.4a2.6 2.6 0 0 1 5 1c0 1.7-2.5 2-2.5 3.7" fill="none" stroke="#0b0b12" stroke-width="2" stroke-linecap="round" opacity=".7" /><circle cx="12" cy="17" r="1.1" fill="#0b0b12" opacity=".7" />`,
  lock: html`<rect x="4.5" y="10" width="15" height="11.5" rx="3" /><path d="M8 10V7.5a4 4 0 0 1 8 0V10" fill="none" stroke="currentColor" stroke-width="2.2" opacity=".75" />`,
  heart: html`<path d="M12 21s-8.5-5.2-8.5-11.6A4.9 4.9 0 0 1 12 6.3a4.9 4.9 0 0 1 8.5 3.1C20.5 15.8 12 21 12 21z" />`,
  hrv: html`<path d="M2.5 12.5h4l2.2-6 3.6 12 2.6-8 1.6 2h5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />`,
  bodyfat: html`<circle cx="12" cy="12" r="9.5" opacity=".3" /><path d="M8 16.5 16 7.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" /><circle cx="8.3" cy="8.3" r="2.2" /><circle cx="15.7" cy="15.7" r="2.2" />`,
  vo2: html`<path d="M11 4.5v7c0 1.2-.8 2-2 2.5M13 4.5v7c0 1.2.8 2 2 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".7" /><path d="M8.3 7C5.4 7 3 11.5 3 16c0 2.6 1.2 4.5 3.4 4.5 2.2 0 3.6-1.6 3.6-4.2v-5.2C10 8.6 9.4 7 8.3 7zM15.7 7c2.9 0 5.3 4.5 5.3 9 0 2.6-1.2 4.5-3.4 4.5-2.2 0-3.6-1.6-3.6-4.2v-5.2c0-2.5.6-4.1 1.7-4.1z" />`,
  moon: html`<path d="M20.5 15A9 9 0 1 1 9 3.5 7.2 7.2 0 0 0 20.5 15z" /><circle cx="17" cy="5" r="1.2" opacity=".6" /><circle cx="20" cy="9" r=".9" opacity=".5" />`,
  shoe: html`<path d="M2.5 17.5v-6.4l3.4-1.6 2.5 2.7 4-1.8 5.4 3 3.7 1v3.1z" /><rect x="2.5" y="18.2" width="19" height="2.6" rx="1.3" opacity=".6" />`,
  ruler: html`<path d="M2.6 16.2 16.2 2.6l5.2 5.2L7.8 21.4z" /><path d="M7 12l2 2M10 9l2 2M13 6l2 2" stroke="#0b0b12" stroke-width="1.6" stroke-linecap="round" opacity=".5" />`,
  person: html`<circle cx="12" cy="8" r="4.5" /><path d="M3.5 21.5a8.5 8.5 0 0 1 17 0z" opacity=".75" />`,
  sun: html`<circle cx="12" cy="12" r="5" /><path d="M12 2v2.6M12 19.4V22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M2 12h2.6M19.4 12H22M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" opacity=".7" />`,
  apple: html`<path d="M16.4 12.6c0-2.4 2-3.5 2-3.6-1.1-1.6-2.8-1.8-3.4-1.8-1.4-.2-2.8.9-3.5.9s-1.9-.8-3.1-.8C6.8 7.3 5 8.5 5 11.6c0 3.4 2.6 8.9 4.6 8.9 1 0 1.5-.6 2.6-.6s1.6.6 2.6.6c2 0 3.6-3.6 3.9-4.6-.1 0-2.3-.9-2.3-3.3zM14.4 5.6c.6-.7 1-1.7.9-2.6-.9 0-1.9.6-2.5 1.3-.6.6-1 1.6-.9 2.6 1 .1 1.9-.6 2.5-1.3z" />`,
  backup: html`<path d="M7 19.5a5 5 0 0 1-.7-9.95 6.5 6.5 0 0 1 12.3-1A4.6 4.6 0 0 1 18 19.5z" /><path d="M12 16.5v-6M9.4 12.9 12 10.3l2.6 2.6" fill="none" stroke="#0b0b12" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".7" />`,
  install: html`<rect x="6" y="2" width="12" height="20" rx="3" opacity=".45" /><path d="M12 6.5v8M8.8 11.5 12 14.7l3.2-3.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /><rect x="10" y="18" width="4" height="1.4" rx=".7" />`,
  target: html`<circle cx="12" cy="12" r="9.5" opacity=".35" /><circle cx="12" cy="12" r="6" opacity=".6" /><circle cx="12" cy="12" r="2.6" />`,
  ghost: html`<path d="M4.5 21.5V11a7.5 7.5 0 0 1 15 0v10.5l-2.5-1.7-2.5 1.7-2.5-1.7-2.5 1.7-2.5-1.7z" /><circle cx="9.3" cy="11" r="1.4" fill="#0b0b12" opacity=".7" /><circle cx="14.7" cy="11" r="1.4" fill="#0b0b12" opacity=".7" />`,
  chat: html`<path d="M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H9.5L4.5 21v-3.5H4A1.5 1.5 0 0 1 2.5 16V6A1.5 1.5 0 0 1 4 4.5z" /><path d="M7 9.5h10M7 13h6" stroke="#0b0b12" stroke-width="1.8" stroke-linecap="round" opacity=".55" />`,
  data: html`<ellipse cx="12" cy="5.5" rx="8" ry="3" /><path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6c0 1.7-3.6 3-8 3s-8-1.3-8-3z" opacity=".75" /><path d="M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6c0 1.7-3.6 3-8 3s-8-1.3-8-3z" opacity=".5" />`,
  recipe: html`<path d="M5 3.5h11.5A2.5 2.5 0 0 1 19 6v15H6.5A1.5 1.5 0 0 1 5 19.5z" /><path d="M8.5 8h7M8.5 11.5h7M8.5 15h4" stroke="#0b0b12" stroke-width="1.6" stroke-linecap="round" opacity=".55" />`,
  meal: html`<circle cx="12" cy="13" r="8.5" /><circle cx="12" cy="13" r="5" fill="#0b0b12" opacity=".25" /><path d="M5 3.5v4.5M8 3.5v4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" opacity=".6" />`,
  copy: html`<rect x="8" y="8" width="13" height="13" rx="2.5" /><path d="M5.5 16H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v.5" fill="none" stroke="currentColor" stroke-width="2" opacity=".6" />`,
  ice: html`<path d="M12 2v20M3.3 7l17.4 10M20.7 7 3.3 17" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" />`,
  grain: html`<path d="M12 22V9" stroke="currentColor" stroke-width="2" stroke-linecap="round" /><ellipse cx="12" cy="5" rx="2" ry="3" /><ellipse cx="8.6" cy="9.6" rx="1.9" ry="2.9" transform="rotate(-35 8.6 9.6)" /><ellipse cx="15.4" cy="9.6" rx="1.9" ry="2.9" transform="rotate(35 15.4 9.6)" /><ellipse cx="8.6" cy="14.6" rx="1.9" ry="2.9" transform="rotate(-35 8.6 14.6)" opacity=".75" /><ellipse cx="15.4" cy="14.6" rx="1.9" ry="2.9" transform="rotate(35 15.4 14.6)" opacity=".75" />`,
  avocado: html`<path d="M12 2.5c3 0 5 3.6 6 7.6.9 3.6.2 6.4-1.5 8.3A6.2 6.2 0 0 1 12 21.5a6.2 6.2 0 0 1-4.5-3.1C5.8 16.5 5.1 13.7 6 10.1c1-4 3-7.6 6-7.6z" /><circle cx="12" cy="14.6" r="3.2" fill="#0b0b12" opacity=".4" />`,
  stand: html`<circle cx="12" cy="4.6" r="2.4" /><path d="M8 9.2c0-1 .8-1.7 1.8-1.7h4.4c1 0 1.8.8 1.8 1.7V14h-2v7.5h-1.8V15h-.4v6.5H10V14H8z" />`,
  walk: html`<circle cx="13" cy="4.4" r="2.4" /><path d="M10.5 8.4 14 7.6c.7-.1 1.3.2 1.6.8l1.4 3 2.6 1.1-.7 1.7-3.2-1.3-.8-1.4-.9 3.6 2.3 2.6V22h-2v-3.6l-2.5-2.6-1.2 3.6-3.4 2.8-1.3-1.5 2.9-2.4 1.6-5.6-1.3.6-.8 2.7-1.9-.6 1-3.6z" />`,
  run: html`<circle cx="15" cy="4.2" r="2.4" /><path d="M9.6 7.6h4.8l3.2 3.4 2.8.4-.3 1.9-3.6-.5-1.5-1.5-1.4 3.6 2.9 2.2-1.2 5-1.9-.5.9-3.7-3.2-2.3-1.6 3.4-4.8 1-.4-1.9 3.8-.8 3-6.5-1.6.1-1.6 2.4-1.6-1.1 2.2-3.2z" />`,
  burst: html`<path d="M12 2l2.2 5.6 5.9-1.2-3.4 5 3.8 4.6-5.9.2L12 22l-2.6-5.8-5.9-.2 3.8-4.6-3.4-5 5.9 1.2z" /><circle cx="12" cy="12" r="3" fill="#fff" opacity=".35" />`,
  muscle: html`<path d="M5 18.5c0-5.2 1.6-9.3 4-11.6l-1.4-2.6 2.8-1.3 2.1 3.5-1.8 1.9c.8 1.7 2 2.6 3.8 2.6 2.2 0 3.8 1.6 4.4 4.3l.6 3.2c-3.2 2.4-9.7 2.6-14.5 0z" />`,
  dashboard: html`<rect x="3" y="3" width="8" height="10" rx="2.4" /><rect x="13" y="3" width="8" height="6" rx="2.4" opacity=".7" /><rect x="3" y="15" width="8" height="6" rx="2.4" opacity=".7" /><rect x="13" y="11" width="8" height="10" rx="2.4" />`,
  foodlog: html`<rect x="4" y="2.5" width="16" height="19" rx="3.5" /><path d="M8 7.5h8M8 11.5h8M8 15.5h5" stroke="#0b0b12" stroke-width="1.9" stroke-linecap="round" opacity=".55" />`,
  strategy: html`<circle cx="12" cy="12" r="9.5" opacity=".38" /><path d="M16.6 7.4 13.9 13.9 7.4 16.6l2.7-6.5z" /><circle cx="12" cy="12" r="1.4" fill="#0b0b12" opacity=".5" />`,
  watch: html`<rect x="6" y="6" width="12" height="12" rx="3.6" /><path d="M8.5 6 9.3 2.5h5.4L15.5 6M8.5 18l.8 3.5h5.4l.8-3.5" opacity=".55" /><path d="M12 9.2V12l1.8 1.2" fill="none" stroke="#0b0b12" stroke-width="1.7" stroke-linecap="round" opacity=".55" />`,
  steps: html`<path d="M7.5 3c1.9 0 3 2.3 3 5.2 0 2.2-.8 3.8-1.2 5.3H5.4C5 12 4.5 10.4 4.5 8.2 4.5 5.3 5.6 3 7.5 3z" /><rect x="5.2" y="14.6" width="4.3" height="3.6" rx="1.8" /><path d="M16.5 7c1.9 0 3 2.3 3 5.2 0 2.2-.5 3.8-.9 5.3h-3.9c-.4-1.5-1.2-3.1-1.2-5.3 0-2.9 1.1-5.2 3-5.2z" opacity=".7" /><rect x="14.5" y="18.6" width="4.3" height="3.6" rx="1.8" opacity=".7" />`,
};
export const stateColor = (c) => (typeof c === 'string' && c.startsWith('var(') ? c : null);
export function Glyph({ name, color, size, label }) {
  const c = stateColor(color);
  return html`<svg viewBox="0 0 24 24" width=${size} height=${size} fill="currentColor" style=${c ? `color:${c}` : ''}
    aria-hidden=${label ? undefined : 'true'} role=${label ? 'img' : undefined} aria-label=${label}>${GLYPHS[name] || GLYPHS.target}</svg>`;
}

// Tab bar icons: an outline at rest, filled when the tab is active.
const TAB_ICONS = {
  dash: html`<g class="lineon" fill="none" stroke="currentColor" stroke-width="1.75"><rect x="3.5" y="3.5" width="7" height="9" rx="1.6" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.6" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.6" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.6" /></g>
    <g class="fillon" fill="currentColor"><rect x="3.5" y="3.5" width="7" height="9" rx="1.6" /><rect x="13.5" y="3.5" width="7" height="5" rx="1.6" /><rect x="13.5" y="11.5" width="7" height="9" rx="1.6" /><rect x="3.5" y="15.5" width="7" height="5" rx="1.6" /></g>`,
  food: html`<g class="lineon" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></g>
    <g class="fillon" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M9.5 6h10.5M9.5 12h10.5M9.5 18h10.5" /><circle cx="4.5" cy="6" r="1.4" fill="currentColor" stroke="none" /><circle cx="4.5" cy="12" r="1.4" fill="currentColor" stroke="none" /><circle cx="4.5" cy="18" r="1.4" fill="currentColor" stroke="none" /></g>`,
  strategy: html`<g class="lineon" fill="none" stroke="currentColor" stroke-width="1.75"><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="4.5" /><circle cx="12" cy="12" r="1" fill="currentColor" /></g>
    <g class="fillon"><circle cx="12" cy="12" r="9.4" fill="currentColor" /><circle cx="12" cy="12" r="5.2" fill="none" style="stroke:var(--page)" stroke-width="1.8" /><circle cx="12" cy="12" r="1.5" style="fill:var(--page)" /></g>`,
  train: html`<g class="lineon" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" /></g>
    <g class="fillon" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6.5 6.5v11M17.5 6.5v11M3.3 9.5v5M20.7 9.5v5M6.5 12h11" /></g>`,
};

// Bottom tab bar: five equal slots. The center one opens the Log sheet.
export function Dock({ path, onPlus }) {
  const tab = ([p, icon, label, also = []]) => {
    const on = path.startsWith(p) || also.some((a) => path.startsWith(a));
    return html`<a href=${`#${p}`} class=${cls(on && 'on')} aria-current=${on ? 'page' : undefined}
      onClick=${(e) => {
        if (path === p) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); } else haptic();
      }}><svg class="tab-ic" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">${TAB_ICONS[icon]}</svg><span>${label}</span></a>`;
  };
  return html`<nav class="dock" aria-label="Main">
    ${tab(['/dash', 'dash', 'Dashboard', ['/more', '/today']])}${tab(['/food', 'food', 'Food Log'])}
    <button class="dock-log" aria-label="Log food, weight and more" onClick=${() => { haptic(); onPlus(); }}>
      <span><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></span></button>
    ${tab(['/strategy', 'strategy', 'Strategy'])}${tab(['/train', 'train', 'Train', ['/progress']])}
  </nav>`;
}

// Root-screen title: a date or context line over the screen name, compact actions on the right.
export function PageHead({ title, over, right, onTitle }) {
  useEffect(() => { currentBack = null; });
  return html`<header class="pagehead">
    <div class="ph-row">
      <div class="ph-text">${over && html`<div class="ph-over">${over}</div>`}
        ${onTitle ? html`<button class="ph-title-btn" onClick=${onTitle}><h1>${title}</h1><${Icon} name="chevdown" /></button>` : html`<h1>${title}</h1>`}</div>
      <div class="tb-right">${right}</div>
    </div>
  </header>`;
}
export const RoundBtn = ({ icon, label, onClick, glyph }) => html`<button class="round-btn" aria-label=${label} onClick=${() => { haptic(); onClick(); }}>
  ${glyph ? html`<${Glyph} name=${glyph} />` : html`<${Icon} name=${icon} />`}</button>`;

export function Empty({ children, icon }) {
  return html`<div class="empty">${icon && html`<span class="li-icon"><${Icon} name=${icon} /></span>`}${children}</div>`;
}

// Section title with an optional glyph.
export function SecTitle({ glyph, color, children, right }) {
  return html`<div class="row between"><h2 class="sec-title">${glyph && html`<span class="ic"><${Glyph} name=${glyph} color=${color} /></span>`}${children}</h2>${right}</div>`;
}

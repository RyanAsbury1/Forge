import { html, useEffect, useRef, useState, cls, render, haptic } from '../lib.js';

// ---- Hash router with iOS-style push/pop transitions and scroll memory ----
const routeListeners = new Set();
export function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/today';
  const [path, qs] = raw.split('?');
  return { path, params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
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
    return () => routeListeners.delete(setR);
  }, []);
  return r;
}
export const go = (path) => { location.hash = path; };
export const back = (fallback = '/today') => {
  if (history.length > 1) history.back();
  else go(fallback);
};

// ---- Page-level iOS behaviors ----
function onScroll() { document.body.classList.toggle('scrolled', window.scrollY > 28); }
window.addEventListener('scroll', onScroll, { passive: true });

// Hide the floating tab bar while the keyboard is up.
const isTextField = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=range]), textarea');
document.addEventListener('focusin', (e) => { if (isTextField(e.target)) document.body.classList.add('typing'); });
document.addEventListener('focusout', () => {
  setTimeout(() => { if (!isTextField(document.activeElement)) document.body.classList.remove('typing'); }, 60);
});

// Swipe from the left edge to go back, like a native navigation stack.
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
  if (!currentBack || e.touches.length > 1 || t.clientX > 28 || document.querySelector('.sheet-backdrop')) return;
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

// ---- Navigation bar ----
const BACK_LABELS = {
  '/today': 'Today', '/food': 'Food', '/train': 'Train', '/progress': 'Progress', '/more': 'More', '/more/recipes': 'Recipes',
};
const Chevron = () => html`<svg viewBox="0 0 13 21" aria-hidden="true"><path d="M11 2 3 10.5 11 19" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg>`;

// Tab screens (no backTo) get an iOS large title that collapses into the bar on scroll.
// Pushed screens get a compact bar with a back button; backTo "" means "go back in history".
export function Header({ title, backTo, right, sub, backLabel }) {
  const isRoot = backTo === undefined;
  const doBack = () => (backTo ? go(backTo) : back());
  useEffect(() => {
    currentBack = isRoot ? null : doBack;
    return () => { if (currentBack === doBack) currentBack = null; };
  });
  const label = backLabel || BACK_LABELS[(backTo || '').split('?')[0]] || 'Back';
  return html`
    <header class=${cls('nav', isRoot && 'large')}>
      <div class="nav-bar">
        <div class="nav-left">${!isRoot && html`<button class="nav-back" onClick=${doBack} aria-label=${`Back to ${label}`}><${Chevron} /><span>${label}</span></button>`}</div>
        <div class="nav-title" aria-hidden=${isRoot ? 'true' : undefined}>${title}</div>
        <div class="nav-right">${right}</div>
      </div>
    </header>
    ${isRoot
      ? html`<div class="large-title"><h1>${title}</h1>${sub && html`<div class="page-sub">${sub}</div>`}</div>`
      : sub && html`<div class="page-sub">${sub}</div>`}`;
}

// ---- Bottom sheet: slides up, swipe down (or tap outside) to dismiss ----
let lockCount = 0;
function lockScroll() {
  if (lockCount++ === 0) document.documentElement.style.overflow = 'hidden';
}
function unlockScroll() {
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0) document.documentElement.style.overflow = '';
}

export function Sheet({ open, onClose, title, children, actions }) {
  const sheetRef = useRef(null);
  const drag = useRef(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    if (!open) return undefined;
    lockScroll();
    return unlockScroll;
  }, [open]);
  if (!open) return null;
  const close = () => {
    if (closing) return;
    setClosing(true);
    setTimeout(() => onClose?.(), 220);
  };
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
      setTimeout(() => onClose?.(), 200);
    } else {
      el.style.transition = 'transform .3s cubic-bezier(.32,.72,0,1)';
      el.style.transform = '';
    }
  };
  return html`<div class=${cls('sheet-backdrop', closing && 'closing')} onClick=${(e) => e.target === e.currentTarget && close()}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label=${title} ref=${sheetRef}
      onTouchStart=${onTouchStart} onTouchMove=${onTouchMove} onTouchEnd=${onTouchEnd} onTouchCancel=${onTouchEnd}>
      <div class="sheet-top">
        <div class="grabber"></div>
        <div class="sheet-head">
          <h2 class="grow">${title}</h2>
          ${actions}
          <button class="icon-btn" onClick=${close} aria-label="Close">✕</button>
        </div>
      </div>
      ${children}
    </div>
  </div>`;
}

export function Seg({ options, value, onChange, small }) {
  return html`<div class="seg" role="tablist">
    ${options.map(([v, label]) => html`<button role="tab" aria-selected=${v === value}
      class=${cls(v === value && 'on')} style=${small ? 'font-size:13px;padding:6px 4px' : ''}
      onClick=${() => { if (v !== value) haptic(); onChange(v); }}>${label}</button>`)}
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

export function Field({ label, children, hint }) {
  return html`<div class="field"><label>${label}</label>${children}${hint && html`<div class="tiny muted" style="padding-left:4px">${hint}</div>`}</div>`;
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
    <span class="val num">${value}</span>
    <button onClick=${() => onChange(Math.min(max, value + 1))} aria-label="Increase" disabled=${value >= max}>+</button>
  </div>`;
}

export function Bar({ value, max, color, thick }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  const over = max > 0 && value > max * 1.05;
  return html`<div class=${cls('bar', thick && 'thick')} role="progressbar" aria-valuenow=${Math.round(value)} aria-valuemax=${Math.round(max)}>
    <i style=${`width:${pct}%;background:${over ? 'var(--warn)' : color || 'var(--accent)'}`}></i>
  </div>`;
}

const ICONS = {
  today: 'M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z',
  food: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-1.7 0-3 2-3 5s1 4 3 4v9',
  train: 'M2.5 10v4M6 6.5v11M9.5 12h5M18 6.5v11M21.5 10v4',
  progress: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
export function Icon({ name }) {
  return html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width=${name === 'more' ? 3.6 : 2}
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;
}

export function TabBar({ path }) {
  const tabs = [['/today', 'today', 'Today'], ['/food', 'food', 'Food'], ['/train', 'train', 'Train'],
    ['/progress', 'progress', 'Progress'], ['/more', 'more', 'More']];
  return html`<nav class="tabbar" aria-label="Main">
    ${tabs.map(([p, icon, label]) => html`<a href=${`#${p}`} class=${cls(path.startsWith(p) && 'on')}
      aria-current=${path.startsWith(p) ? 'page' : undefined}
      onClick=${(e) => {
        if (path === p) { e.preventDefault(); window.scrollTo({ top: 0, behavior: 'smooth' }); }
        else haptic();
      }}><${Icon} name=${icon} />${label}</a>`)}
  </nav>`;
}

export function Empty({ children }) {
  return html`<div class="empty">${children}</div>`;
}

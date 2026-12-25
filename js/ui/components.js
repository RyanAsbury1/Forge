import { html, useEffect, useState, cls, render } from '../lib.js';

// ---- Hash router ----
const routeListeners = new Set();
export function parseRoute() {
  const raw = location.hash.replace(/^#/, '') || '/today';
  const [path, qs] = raw.split('?');
  return { path, params: Object.fromEntries(new URLSearchParams(qs || '')) };
}
window.addEventListener('hashchange', () => {
  window.scrollTo(0, 0);
  routeListeners.forEach((l) => l(parseRoute()));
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

// ---- Toast ----
let toastHost = null;
let toastTimer = null;
export function toast(msg) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    document.body.appendChild(toastHost);
  }
  render(html`<div class="toast" role="status">${msg}</div>`, toastHost);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => render(null, toastHost), 2600);
}

// ---- Layout ----
export function Header({ title, backTo, right, sub }) {
  return html`<div class="header">
    ${backTo !== undefined && html`<button class="back" onClick=${() => (backTo ? go(backTo) : back())} aria-label="Back">‹ Back</button>`}
    <div class="grow"><h1>${title}</h1>${sub && html`<div class="small muted">${sub}</div>`}</div>
    ${right && html`<div class="right">${right}</div>`}
  </div>`;
}

export function Sheet({ open, onClose, title, children, actions }) {
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  if (!open) return null;
  return html`<div class="sheet-backdrop" onClick=${(e) => e.target === e.currentTarget && onClose?.()}>
    <div class="sheet" role="dialog" aria-modal="true" aria-label=${title}>
      <div class="grabber"></div>
      <div class="sheet-head">
        <h2 class="grow">${title}</h2>
        ${actions}
        <button class="icon-btn" onClick=${onClose} aria-label="Close">✕</button>
      </div>
      ${children}
    </div>
  </div>`;
}

export function Seg({ options, value, onChange, small }) {
  return html`<div class="seg" role="tablist">
    ${options.map(([v, label]) => html`<button role="tab" aria-selected=${v === value}
      class=${cls(v === value && 'on')} style=${small ? 'font-size:12px;padding:6px 4px' : ''}
      onClick=${() => onChange(v)}>${label}</button>`)}
  </div>`;
}

export function Chips({ options, value, onChange, multi, small }) {
  const isOn = (v) => (multi ? (value || []).includes(v) : value === v);
  const click = (v) => {
    if (!multi) return onChange(v === value ? null : v);
    const set = new Set(value || []);
    if (set.has(v)) set.delete(v); else set.add(v);
    return onChange([...set]);
  };
  return html`<div class="chips">
    ${options.map(([v, label]) => html`<button class=${cls('chip', isOn(v) && 'on', small && 'sm')}
      aria-pressed=${isOn(v)} onClick=${() => click(v)}>${label}</button>`)}
  </div>`;
}

export function Field({ label, children, hint }) {
  return html`<div class="field"><label>${label}</label>${children}${hint && html`<div class="tiny muted">${hint}</div>`}</div>`;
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
      value=${text} placeholder=${placeholder} aria-label=${ariaLabel || placeholder}
      autoFocus=${autoFocus}
      onFocus=${(e) => e.target.select()}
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
    <button onClick=${() => onChange(Math.max(min, value - 1))} aria-label="Decrease">−</button>
    <span class="val num">${value}</span>
    <button onClick=${() => onChange(Math.min(max, value + 1))} aria-label="Increase">+</button>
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
  today: 'M12 3v2m0 14v2m9-9h-2M5 12H3m15.4-6.4-1.4 1.4M7 17l-1.4 1.4m12.8 0L17 17M7 7 5.6 5.6M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  food: 'M7 3v8a2 2 0 0 0 2 2v8M11 3v8M7 7h4M17 3c-1.7 0-3 2-3 5s1 4 3 4v9',
  train: 'M3 10v4M6 7v10M9 12h6M18 7v10M21 10v4',
  progress: 'M4 19h16M6 16l4-5 3 3 5-7',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
};
export function Icon({ name }) {
  return html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${ICONS[name]} /></svg>`;
}

export function TabBar({ path }) {
  const tabs = [['/today', 'today', 'Today'], ['/food', 'food', 'Food'], ['/train', 'train', 'Train'],
    ['/progress', 'progress', 'Progress'], ['/more', 'more', 'More']];
  return html`<nav class="tabbar" aria-label="Main">
    ${tabs.map(([p, icon, label]) => html`<a href=${`#${p}`} class=${cls(path.startsWith(p) && 'on')}
      aria-current=${path.startsWith(p) ? 'page' : undefined}><${Icon} name=${icon} />${label}</a>`)}
  </nav>`;
}

export function Empty({ children }) {
  return html`<div class="empty">${children}</div>`;
}

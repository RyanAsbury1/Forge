// Drawn artwork: the Forge mark, mountains, the coach, the ghost, the helmet avatar and a muscle map.
import { html, useMemo } from '../lib.js';

let n = 0;
const useId = (p) => useMemo(() => `${p}${(n += 1)}`, []);

export function LogoMark({ size = 64 }) {
  const id = useId('lg');
  return html`<svg class="logo-mark" width=${size} height=${size * 0.74} viewBox="0 0 100 74" aria-hidden="true">
    <defs>
      <linearGradient id=${`${id}a`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--accent-2)" /><stop offset="1" style="stop-color:var(--accent)" /></linearGradient>
      <linearGradient id=${`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:color-mix(in srgb, var(--accent) 85%, var(--page))" /><stop offset="1" style="stop-color:color-mix(in srgb, var(--accent) 62%, var(--page))" /></linearGradient>
    </defs>
    <path d="M20 18 L34 18 L14 72 L0 72 Z" fill=${`url(#${id}b)`} />
    <path d="M28 2 L100 2 L91 18 L20 18 Z" fill=${`url(#${id}a)`} />
    <path d="M17 30 L76 30 L68 45 L11 45 Z" fill=${`url(#${id}a)`} />
    <path d="M28 2 L100 2 L98 6 L26 6 Z" fill="#fff" opacity=".18" />
  </svg>`;
}

export function Mountains() {
  const id = useId('mt');
  return html`<svg class="mountains" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    <defs>
      <linearGradient id=${`${id}s`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#14141c" /><stop offset="1" stop-color="#07070a" /></linearGradient>
      <linearGradient id=${`${id}a`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6f6f80" /><stop offset=".45" stop-color="#2c2c38" /><stop offset="1" stop-color="#101016" /></linearGradient>
      <linearGradient id=${`${id}b`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4b4b5a" /><stop offset="1" stop-color="#0c0c11" /></linearGradient>
      <linearGradient id=${`${id}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#07070a" stop-opacity="0" /><stop offset="1" stop-color="#07070a" /></linearGradient>
    </defs>
    <rect width="400" height="300" fill=${`url(#${id}s)`} />
    <path d="M0 210 L40 150 L70 175 L118 92 L150 130 L178 108 L232 40 L262 82 L292 66 L340 130 L370 112 L400 150 L400 300 L0 300 Z" fill=${`url(#${id}a)`} />
    <path d="M232 40 L246 86 L238 120 L262 82 Z M118 92 L128 128 L150 130 Z M292 66 L300 104 L318 100 Z" fill="#9a9aad" opacity=".35" />
    <path d="M0 250 L60 190 L96 214 L150 160 L196 200 L250 150 L300 196 L350 170 L400 210 L400 300 L0 300 Z" fill=${`url(#${id}b)`} />
    <rect y="150" width="400" height="150" fill=${`url(#${id}f)`} />
  </svg>`;
}

// A hooded figure. ghost: translucent blue-violet; otherwise the coach, with a violet rim light.
function Hood({ size, ghost }) {
  const id = useId('hd');
  const cloak = ghost ? ['#2b3550', '#0b0e18'] : ['#3a3430', '#121014'];
  return html`<svg width=${size} height=${size} viewBox="0 0 100 100" aria-hidden="true" class=${ghost ? 'art-ghost' : 'art-coach'}>
    <defs>
      <linearGradient id=${`${id}c`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color=${cloak[0]} /><stop offset="1" stop-color=${cloak[1]} /></linearGradient>
      <radialGradient id=${`${id}f`} cx=".5" cy=".55" r=".5"><stop offset="0" stop-color=${ghost ? '#1a2234' : '#2a201a'} /><stop offset="1" stop-color="#050507" /></radialGradient>
      <radialGradient id=${`${id}g`} cx=".5" cy=".45" r=".55"><stop offset="0" stop-color=${ghost ? '#6f8dff' : '#7b5cff'} stop-opacity=".35" /><stop offset="1" stop-color="#000" stop-opacity="0" /></radialGradient>
    </defs>
    <circle cx="50" cy="48" r="48" fill=${`url(#${id}g)`} />
    <path d="M8 100 C10 78 22 68 34 64 L66 64 C78 68 90 78 92 100 Z" fill=${`url(#${id}c)`} />
    <path d="M50 8 C30 8 20 24 20 44 C20 58 26 68 34 72 L66 72 C74 68 80 58 80 44 C80 24 70 8 50 8 Z" fill=${`url(#${id}c)`} />
    <path d="M50 22 C37 22 31 33 31 46 C31 57 38 66 50 68 C62 66 69 57 69 46 C69 33 63 22 50 22 Z" fill=${`url(#${id}f)`} />
    ${ghost
      ? html`<g fill="#8fb0ff" opacity=".9"><ellipse cx="42" cy="47" rx="3.2" ry="1.6" /><ellipse cx="58" cy="47" rx="3.2" ry="1.6" /></g>`
      : html`<g><path d="M38 55 C44 58 56 58 62 55 L60 61 C55 63 45 63 40 61 Z" fill="#1d1612" opacity=".9" />
          <path d="M36 44 L45 46 M64 44 L55 46" stroke="#5c4636" stroke-width="2" stroke-linecap="round" />
          <ellipse cx="42" cy="49" rx="2" ry="1.1" fill="#d8c8b8" opacity=".55" /><ellipse cx="58" cy="49" rx="2" ry="1.1" fill="#d8c8b8" opacity=".55" /></g>`}
    <path d="M50 8 C30 8 20 24 20 44" fill="none" stroke=${ghost ? '#8fb0ff' : '#9a82ff'} stroke-width="1.4" opacity=".55" />
    <path d="M30 64 L50 76 L70 64" fill="none" stroke=${ghost ? '#1a2236' : '#241c18'} stroke-width="3" />
  </svg>`;
}
export const CoachArt = ({ size = 64 }) => html`<${Hood} size=${size} />`;
export const GhostArt = ({ size = 96 }) => html`<${Hood} size=${size} ghost />`;

export function HelmetArt({ size = 112 }) {
  const id = useId('hm');
  return html`<svg width=${size} height=${size} viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <radialGradient id=${`${id}bg`} cx=".5" cy=".4" r=".65"><stop offset="0" stop-color="#2a2a36" /><stop offset="1" stop-color="#0b0b10" /></radialGradient>
      <linearGradient id=${`${id}m`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e9e9f0" /><stop offset=".35" stop-color="#9a9aa8" /><stop offset=".7" stop-color="#4b4b58" /><stop offset="1" stop-color="#25252e" /></linearGradient>
      <linearGradient id=${`${id}s`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#000" stop-opacity=".45" /><stop offset=".5" stop-color="#000" stop-opacity="0" /><stop offset="1" stop-color="#000" stop-opacity=".5" /></linearGradient>
    </defs>
    <circle cx="50" cy="50" r="50" fill=${`url(#${id}bg)`} />
    <path d="M28 96 C30 84 38 80 50 80 C62 80 70 84 72 96 Z" fill="#17171e" />
    <path d="M50 12 C31 12 22 28 22 46 L22 70 C22 78 28 84 36 86 L40 86 L40 62 C40 56 44 52 47 52 L47 82 L53 82 L53 52 C56 52 60 56 60 62 L60 86 L64 86 C72 84 78 78 78 70 L78 46 C78 28 69 12 50 12 Z" fill=${`url(#${id}m)`} />
    <path d="M50 12 C31 12 22 28 22 46 L22 70 C22 78 28 84 36 86 L40 86 L40 62 C40 56 44 52 47 52 L47 82 L53 82 L53 52 C56 52 60 56 60 62 L60 86 L64 86 C72 84 78 78 78 70 L78 46 C78 28 69 12 50 12 Z" fill=${`url(#${id}s)`} />
    <path d="M30 40 L70 40 L66 46 L34 46 Z" fill="#101016" opacity=".85" />
    <path d="M47 46 L53 46 L53 82 L47 82 Z" fill="#0e0e13" />
    <path d="M50 12 L50 40" stroke="#fff" stroke-opacity=".35" stroke-width="1.2" />
    <path d="M30 22 C36 15 44 13 50 13" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="1.6" stroke-linecap="round" />
  </svg>`;
}

// ---- Muscle map: front and back figures, with the worked muscles lit up ----
const ON = 'var(--accent-2)';
const OFF = 'var(--track)';
const SKIN = 'var(--surface-3)';
const lit = (set, keys) => (keys.some((k) => set.has(k)) ? ON : OFF);
function Figure({ set, back, x }) {
  const L = (d, keys) => html`<path d=${d} style=${`fill:${lit(set, keys)}`} />`;
  const both = (d, keys) => html`${L(d, keys)}<g transform="translate(60 0) scale(-1 1)">${L(d, keys)}</g>`;
  return html`<g transform=${`translate(${x} 0)`}>
    <circle cx="30" cy="9" r="7" style=${`fill:${SKIN}`} />
    <path d="M26 15 h8 v5 h-8z" style=${`fill:${SKIN}`} />
    ${both('M5 52 C3 60 4 66 6 70 L10 70 C11 64 11 58 10 52 Z', ['forearms'])}
    ${both('M24 122 C23 130 24 136 25 140 L22 141 C19 136 19 128 20 122 Z', [])}
    ${back ? html`
      ${L('M22 19 L30 16 L38 19 L36 30 L30 33 L24 30 Z', ['traps', 'back'])}
      ${both('M14 22 C10 23 8 27 8 32 L14 34 C16 30 18 26 20 23 Z', ['rear_delts', 'side_delts'])}
      ${both('M20 24 L29 33 L29 54 C25 54 21 50 18 44 C16 38 16 30 20 24 Z', ['back'])}
      ${both('M8 34 C6 40 6 46 7 50 L12 50 C13 46 14 40 14 35 Z', ['triceps'])}
      ${both('M19 58 C18 64 20 70 29 71 L29 57 C25 56 21 56 19 58 Z', ['glutes'])}
      ${both('M19 73 C18 84 19 96 21 104 L28 104 C29 94 29 82 29 73 Z', ['hamstrings'])}
      ${both('M20 107 C18 113 19 119 21 123 L27 123 C28 118 28 112 27 107 Z', ['calves'])}
    ` : html`
      ${L('M27 19 L33 19 L35 22 L25 22 Z', ['traps'])}
      ${both('M14 22 C10 23 8 27 8 33 L14 35 C16 30 18 26 21 23 Z', ['front_delts', 'side_delts'])}
      ${both('M21 23 L30 23 L30 38 C26 39 21 38 18 35 C17 30 18 26 21 23 Z', ['chest'])}
      ${both('M8 36 C6 41 6 46 7 50 L12 50 C13 46 14 41 14 37 Z', ['biceps'])}
      ${L('M25 40 h10 v20 c0 4 -3 6 -5 6 c-2 0 -5 -2 -5 -6z', ['abs'])}
      ${both('M19 41 C18 48 19 55 23 60 L24 42 Z', ['abs'])}
      ${both('M19 66 C17 78 18 92 21 104 L28 104 C29 92 29 80 29 70 Z', ['quads', 'adductors'])}
      ${both('M20 107 C18 113 19 119 21 123 L27 123 C28 118 28 112 27 107 Z', ['calves'])}
    `}
  </g>`;
}
export function BodyMap({ muscles = [], height = 120 }) {
  const set = new Set(muscles);
  return html`<svg class="body-map" height=${height} viewBox="0 0 132 144" aria-hidden="true">
    <defs><filter id="bm-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="1.6" /></filter></defs>
    <${Figure} set=${set} x=${4} />
    <${Figure} set=${set} back x=${68} />
  </svg>`;
}

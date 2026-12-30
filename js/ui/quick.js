// The center "+" in the tab bar: a grid of shortcuts to everything you log.
import { html, today } from '../lib.js';
import { useStore } from '../store.js';
import { nextSession } from '../training/engine.js';
import { activeMesoOf } from '../motivation.js';
import { on, tracking } from '../health.js';
import { Sheet, Glyph, Icon, go } from './components.js';
import { openSheet } from './checkin.js';

export function QuickActions({ open, onClose }) {
  const s = useStore();
  const meso = activeMesoOf(s);
  const ns = meso ? nextSession(meso) : null;
  const t = today();
  const nav = (to) => { onClose(); setTimeout(() => go(to), 60); };
  const sheet = (k) => { onClose(); setTimeout(() => openSheet(k), 240); };
  const tile = (icon, label, fn, glyph) => html`<button class="sc-tile" onClick=${fn}>
    <span class="sc-ic">${glyph ? html`<${Glyph} name=${icon} />` : html`<${Icon} name=${icon} />`}</span><span>${label}</span></button>`;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Shortcuts" panel>
    <div class="sc-grid">
      ${tile('search', 'Search', () => nav(`/log?tab=search&focus=1&date=${t}`))}
      ${tile('barcode', 'Barcode', () => nav(`/log?tab=scan&date=${t}`))}
      ${tile('ai', 'AI', () => nav(`/log?tab=ai&date=${t}`))}
      ${tile('weigh', 'Weigh In', () => sheet('weight'), true)}
      ${tile('book', 'Library', () => nav(`/log?tab=library&date=${t}`))}
      ${tile('bolt', 'Quick Add', () => nav(`/log?tab=quick&date=${t}`))}
      ${tile('camera', 'Photo', () => nav('/progress?tab=body'))}
      ${tile('checkin', 'Check-In', () => sheet('checkin'), true)}
      ${tile('dumbbell', ns?.active ? 'Resume' : 'Workout', () => nav(ns ? '/train/workout' : meso ? '/train' : '/train/build'), true)}
      ${tracking(s).water > 0 && tile('drop', 'Water', () => sheet('water'), true)}
      ${on(s, 'cardio') && tile('cardio', 'Cardio', () => sheet('cardio'), true)}
      ${tile('label', 'Label', () => nav(`/log?tab=scan&date=${t}`))}
    </div>
  <//>`;
}

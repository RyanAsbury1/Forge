// The center "+" in the tab bar: everything you log, one tap away.
import { html, today } from '../lib.js';
import { useStore } from '../store.js';
import { nextSession } from '../training/engine.js';
import { activeMesoOf } from '../motivation.js';
import { on, tracking } from '../health.js';
import { Sheet, Glyph, go } from './components.js';
import { defaultMeal } from './today.js';
import { openSheet } from './checkin.js';

export function QuickActions({ open, onClose }) {
  const s = useStore();
  const meso = activeMesoOf(s);
  const ns = meso ? nextSession(meso) : null;
  const t = today();
  const meal = defaultMeal();
  const nav = (to) => { onClose(); setTimeout(() => go(to), 60); };
  const sheet = (k) => { onClose(); setTimeout(() => openSheet(k), 240); };
  const item = (glyph, color, label, fn) => html`<button class="ql-item" onClick=${fn}>
    <span class="fi"><${Glyph} name=${glyph} color=${color} /></span><span>${label}</span></button>`;
  const purple = '#8f6dff';
  return html`<${Sheet} open=${open} onClose=${onClose} title="Quick Log" panel>
    <div class="ql-list">
      ${item('dumbbell', purple, ns?.active ? 'Resume Workout' : ns ? 'Start Workout' : meso ? 'Plan Your Next Block' : 'Build a Routine',
        () => nav(ns ? '/train/workout' : meso ? '/train' : '/train/build'))}
      ${item('food', purple, 'Log Food', () => nav(`/food/add?date=${t}&meal=${meal}`))}
      ${item('scan', purple, 'Scan Barcode', () => nav(`/food/add?date=${t}&meal=${meal}&tab=scan`))}
      ${item('quick', purple, 'Quick Add', () => sheet('quick'))}
      ${item('weigh', purple, 'Weigh In', () => sheet('weight'))}
      ${item('camera', purple, 'Progress Photo', () => nav('/progress?tab=body'))}
      <div class="ql-sep"></div>
      ${tracking(s).water > 0 && item('drop', 'var(--water)', 'Water', () => sheet('water'))}
      ${item('checkin', purple, 'Morning Check-In', () => sheet('checkin'))}
      ${on(s, 'cardio') && item('cardio', purple, 'Log Cardio', () => sheet('cardio'))}
    </div>
  <//>`;
}

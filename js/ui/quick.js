// The center tab: one sheet for everything you log. Search, five ways to add food, your recent
// and saved foods, and the other things you record (weight, check-in, workout, water, cardio, photos).
import { html, useState, today, fmt } from '../lib.js';
import { useStore } from '../store.js';
import { nextSession } from '../training/engine.js';
import { activeMesoOf } from '../motivation.js';
import { on, tracking } from '../health.js';
import { recipeToFood, scale } from '../nutrition/foods.js';
import { Sheet, Icon, go } from './components.js';
import { openSheet } from './checkin.js';
import { FoodSheet, findFood } from './food.js';
import { hideKcal } from './dashboard.js';

const I = (d, extra = '') => html`<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${extra}<path d=${d} /></svg>`;
const METHODS = [
  ['Barcode', 'scan', I('M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M8 9v6M11 9v6M14 9v6M16.5 9v6')],
  ['Describe', 'ai', I('M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6zM18 14.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z')],
  ['Photo', 'ai&mode=snap', I('M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z', html`<circle cx="12" cy="13" r="3.5" />`)],
  ['Label', 'scan&mode=label', I('M8.5 8h7M8.5 11.5h7M8.5 15h4', html`<rect x="5" y="3.5" width="14" height="17" rx="2" />`)],
  ['Quick add', 'quick', I('M5 9h14M5 15h14M10 4l-2 16M16 4l-2 16')],
];
const LISTS = [['recent', 'Recent'], ['favs', 'Favorites'], ['mine', 'My foods'], ['recipes', 'Recipes']];
const SHOW = 5;

function listFor(s, k) {
  if (k === 'recent') return s.recentFoods.map((id) => findFood(s, id)).filter(Boolean);
  if (k === 'favs') return s.favorites.map((id) => findFood(s, id)).filter(Boolean);
  if (k === 'mine') return Object.values(s.foods).filter((f) => f.custom).reverse();
  return Object.values(s.recipes).map(recipeToFood);
}
const EMPTY = {
  recent: 'Foods you log show up here, so the next time is one tap.',
  favs: 'Star a food when you log it to keep it here.',
  mine: 'Foods you create, or read from a nutrition label, live here.',
  recipes: 'Build a recipe once in the Library, then log it by the serving.',
};

export function LogSheet({ open, onClose }) {
  const s = useStore();
  const [list, setList] = useState('recent');
  const [pick, setPick] = useState(null);
  const t = today();
  const meso = activeMesoOf(s);
  const ns = meso ? nextSession(meso) : null;
  const nav = (to) => { onClose(); setTimeout(() => go(to), 60); };
  const sheet = (k) => { onClose(); setTimeout(() => openSheet(k), 240); };
  const choose = (food) => { onClose(); setPick(food); };
  const foods = listFor(s, list);
  const noKcal = hideKcal(s);
  const at = LISTS.findIndex(([k]) => k === list);
  const also = [
    ['Weight', () => sheet('weight')],
    ['Check-in', () => sheet('checkin')],
    tracking(s).water > 0 && ['Water', () => sheet('water')],
    on(s, 'cardio') && ['Cardio', () => sheet('cardio')],
    [ns?.active ? 'Resume workout' : 'Workout', () => nav(ns ? '/train/workout' : meso ? '/train' : '/train/build')],
    ['Progress photo', () => nav('/progress?tab=body')],
  ].filter(Boolean);
  return html`
    <${Sheet} open=${open} onClose=${onClose} title="Log">
      <button class="log-search" onClick=${() => nav(`/log?tab=search&focus=1&date=${t}`)}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5" /><path d="M20 20l-4.2-4.2" /></svg>
        <span>Search foods</span>
      </button>
      <div class="lm-grid">${METHODS.map(([label, q, icon]) => html`<button class="lm-btn" onClick=${() => nav(`/log?tab=${q}&date=${t}`)}>${icon}<span>${label}</span></button>`)}</div>
      <div class="mini-seg lf-tabs" role="tablist" aria-label="Food lists" style=${`--n:${LISTS.length};--i:${at}`}>
        <i class="seg-thumb" aria-hidden="true"></i>
        ${LISTS.map(([k, l]) => html`<button role="tab" aria-selected=${list === k} class=${list === k ? 'on' : ''} onClick=${() => setList(k)}>${l}</button>`)}
      </div>
      <div class="lf-list">
        ${foods.length ? foods.slice(0, SHOW).map((f) => {
          const sv = f.servings?.[0];
          const n = scale(f.per100, sv ? sv.g : 100);
          return html`<div class="lf-row" key=${f.id}>
            <button class="n lf-pick" onClick=${() => choose(f)}>
              <b>${f.name}</b><span>${sv ? sv.label : '100 g'} · ${fmt(n.protein)} g protein</span></button>
            ${!noKcal && html`<span class="k">${fmt(n.kcal)}<small> cal</small></span>`}
            <button class="lf-add" aria-label=${`Log ${f.name}`} onClick=${() => choose(f)}><span><${Icon} name="plus" /></span></button>
          </div>`;
        }) : html`<p class="lf-empty">${EMPTY[list]}</p>`}
        ${(foods.length > SHOW || list !== 'recent') && html`<button class="link-btn lf-more" onClick=${() => nav(`/log?tab=library&date=${t}${list === 'recipes' ? '&lib=recipes' : list === 'favs' ? '&lib=favs' : ''}`)}>
          ${foods.length > SHOW ? `See all ${fmt(foods.length)}` : 'Open the Library'}</button>`}
      </div>
      <div class="also">
        <span>Also log</span>
        <div class="also-grid">${also.map(([l, fn]) => html`<button class="also-btn" onClick=${fn}>${l}</button>`)}</div>
      </div>
    <//>
    ${pick && html`<${FoodSheet} open food=${pick} key=${pick.id} mode=${{ type: 'log', date: t }} onClose=${() => setPick(null)} />`}`;
}

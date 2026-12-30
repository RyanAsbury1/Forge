// App state: one JSON document in IndexedDB, plus a separate store for photo blobs.
import { useEffect, useState, today } from './lib.js';
import { defaultHealth, defaultTracking } from './health.js';
import { defaultProgram } from './nutrition/algo.js';

const DB_NAME = 'forge';
const DB_VERSION = 1;
const STATE_KEY = 'state';
export const SCHEMA_VERSION = 2;

export function defaultState() {
  return {
    version: SCHEMA_VERSION,
    onboarded: false,
    createdAt: today(),
    profile: {
      sex: 'male', birthYear: 1995, birthDate: null, heightIn: 70, activity: 'moderate', sessions: 5, units: 'lb', name: '', avatar: null,
      liftExp: 'intermediate', cardioExp: 'intermediate', athlete: 'regular', bodyFatPct: null, startWeight: null, startExpenditure: null,
      safety: {}, // pregnant / ed / medical: 'yes' | 'no' | 'skip'
    },
    goal: {
      type: 'maintain', ratePct: 0.5, checkInDay: 1, goalWeight: null, startWeight: null, startDate: null,
    },
    goalHistory: [], // past goals: { type, ratePct, startWeight, goalWeight, startDate, endDate }
    program: null, // the nutrition program (see defaultProgram in nutrition/algo.js)
    programHistory: [], // dated copies of the program, so past days keep their targets
    targets: null, // today's targets, kept in sync from the program
    checkIns: [], // weekly check-in history with reason codes and evidence
    context: {}, // date -> ['travel', 'illness', ...] (things that move the scale)
    weights: {}, // date -> lb
    foodLog: {}, // date -> [entry]
    dayStatus: {}, // date -> 'complete' | 'partial'
    foods: {}, // id -> food (custom + every food you've logged, for recents)
    recentFoods: [], // food ids, most recent first
    favorites: [], // food ids
    recipes: {}, // id -> recipe
    savedMeals: {}, // id -> { id, name, items: [{ food, grams, servingLabel, qty }] }
    measurements: [], // { id, date, values: { waist: 32, ... } }
    photos: [], // { id, date, pose } (blob lives in IndexedDB 'photos')
    training: {
      experience: 'intermediate',
      settings: {
        restCompound: 180, restIsolation: 120, barWeight: 45,
        plates: [45, 35, 25, 10, 5, 2.5],
        increments: { barbell: 5, dumbbell: 5, machine: 5, cable: 5, smith: 5, bodyweight: 5 },
        sound: true,
      },
      landmarkOverrides: {}, // muscle -> { mv, mev, mavLo, mavHi, mrv }
      mesocycles: [],
      activeMesoId: null,
      exerciseNotes: {}, // exerciseId -> note
      customExercises: {},
    },
    settings: {
      usdaKey: '', lastBackup: null, mealNames: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'],
      aiKey: '', aiModel: '', // OpenRouter, for AI food logging (stays on this phone; left out of backups)
      pauseCoaching: false, hideCalories: false,
      theme: { mode: 'dark', palette: 'graphite', v: 2 },
      dayStart: 6, // first hour shown on the Food Log timeline
      dashboard: null, // Customize Dashboard layout (null = default)
    },
    // Which quests each day/week/month got (streaks and progress are computed from your logs).
    quests: { daily: {}, weekly: {}, monthly: {} },
    health: defaultHealth(), // water, sleep, steps, heart rate, HRV, energy, body fat, VO2 max, cardio
    tracking: defaultTracking(), // targets and which health metrics you track
    ui: {}, // dismissed banners and similar
  };
}

// ---- IndexedDB plumbing ----
let dbp = null;
function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
async function idb(storeName, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const store = tx.objectStore(storeName);
    const req = fn(store);
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// ---- State container ----
let state = defaultState();
const listeners = new Set();
let saveTimer = null;

function merge(base, saved) {
  // Shallow-deep merge so new default fields appear after app updates.
  const out = { ...base, ...saved };
  for (const k of ['profile', 'goal', 'settings', 'quests', 'health', 'tracking', 'ui']) out[k] = { ...base[k], ...(saved[k] || {}) };
  out.tracking.metrics = { ...base.tracking.metrics, ...(saved.tracking?.metrics || {}) };
  delete out.game; // the old XP / rank system
  migrate(out);
  out.training = { ...base.training, ...(saved.training || {}) };
  out.training.settings = {
    ...base.training.settings, ...(saved.training?.settings || {}),
  };
  out.training.settings.increments = {
    ...base.training.settings.increments, ...(saved.training?.settings?.increments || {}),
  };
  return out;
}

// v5 → v6: meals become times of day; goal + diet settings become a nutrition program.
const MEAL_TIMES = [8 * 60, 12 * 60, 18 * 60, 15 * 60, 20 * 60, 21 * 60, 21 * 60, 21 * 60];
function migrate(st) {
  // v6.2: Graphite becomes the default palette. Installs still on the old default switch once;
  // a palette picked after this (Forge included) is kept.
  const th = st.settings.theme;
  if (th && !th.v) st.settings.theme = { ...th, palette: !th.palette || th.palette === 'forge' ? 'graphite' : th.palette, v: 2 };
  for (const list of Object.values(st.foodLog || {})) {
    for (const e of list) {
      if (e.time == null) {
        const name = (st.settings.mealNames?.[e.meal] || '').toLowerCase();
        e.time = /break/.test(name) ? 480 : /lunch/.test(name) ? 720 : /dinner|supper/.test(name) ? 1080 : /snack/.test(name) ? 900 : MEAL_TIMES[e.meal] ?? 720;
      }
    }
  }
  // v5 check-ins: keep them in history in the new shape, already seen.
  (st.checkIns || []).forEach((c, i) => {
    if (c.reason || c.type === 'start' || !c.targets) return;
    Object.assign(c, {
      id: c.id || `${c.date}-v5${i}`, legacy: true, seen: true, reason: 'legacy',
      oldKcal: c.prevKcal ?? c.targets.kcal, newKcal: c.targets.kcal, delta: c.targets.kcal - (c.prevKcal ?? c.targets.kcal),
      tdee: c.expenditure, logged: c.daysLogged, observedRate: c.weeklyChange, declined: false,
    });
  });
  const g = st.goal || {};
  if (!st.program && st.onboarded) {
    const pl = g.proteinPerLb ? Math.min(1, Math.max(0.7, g.proteinPerLb)) : 0.8;
    st.program = {
      ...defaultProgram(), diet: g.dietStyle || 'balanced', proteinPerLb: pl,
      avgKcal: st.targets?.kcal || 2000, start: st.targets?.date || st.createdAt || today(), lastChange: st.targets?.date || today(),
    };
    st.programHistory = [{ ...st.program, from: st.program.start }];
  }
  if (st.onboarded && !g.startDate) {
    const ws = Object.keys(st.weights || {}).sort();
    st.goal = { ...g, startDate: ws[0] || st.createdAt || today(), startWeight: g.startWeight || (ws.length ? st.weights[ws[0]] : null) };
  }
  if (st.profile && !st.profile.startWeight) {
    const ws = Object.keys(st.weights || {}).sort();
    if (ws.length) st.profile.startWeight = st.weights[ws[0]];
  }
  st.version = SCHEMA_VERSION;
}

export async function initStore() {
  try {
    const saved = await idb('kv', 'readonly', (s) => s.get(STATE_KEY));
    if (saved) state = merge(defaultState(), saved);
  } catch (e) {
    console.error('Could not load saved data', e);
  }
  try { await navigator.storage?.persist?.(); } catch { /* optional */ }
  return state;
}

export const getState = () => state;

export function update(mutator) {
  mutator(state);
  state = { ...state, _rev: (state._rev || 0) + 1 }; // new identity so hooks re-render
  listeners.forEach((l) => l(state));
  scheduleSave();
}

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 250);
}
export async function saveNow() {
  clearTimeout(saveTimer);
  try {
    await idb('kv', 'readwrite', (s) => s.put(JSON.parse(JSON.stringify(state)), STATE_KEY));
  } catch (e) {
    console.error('Save failed', e);
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') saveNow();
});

export function useStore() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  return state;
}

// ---- Photos ----
export const savePhoto = (id, blob) => idb('photos', 'readwrite', (s) => s.put(blob, id));
export const getPhoto = (id) => idb('photos', 'readonly', (s) => s.get(id));
export const deletePhoto = (id) => idb('photos', 'readwrite', (s) => s.delete(id));

// ---- Backup ----
const blobToDataUrl = (blob) => new Promise((res) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.readAsDataURL(blob);
});

export async function exportBackup(includePhotos) {
  // Your OpenRouter key stays on this phone: a backup file can end up anywhere.
  const data = { app: 'forge', exportedAt: new Date().toISOString(), state: { ...state, settings: { ...state.settings, aiKey: '' } } };
  data.photoBlobs = {};
  // The profile picture is small, so it always comes along; progress photos only when asked.
  const ids = [...(includePhotos ? state.photos.map((p) => p.id) : []), state.profile?.avatar].filter(Boolean);
  for (const id of ids) {
    const b = await getPhoto(id);
    if (b) data.photoBlobs[id] = await blobToDataUrl(b);
  }
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function importBackup(text) {
  const data = JSON.parse(text);
  if (data.app !== 'forge' || !data.state) throw new Error('This file is not a Forge backup.');
  if (data.photoBlobs) {
    for (const [id, url] of Object.entries(data.photoBlobs)) {
      const blob = await (await fetch(url)).blob();
      await savePhoto(id, blob);
    }
  }
  const keepKey = state.settings?.aiKey || '';
  state = merge(defaultState(), data.state);
  if (!state.settings.aiKey) state.settings.aiKey = keepKey;
  state._rev = Date.now();
  listeners.forEach((l) => l(state));
  await saveNow();
}

export async function resetAll() {
  state = { ...defaultState(), _rev: Date.now() };
  await idb('photos', 'readwrite', (s) => s.clear());
  await saveNow();
  listeners.forEach((l) => l(state));
}

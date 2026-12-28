// App state: one JSON document in IndexedDB, plus a separate store for photo blobs.
import { useEffect, useState, today } from './lib.js';
import { defaultHealth, defaultTracking } from './health.js';

const DB_NAME = 'forge';
const DB_VERSION = 1;
const STATE_KEY = 'state';
export const SCHEMA_VERSION = 1;

export function defaultState() {
  return {
    version: SCHEMA_VERSION,
    onboarded: false,
    createdAt: today(),
    profile: {
      sex: 'male', birthYear: 1995, heightIn: 70, activity: 'moderate', units: 'lb', name: '', avatar: null,
    },
    goal: {
      type: 'maintain', ratePct: 0.5, dietStyle: 'balanced', proteinPerLb: 1.0,
      checkInDay: 1, goalWeight: null,
    },
    targets: null, // { kcal, protein, fat, carbs, fiber, expenditure, date }
    checkIns: [], // weekly check-in history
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
    settings: { usdaKey: '', lastBackup: null, mealNames: ['Breakfast', 'Lunch', 'Dinner', 'Snacks'] },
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
  out.training = { ...base.training, ...(saved.training || {}) };
  out.training.settings = {
    ...base.training.settings, ...(saved.training?.settings || {}),
  };
  out.training.settings.increments = {
    ...base.training.settings.increments, ...(saved.training?.settings?.increments || {}),
  };
  return out;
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
  const data = { app: 'forge', exportedAt: new Date().toISOString(), state };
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
  state = merge(defaultState(), data.state);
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

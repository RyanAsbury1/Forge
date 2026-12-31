import {
  html, useState, useEffect, useRef, today, addDays, fmt, fmtDate, uid, cls, parseYmd, isAndroid, num,
} from '../lib.js';
import { update, useStore, getState } from '../store.js';
import { entryTotals, dayIncluded, targetsOn } from '../nutrition/algo.js';
import {
  scale, addNutrients, searchLocal, searchUSDA, searchOFF, lookupBarcode, recipeToFood,
  servingOptions, MICROS, builtinFoods,
} from '../nutrition/foods.js';
import {
  Header, TopBar, Sheet, Seg, Field, NumInput, Empty, Icon, Glyph, Bar, go, back, toast, parseRoute,
} from './components.js';
import { MacroBars } from './today.js';
import { weekStart } from '../motivation.js';

const mealName = (s, i) => s.settings.mealNames[i] || `Meal ${i + 1}`;
const defaultMeal = () => 0;
// Minutes after midnight, rounded to the hour; the Food Log groups entries by hour.
export const nowMinutes = () => new Date().getHours() * 60;
export const fmtClock = (min) => {
  const h = Math.floor((min ?? 720) / 60) % 24;
  const m = (min ?? 720) % 60;
  const d = new Date(2000, 0, 1, h, m);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: m ? '2-digit' : undefined });
};
export const TIME_OPTIONS = Array.from({ length: 48 }, (_, i) => [i * 30, fmtClock(i * 30)]);
const fmtQty = (q) => String(Math.round((q || 0) * 100) / 100);
const pf = (n) => `P ${fmt(n.protein)} · C ${fmt(n.carbs)} · F ${fmt(n.fat)}`;

// Keep a compact copy of every food you log so recents and edits work offline.
export function rememberFood(s, food) {
  if (food.source === 'recipe') return;
  const { id, name, brand, source, barcode, per100, servings, verified } = food;
  s.foods[id] = { id, name, brand, source, barcode, per100, servings, verified, custom: s.foods[id]?.custom || food.custom };
  s.recentFoods = [id, ...s.recentFoods.filter((x) => x !== id)].slice(0, 80);
}

export function makeEntry(food, grams, servingLabel, qty, time) {
  return {
    id: uid(), time: time ?? nowMinutes(), foodId: food.id, name: food.name, brand: food.brand || '', grams, qty, servingLabel,
    n: scale(food.per100, grams), t: Date.now(),
  };
}

export function logFood(date, time, food, grams, servingLabel, qty) {
  update((s) => {
    rememberFood(s, food);
    s.foodLog[date] = [...(s.foodLog[date] || []), makeEntry(food, grams, servingLabel, qty, time)];
  });
}

function findFood(s, id) {
  if (!id) return null;
  if (id.startsWith('recipe:')) {
    const r = s.recipes[id.slice(7)];
    return r ? recipeToFood(r) : null;
  }
  return s.foods[id] || builtinFoods.find((f) => f.id === id) || null;
}

// ---------- Amount picker ----------
export function FoodSheet({ food, open, onClose, mode, initial }) {
  const s = useStore();
  const opts = food ? servingOptions(food) : [];
  const initIdx = initial ? Math.max(0, opts.findIndex((o) => o.label === initial.servingLabel)) : 0;
  const [idx, setIdx] = useState(initIdx);
  const [qty, setQty] = useState(initial?.qty ?? (opts[initIdx]?.label === 'g' ? 100 : 1));
  const [time, setTime] = useState(initial?.time ?? mode?.time ?? nowMinutes());
  const [showMore, setShowMore] = useState(false);
  if (!open || !food) return null;
  const serving = opts[idx] || opts[0];
  const grams = (serving?.g || 0) * (qty || 0);
  const n = scale(food.per100, grams);
  const fav = s.favorites.includes(food.id);

  const save = () => {
    if (!grams) { toast('Enter an amount'); return; }
    if (mode.type === 'recipe') {
      update((st) => {
        const r = st.recipes[mode.recipeId];
        r.items.push({ food: { id: food.id, name: food.name, brand: food.brand, per100: food.per100 }, grams, servingLabel: serving.label, qty });
        rememberFood(st, food);
      });
      toast(`Added to recipe`);
      onClose(true);
      return;
    }
    if (mode.type === 'edit') {
      update((st) => {
        const list = st.foodLog[mode.date] || [];
        const i = list.findIndex((e) => e.id === mode.entryId);
        if (i >= 0) list[i] = { ...makeEntry(food, grams, serving.label, qty, time), id: list[i].id, t: list[i].t };
      });
      onClose(true);
      return;
    }
    if (mode.type === 'basket') {
      update((st) => rememberFood(st, food));
      mode.onAdd(makeEntry(food, grams, serving.label, qty, mode.time));
      onClose(true);
      return;
    }
    logFood(mode.date, time, food, grams, serving.label, qty);
    toast(`Logged ${food.name}`);
    onClose(true);
  };

  return html`<${Sheet} open=${open} onClose=${() => onClose(false)} title=${food.name}
    actions=${food.source !== 'recipe' && html`<button class="icon-btn" aria-label=${fav ? 'Remove favorite' : 'Add favorite'}
      onClick=${() => update((st) => {
        rememberFood(st, food);
        st.favorites = fav ? st.favorites.filter((x) => x !== food.id) : [food.id, ...st.favorites];
      })}><${Icon} name="star" filled=${fav} /></button>`}>
    ${food.brand && html`<div class="small muted" style="margin-top:-8px;margin-bottom:10px">${food.brand}</div>`}
    <div class="grid2">
      <${Field} label="Amount"><${NumInput} value=${qty} onChange=${setQty} autoFocus /></${Field}>
      <${Field} label="Unit">
        <select class="input" value=${idx} onChange=${(e) => {
          const ni = Number(e.target.value);
          const o = opts[ni];
          if (o.label === 'g' && serving.label !== 'g') setQty(Math.round(grams) || 100);
          else if (o.label === 'oz' && serving.label !== 'oz') setQty(Math.round((grams / 28.35) * 10) / 10 || 1);
          else if (serving.label === 'g' || serving.label === 'oz') setQty(1);
          setIdx(ni);
        }}>
          ${opts.map((o, i) => html`<option value=${i}>${o.label}${o.label !== 'g' && o.label !== 'oz' ? ` (${fmt(o.g)} g)` : ''}</option>`)}
        </select>
      </${Field}>
    </div>
    ${mode.type === 'edit' && html`<${Field} label="Time">
      <select class="input" value=${time} onChange=${(e) => setTime(Number(e.target.value))}>${TIME_OPTIONS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>
    </${Field}>`}
    <div class="card" style="background:var(--surface-2)">
      <div class="row between"><div class="mid-num num">${fmt(n.kcal)} <span class="small muted">kcal</span></div>
        <div class="small muted num">${fmt(grams)} g</div></div>
      ${s.settings.hideCalories && html`<div class="tiny muted">Calories shown here for logging only.</div>`}
      <div class="grid3 mt8 small">
        <div><span class="dot" style="background:var(--protein)"></span> Protein <b class="num">${fmt(n.protein, 1)}</b></div>
        <div><span class="dot" style="background:var(--carbs)"></span> Carbs <b class="num">${fmt(n.carbs, 1)}</b></div>
        <div><span class="dot" style="background:var(--fat)"></span> Fat <b class="num">${fmt(n.fat, 1)}</b></div>
      </div>
      <button class="link-btn small mt8" onClick=${() => setShowMore(!showMore)}>${showMore ? 'Hide' : 'Show'} other nutrients</button>
      ${showMore && html`<table class="data mt8"><tbody>
        ${MICROS.map((m) => html`<tr><td>${m.label}</td><td>${n[m.k] == null ? '–' : `${fmt(n[m.k], m.unit === 'g' ? 1 : 0)} ${m.unit}`}</td></tr>`)}
      </tbody></table>`}
    </div>
    <div class="small muted mb8">Source: ${({ usda: 'USDA FoodData Central', off: 'Open Food Facts (community data; check against the label)', builtin: 'Built-in basics (USDA averages)', custom: 'Your custom food', recipe: 'Your recipe' })[food.source] || food.source}</div>
    <button class="btn primary block" onClick=${save}>${mode.type === 'edit' ? 'Save changes' : mode.type === 'recipe' ? 'Add to recipe' : mode.type === 'basket' ? 'Add to basket' : 'Log food'}</button>
    ${mode.type === 'edit' && html`<button class="btn danger block mt8" onClick=${() => { update((st) => { st.foodLog[mode.date] = (st.foodLog[mode.date] || []).filter((x) => x.id !== mode.entryId); }); onClose(true); }}>Delete</button>`}
  </${Sheet}>`;
}

// ---------- Quick add (also edits AI estimates) ----------
export function QuickAddSheet({ open, onClose, date, time: t0, entry, onAdd }) {
  const [v, setV] = useState(entry ? { ...entry.n, name: entry.name } : { kcal: null, protein: null, carbs: null, fat: null, name: '' });
  const [time, setTime] = useState(entry?.time ?? t0 ?? nowMinutes());
  const set = (k) => (x) => setV({ ...v, [k]: x });
  const calc = (v.protein || 0) * 4 + (v.carbs || 0) * 4 + (v.fat || 0) * 9;
  const save = () => {
    const kcal = v.kcal ?? (calc || null);
    if (!kcal) { toast('Enter calories or macros'); return; }
    const e = {
      ...(entry || {}), id: entry?.id || uid(), time, foodId: null, quick: entry ? entry.quick : true, name: v.name || 'Quick add', grams: entry?.grams || 0,
      n: { ...(entry?.n || {}), kcal, protein: v.protein || 0, carbs: v.carbs || 0, fat: v.fat || 0 }, t: entry?.t || Date.now(),
    };
    if (onAdd) { onAdd(e); onClose(true); return; }
    update((st) => {
      const list = st.foodLog[date] || [];
      const i = list.findIndex((x) => x.id === e.id);
      if (i >= 0) list[i] = e; else list.push(e);
      st.foodLog[date] = list;
    });
    onClose(true);
  };
  return html`<${Sheet} open=${open} onClose=${() => onClose(false)} title=${entry?.source === 'ai' ? 'AI estimate' : 'Quick Add'}>
    ${entry?.source === 'ai' && html`<p class="small muted" style="margin-top:-6px">${entry.servingLabel || ''} Estimated by AI. Correct anything that looks off.</p>`}
    <${Field} label="Label (optional)"><input class="input" value=${v.name} onInput=${(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Restaurant burrito" /></${Field}>
    <div class="grid2">
      <${Field} label="Calories"><${NumInput} value=${v.kcal} onChange=${set('kcal')} placeholder=${calc ? fmt(calc) : ''} suffix="cal" /></${Field}>
      <${Field} label="Protein"><${NumInput} value=${v.protein} onChange=${set('protein')} suffix="g" /></${Field}>
      <${Field} label="Carbs"><${NumInput} value=${v.carbs} onChange=${set('carbs')} suffix="g" /></${Field}>
      <${Field} label="Fat"><${NumInput} value=${v.fat} onChange=${set('fat')} suffix="g" /></${Field}>
    </div>
    ${!onAdd && html`<${Field} label="Time"><select class="input" value=${time} onChange=${(e) => setTime(Number(e.target.value))}>${TIME_OPTIONS.map(([x, l]) => html`<option value=${x}>${l}</option>`)}</select></${Field}>`}
    <button class="btn primary block" onClick=${save}>${onAdd ? 'Add to basket' : 'Save'}</button>
    ${entry && !onAdd && html`<button class="btn danger block mt8" onClick=${() => { update((st) => { st.foodLog[date] = (st.foodLog[date] || []).filter((x) => x.id !== entry.id); }); onClose(true); }}>Delete</button>`}
  </${Sheet}>`;
}

// ---------- Micronutrients ----------
export function NutrientsSheet({ open, onClose, entries }) {
  const s = useStore();
  if (!open) return null;
  const total = addNutrients(entries.map((e) => e.n));
  const foodsWith = (k) => entries.filter((e) => e.n[k] != null).length;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Nutrients">
    <p class="small muted">Totals only include foods that report each nutrient. Branded foods often skip micronutrients.</p>
    <table class="data"><thead><tr><th>Nutrient</th><th>Total</th><th>Goal</th><th>Data</th></tr></thead><tbody>
      ${MICROS.map((m) => {
        const goal = m.goal?.(targetsOn(s, today()) || s.targets, s.profile.sex);
        const v = total[m.k] || 0;
        let status = '';
        if (goal && m.kind === 'max' && v > goal) status = 'warn';
        if (goal && m.kind === 'min' && v >= goal) status = 'good';
        return html`<tr>
          <td>${m.label}</td>
          <td class=${status}>${fmt(v, m.unit === 'g' ? 1 : 0)} ${m.unit}${status === 'warn' ? ' ▲' : status === 'good' ? ' ✓' : ''}</td>
          <td class="muted">${goal ? `${m.kind === 'max' ? '≤' : '≥'} ${fmt(goal)}` : '–'}</td>
          <td class="muted">${foodsWith(m.k)}/${entries.length}</td>
        </tr>`;
      })}
    </tbody></table>
    <p class="tiny muted mt8">▲ above the suggested limit · ✓ reached the daily value</p>
  </${Sheet}>`;
}

// ---------- Diary ----------
const MACRO_TINT = { protein: 'var(--protein)', carbs: 'var(--carbs)', fat: 'var(--fat)' };
// Avatar tinted by the food's main source of calories.
export function FoodAvatar({ name, n }) {
  const k = n ? [['protein', n.protein * 4], ['carbs', n.carbs * 4], ['fat', n.fat * 9]].sort((x, y) => y[1] - x[1])[0] : null;
  const c = k && k[1] > 0 ? MACRO_TINT[k[0]] : null;
  return html`<span class="food-av" style=${c ? `background:color-mix(in srgb, ${c} 16%, transparent);color:${c}` : ''} aria-hidden="true">${(name || '?').trim().charAt(0).toUpperCase()}</span>`;
}
export const MacroPills = ({ n }) => html`<span class="row" style="gap:8px;display:inline-flex">
  <span class="mp p">P ${fmt(n.protein)}</span><span class="mp c">C ${fmt(n.carbs)}</span><span class="mp f">F ${fmt(n.fat)}</span></span>`;

export function SaveMealSheet({ items, defaultName, onClose }) {
  const [name, setName] = useState(defaultName);
  const save = () => {
    update((st) => {
      const id = uid();
      st.savedMeals[id] = {
        id, name: name || defaultName,
        items: items.map((e) => ({ foodId: e.foodId, name: e.name, grams: e.grams, qty: e.qty, servingLabel: e.servingLabel, n: e.n, quick: e.quick, source: e.source })),
      };
    });
    toast('Meal saved');
    onClose();
  };
  return html`<${Sheet} open onClose=${onClose} title="Save as meal">
    <p class="small muted">Save these ${items.length} items so you can log them together next time.</p>
    <${Field} label="Name"><input class="input" value=${name} onInput=${(e) => setName(e.target.value)} /></${Field}>
    <button class="btn primary block" onClick=${save}>Save meal</button>
  </${Sheet}>`;
}

// ---------- Scanner ----------
let zxingPromise = null;
function loadZxing() {
  if (window.ZXing) return Promise.resolve(window.ZXing);
  zxingPromise = zxingPromise || new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = './js/vendor/zxing.min.js';
    sc.onload = () => res(window.ZXing);
    sc.onerror = () => rej(new Error('Could not load the barcode reader'));
    document.head.appendChild(sc);
  });
  return zxingPromise;
}

export function Scanner({ onCode }) {
  const video = useRef(null);
  const [err, setErr] = useState(null);
  const [manual, setManual] = useState('');
  useEffect(() => {
    let stream;
    let stop = false;
    let timer;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current;
        v.srcObject = stream;
        await v.play();
        let detect;
        if ('BarcodeDetector' in window) {
          const bd = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
          detect = async () => (await bd.detect(v))[0]?.rawValue;
        } else {
          const Z = await loadZxing();
          const hints = new Map();
          hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
          hints.set(Z.DecodeHintType.TRY_HARDER, true);
          const reader = new Z.MultiFormatReader();
          reader.setHints(hints);
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          detect = async () => {
            const vw = v.videoWidth; const vh = v.videoHeight;
            if (!vw) return null;
            const sw = vw * 0.8; const sh = vh * 0.3;
            canvas.width = 800; canvas.height = Math.round((800 * sh) / sw);
            ctx.drawImage(v, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
            try {
              const bmp = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
              return reader.decode(bmp).getText();
            } catch { return null; }
          };
        }
        const loop = async () => {
          if (stop) return;
          const code = await detect().catch(() => null);
          if (code) { stop = true; stream.getTracks().forEach((t) => t.stop()); onCode(code); return; }
          timer = setTimeout(loop, 120);
        };
        loop();
      } catch (e) {
        setErr(e.name === 'NotAllowedError' ? (isAndroid ? 'Camera access was blocked. Tap the icon next to the address bar (or long-press the app icon → App info → Permissions) to allow it, or type the barcode below.' : 'Camera access was blocked. Allow it in Settings → Safari → Camera, or type the barcode below.') : `Camera unavailable: ${e.message}`);
      }
    })();
    return () => { stop = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return html`<div>
    ${err ? html`<div class="notice warn small">${err}</div>` : html`<div class="scanner">
      <video ref=${video} playsinline muted autoplay></video><div class="reticle"></div></div>
      <p class="small muted center mt8">Line the barcode up inside the box.</p>`}
    <div class="row mt8">
      <input class="input grow" inputmode="numeric" placeholder="Or type the barcode number" value=${manual} onInput=${(e) => setManual(e.target.value.replace(/\D/g, ''))} />
      <button class="btn" disabled=${manual.length < 6} onClick=${() => onCode(manual)}>Look up</button>
    </div>
  </div>`;
}

// ---------- Add food ----------
export function ResultRow({ food, onPick, sub }) {
  const sv = food.servings?.[0];
  const n = scale(food.per100, sv ? sv.g : 100);
  return html`<button class="result" onClick=${() => onPick(food)}>
    <${FoodAvatar} name=${food.name} n=${n} />
    <div class="grow" style="min-width:0">
      <div class="ellipsis" style="font-weight:560">${food.name}${food.verified ? html` <span class="tag good" style="margin-left:4px;vertical-align:1px">USDA</span>` : ''}</div>
      <div class="tiny muted ellipsis mt4">${food.brand ? `${food.brand} · ` : ''}${sv ? sv.label : '100 g'}${sub ? ` · ${sub}` : ''}</div>
      <div class="mt4"><${MacroPills} n=${n} /></div>
    </div>
    <div class="kcal">${fmt(n.kcal)}<small>cal</small></div>
  </button>`;
}

// ---------- Custom food ----------
// The label reader hands its values over here so you can check them before saving.
let labelDraft = null;
export const setLabelDraft = (d) => { labelDraft = d; };
const takeLabelDraft = () => { const d = labelDraft; labelDraft = null; return d; };
export function CustomFood() {
  const { params } = parseRoute();
  const s = useStore();
  const editId = params.id;
  const existing = editId ? s.foods[editId] : null;
  const exServing = existing?.servings?.[0];
  const [f, setF] = useState(() => {
    if (existing) {
      const g = exServing?.g || 100;
      const per = scale(existing.per100, g);
      return { name: existing.name, brand: existing.brand || '', barcode: existing.barcode || '', servingLabel: exServing?.label || '100 g', servingG: exServing ? g : null, ...per };
    }
    const label = takeLabelDraft();
    if (label) {
      return {
        ...label, barcode: params.barcode || '', servingLabel: label.servingLabel || '1 serving', servingG: label.servingG || null,
      };
    }
    return { name: '', brand: '', barcode: params.barcode || '', servingLabel: '1 serving', servingG: null };
  });
  const set = (k) => (v) => setF({ ...f, [k]: v });
  const save = () => {
    if (!f.name || f.kcal == null) { toast('Name and calories are required'); return; }
    const g = f.servingG || 100;
    const per100 = {};
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium', 'cholesterol', 'potassium']) {
      if (f[k] != null) per100[k] = (f[k] * 100) / g;
    }
    const id = existing?.id || `custom:${uid()}`;
    const food = {
      id, name: f.name, brand: f.brand, source: 'custom', custom: true, barcode: f.barcode || undefined, per100,
      servings: [{ label: f.servingG ? `${f.servingLabel} (${fmt(f.servingG)} g)` : f.servingLabel || '1 serving', g }],
    };
    update((st) => { st.foods[id] = food; });
    toast('Food saved');
    if (params.recipe) go(`/food/add?recipe=${params.recipe}&tab=mine`);
    else if (params.date) go(`/log?date=${params.date}&tab=library&lib=foods${params.time ? `&time=${params.time}` : ''}`);
    else back('/more/foods');
  };
  const num = (label, k, suffix = 'g') => html`<${Field} label=${label}><${NumInput} value=${f[k]} onChange=${set(k)} suffix=${suffix} /></${Field}>`;
  return html`<div class="screen">
    <${Header} backTo="" title=${existing ? 'Edit food' : 'Custom food'} />
    <p class="small muted">${f.kcal != null && !existing ? 'Read from your label photo. Check each number against the label before saving.' : 'Enter values from the nutrition label for one serving.'}</p>
    <${Field} label="Name"><input class="input" value=${f.name} onInput=${(e) => set('name')(e.target.value)} /></${Field}>
    <${Field} label="Brand (optional)"><input class="input" value=${f.brand} onInput=${(e) => set('brand')(e.target.value)} /></${Field}>
    <div class="grid2">
      <${Field} label="Serving name"><input class="input" value=${f.servingLabel} onInput=${(e) => set('servingLabel')(e.target.value)} /></${Field}>
      <${Field} label="Serving weight" hint="Optional, lets you log by grams"><${NumInput} value=${f.servingG} onChange=${set('servingG')} suffix="g" /></${Field}>
    </div>
    <div class="grid2">
      ${num('Calories', 'kcal', 'kcal')}${num('Protein', 'protein')}${num('Carbs', 'carbs')}${num('Fat', 'fat')}
      ${num('Fiber', 'fiber')}${num('Sugar', 'sugar')}${num('Saturated fat', 'satFat')}${num('Sodium', 'sodium', 'mg')}
    </div>
    <${Field} label="Barcode (optional)"><input class="input" inputmode="numeric" value=${f.barcode} onInput=${(e) => set('barcode')(e.target.value)} /></${Field}>
    <button class="btn primary block" onClick=${save}>Save food</button>
    ${existing && html`<button class="btn danger block mt8" onClick=${() => { if (confirm('Delete this food? Past diary entries keep their numbers.')) { update((st) => { delete st.foods[existing.id]; st.recentFoods = st.recentFoods.filter((x) => x !== existing.id); st.favorites = st.favorites.filter((x) => x !== existing.id); }); back('/more/foods'); } }}>Delete food</button>`}
  </div>`;
}

// ---------- Recipe editor ----------
export function RecipeEditor() {
  const s = useStore();
  const { params } = parseRoute();
  const r = s.recipes[params.id];
  if (!r) return html`<div class="screen"><${Header} backTo="/food" title="Recipe" /><${Empty}>Recipe not found.</${Empty}></div>`;
  const food = recipeToFood(r);
  const per = scale(food.per100, food.servings[0].g);
  const set = (patch) => update((st) => Object.assign(st.recipes[r.id], patch));
  const raw = r.items.reduce((a, i) => a + i.grams, 0);
  return html`<div class="screen">
    <${Header} backTo="" title="Recipe" />
    <${Field} label="Name"><input class="input" value=${r.name} onInput=${(e) => set({ name: e.target.value })} onFocus=${(e) => r.name === 'New recipe' && e.target.select()} /></${Field}>
    <div class="grid2">
      <${Field} label="Servings it makes"><${NumInput} value=${r.servings} onChange=${(v) => set({ servings: v || 1 })} /></${Field}>
      <${Field} label="Cooked weight (optional)" hint=${`Raw total ${fmt(raw)} g`}><${NumInput} value=${r.cookedWeight} onChange=${(v) => set({ cookedWeight: v })} suffix="g" /></${Field}>
    </div>
    <div class="section-label">Ingredients</div>
    <div class="list">
      ${r.items.length === 0 && html`<div class="empty small">No ingredients yet.</div>`}
      ${r.items.map((it, i) => html`<div class="list-item">
        <div class="grow" style="min-width:0"><div class="ellipsis">${it.food.name}</div>
          <div class="small muted">${fmtQty(it.qty)} × ${it.servingLabel} · ${fmt(it.grams)} g</div></div>
        <div class="num">${fmt(scale(it.food.per100, it.grams).kcal)}</div>
        <button class="icon-btn" aria-label="Remove ingredient" onClick=${() => update((st) => { st.recipes[r.id].items.splice(i, 1); })}><${Icon} name="close" /></button>
      </div>`)}
    </div>
    <button class="btn block" onClick=${() => go(`/food/add?recipe=${r.id}`)}>+ Add ingredient</button>
    <div class="card mt12">
      <div class="small muted">Per serving${r.cookedWeight ? ` (${fmt(food.servings[0].g)} g cooked)` : ''}</div>
      <div class="mid-num num">${fmt(per.kcal)} kcal</div>
      <div class="small num mt8">${pf(per)}</div>
    </div>
    ${params.date && html`<button class="btn primary block" disabled=${!r.items.length}
      onClick=${() => { logFood(params.date, params.time != null ? Number(params.time) : nowMinutes(), food, food.servings[0].g, food.servings[0].label, 1); go(`/food?date=${params.date}`); }}>Log 1 serving</button>`}
    <button class="btn danger block mt8" onClick=${() => { if (confirm(`Delete recipe "${r.name}"?`)) { update((st) => { delete st.recipes[r.id]; }); back('/more/recipes'); } }}>Delete recipe</button>
  </div>`;
}

export { findFood };

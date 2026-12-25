import {
  html, useState, useEffect, useRef, today, addDays, fmt, fmtDate, uid,
} from '../lib.js';
import { update, useStore, getState } from '../store.js';
import { entryTotals, dayIncluded } from '../nutrition/algo.js';
import {
  scale, addNutrients, searchLocal, searchUSDA, searchOFF, lookupBarcode, recipeToFood,
  servingOptions, MICROS, builtinFoods,
} from '../nutrition/foods.js';
import {
  Header, Sheet, Seg, Field, NumInput, Empty, go, back, toast, parseRoute,
} from './components.js';
import { MacroBars } from './today.js';

const mealName = (s, i) => s.settings.mealNames[i] || `Meal ${i + 1}`;
const fmtQty = (q) => String(Math.round((q || 0) * 100) / 100);
const pf = (n) => `P ${fmt(n.protein)} · C ${fmt(n.carbs)} · F ${fmt(n.fat)}`;

// Keep a compact copy of every food you log so recents and edits work offline.
function rememberFood(s, food) {
  if (food.source === 'recipe') return;
  const { id, name, brand, source, barcode, per100, servings, verified } = food;
  s.foods[id] = { id, name, brand, source, barcode, per100, servings, verified, custom: s.foods[id]?.custom || food.custom };
  s.recentFoods = [id, ...s.recentFoods.filter((x) => x !== id)].slice(0, 80);
}

function makeEntry(food, grams, servingLabel, qty, meal) {
  return {
    id: uid(), meal, foodId: food.id, name: food.name, brand: food.brand || '', grams, qty, servingLabel,
    n: scale(food.per100, grams), t: Date.now(),
  };
}

export function logFood(date, meal, food, grams, servingLabel, qty) {
  update((s) => {
    rememberFood(s, food);
    s.foodLog[date] = [...(s.foodLog[date] || []), makeEntry(food, grams, servingLabel, qty, meal)];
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
  const [meal, setMeal] = useState(initial?.meal ?? mode?.meal ?? 0);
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
        if (i >= 0) list[i] = { ...makeEntry(food, grams, serving.label, qty, meal), id: list[i].id, t: list[i].t };
      });
      onClose(true);
      return;
    }
    logFood(mode.date, meal, food, grams, serving.label, qty);
    toast(`Logged ${food.name}`);
    onClose(true);
  };

  return html`<${Sheet} open=${open} onClose=${() => onClose(false)} title=${food.name}
    actions=${food.source !== 'recipe' && html`<button class="icon-btn" aria-label=${fav ? 'Remove favorite' : 'Add favorite'}
      onClick=${() => update((st) => {
        rememberFood(st, food);
        st.favorites = fav ? st.favorites.filter((x) => x !== food.id) : [food.id, ...st.favorites];
      })}>${fav ? '★' : '☆'}</button>`}>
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
    ${mode.type !== 'recipe' && html`<${Field} label="Meal">
      <${Seg} small options=${s.settings.mealNames.map((m, i) => [i, m])} value=${meal} onChange=${setMeal} />
    </${Field}>`}
    <div class="card" style="background:var(--surface-2)">
      <div class="row between"><div class="mid-num num">${fmt(n.kcal)} <span class="small muted">kcal</span></div>
        <div class="small muted num">${fmt(grams)} g</div></div>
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
    <button class="btn primary block" onClick=${save}>${mode.type === 'edit' ? 'Save changes' : mode.type === 'recipe' ? 'Add to recipe' : 'Log food'}</button>
  </${Sheet}>`;
}

// ---------- Quick add ----------
function QuickAddSheet({ open, onClose, date, meal: initialMeal, entry }) {
  const s = useStore();
  const [v, setV] = useState(entry ? { ...entry.n, name: entry.name } : { kcal: null, protein: null, carbs: null, fat: null, name: '' });
  const [meal, setMeal] = useState(entry?.meal ?? initialMeal ?? 0);
  const set = (k) => (x) => setV({ ...v, [k]: x });
  const calc = (v.protein || 0) * 4 + (v.carbs || 0) * 4 + (v.fat || 0) * 9;
  const save = () => {
    const kcal = v.kcal ?? (calc || null);
    if (!kcal) { toast('Enter calories or macros'); return; }
    const e = {
      id: entry?.id || uid(), meal, foodId: null, quick: true, name: v.name || 'Quick add', grams: 0,
      n: { kcal, protein: v.protein || 0, carbs: v.carbs || 0, fat: v.fat || 0 }, t: entry?.t || Date.now(),
    };
    update((st) => {
      const list = st.foodLog[date] || [];
      const i = list.findIndex((x) => x.id === e.id);
      if (i >= 0) list[i] = e; else list.push(e);
      st.foodLog[date] = list;
    });
    onClose(true);
  };
  return html`<${Sheet} open=${open} onClose=${() => onClose(false)} title="Quick add">
    <${Field} label="Label (optional)"><input class="input" value=${v.name} onInput=${(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Restaurant burrito" /></${Field}>
    <div class="grid2">
      <${Field} label="Calories"><${NumInput} value=${v.kcal} onChange=${set('kcal')} placeholder=${calc ? fmt(calc) : ''} suffix="kcal" /></${Field}>
      <${Field} label="Protein"><${NumInput} value=${v.protein} onChange=${set('protein')} suffix="g" /></${Field}>
      <${Field} label="Carbs"><${NumInput} value=${v.carbs} onChange=${set('carbs')} suffix="g" /></${Field}>
      <${Field} label="Fat"><${NumInput} value=${v.fat} onChange=${set('fat')} suffix="g" /></${Field}>
    </div>
    <${Field} label="Meal"><${Seg} small options=${s.settings.mealNames.map((m, i) => [i, m])} value=${meal} onChange=${setMeal} /></${Field}>
    <button class="btn primary block" onClick=${save}>Save</button>
  </${Sheet}>`;
}

// ---------- Micronutrients ----------
function NutrientsSheet({ open, onClose, entries }) {
  const s = useStore();
  if (!open) return null;
  const total = addNutrients(entries.map((e) => e.n));
  const foodsWith = (k) => entries.filter((e) => e.n[k] != null).length;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Nutrients">
    <p class="small muted">Totals only include foods that report each nutrient. Branded foods often skip micronutrients.</p>
    <table class="data"><thead><tr><th>Nutrient</th><th>Total</th><th>Goal</th><th>Data</th></tr></thead><tbody>
      ${MICROS.map((m) => {
        const goal = m.goal?.(s.targets, s.profile.sex);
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
export function FoodDiary() {
  const s = useStore();
  const { params } = parseRoute();
  const date = params.date || today();
  const setDate = (d) => go(`/food?date=${d}`);
  const entries = s.foodLog[date] || [];
  const totals = entryTotals(entries);
  const [editing, setEditing] = useState(null);
  const [quick, setQuick] = useState(null);
  const [micro, setMicro] = useState(false);
  const [saveMeal, setSaveMeal] = useState(null);
  const included = dayIncluded(s, date);
  const status = s.dayStatus[date];

  const copyYesterday = () => {
    const prev = s.foodLog[addDays(date, -1)] || [];
    if (!prev.length) { toast('Nothing logged the day before'); return; }
    update((st) => { st.foodLog[date] = [...(st.foodLog[date] || []), ...prev.map((e) => ({ ...e, id: uid(), t: Date.now() }))]; });
    toast(`Copied ${prev.length} items`);
  };
  const openEntry = (e) => {
    if (e.quick) { setQuick({ entry: e }); return; }
    const food = findFood(s, e.foodId);
    if (!food) { toast('Food details unavailable'); return; }
    setEditing({ food, entry: e });
  };
  const del = (e) => update((st) => { st.foodLog[date] = (st.foodLog[date] || []).filter((x) => x.id !== e.id); });

  return html`<div class="screen">
    <${Header} title="Food" right=${html`<button class="btn small" onClick=${() => setMicro(true)}>Nutrients</button>`} />
    <div class="date-nav">
      <button class="icon-btn" onClick=${() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
      <label class="label" style="position:relative;padding:6px 12px">${fmtDate(date)} ▾<input type="date" value=${date} aria-label="Pick a date"
        style="position:absolute;inset:0;opacity:0;width:100%" onChange=${(e) => e.target.value && setDate(e.target.value)} /></label>
      <button class="icon-btn" onClick=${() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
    </div>
    <div class="card">
      <div class="row between"><div><span class="mid-num num">${fmt(totals.kcal)}</span><span class="muted"> / ${fmt(s.targets?.kcal)} kcal</span></div>
        <span class="small muted num">${s.targets ? `${fmt(s.targets.kcal - totals.kcal)} left` : ''}</span></div>
      <div class="mt12"><${MacroBars} eaten=${totals} targets=${s.targets} /></div>
    </div>

    ${s.settings.mealNames.map((m, i) => {
      const list = entries.filter((e) => e.meal === i);
      const mt = entryTotals(list);
      return html`<div class="list">
        <div class="meal-head">
          <div><h3>${m}</h3><div class="small muted num">${fmt(mt.kcal)} kcal · ${pf(mt)}</div></div>
          <div class="row" style="gap:4px">
            ${list.length > 0 && html`<button class="btn ghost small" onClick=${() => setSaveMeal({ meal: i, items: list })}>Save</button>`}
            <button class="btn small" onClick=${() => go(`/food/add?date=${date}&meal=${i}`)}>+ Add</button>
          </div>
        </div>
        ${list.map((e) => html`<div class="entry">
          <button class="grow" style="background:none;border:0;text-align:left;padding:0;color:inherit;min-width:0" onClick=${() => openEntry(e)}>
            <div class="ellipsis">${e.name}</div>
            <div class="macros num">${e.quick ? 'Quick add' : `${fmtQty(e.qty)} × ${e.servingLabel}`} · ${pf(e.n)}</div>
          </button>
          <div class="num" style="font-weight:600">${fmt(e.n.kcal)}</div>
          <button class="icon-btn" style="width:30px;height:30px;font-size:14px" aria-label=${`Delete ${e.name}`} onClick=${() => del(e)}>✕</button>
        </div>`)}
      </div>`;
    })}

    <div class="row wrap">
      <button class="btn small" onClick=${copyYesterday}>Copy previous day</button>
      <button class="btn small" onClick=${() => setQuick({ meal: 0 })}>Quick add</button>
    </div>
    ${date < today() && html`<div class="card mt12 tight">
      <div class="row between">
        <div class="grow"><div class="small"><b>Use this day for expenditure?</b></div>
          <div class="tiny muted">${included ? 'Yes: counted as a complete log.' : 'No: ignored by the algorithm.'} Turn off if you forgot to log something.</div></div>
        <select class="input" style="width:auto" value=${status || 'auto'} onChange=${(e) => update((st) => {
          if (e.target.value === 'auto') delete st.dayStatus[date]; else st.dayStatus[date] = e.target.value;
        })}>
          <option value="auto">Auto</option><option value="complete">Complete${entries.length ? '' : ' (fasted)'}</option><option value="partial">Incomplete</option>
        </select>
      </div>
    </div>`}

    ${editing && html`<${FoodSheet} open food=${editing.food} initial=${editing.entry}
      mode=${{ type: 'edit', date, entryId: editing.entry.id }} onClose=${() => setEditing(null)} />`}
    ${quick && html`<${QuickAddSheet} open date=${date} meal=${quick.meal} entry=${quick.entry} onClose=${() => setQuick(null)} />`}
    <${NutrientsSheet} open=${micro} onClose=${() => setMicro(false)} entries=${entries} />
    ${saveMeal && html`<${SaveMealSheet} items=${saveMeal.items} defaultName=${`${mealName(s, saveMeal.meal)} ${fmtDate(date, { noRelative: true })}`} onClose=${() => setSaveMeal(null)} />`}
  </div>`;
}

function SaveMealSheet({ items, defaultName, onClose }) {
  const [name, setName] = useState(defaultName);
  const save = () => {
    update((st) => {
      const id = uid();
      st.savedMeals[id] = {
        id, name: name || defaultName,
        items: items.map((e) => ({ foodId: e.foodId, name: e.name, grams: e.grams, qty: e.qty, servingLabel: e.servingLabel, n: e.n, quick: e.quick })),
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

function Scanner({ onCode }) {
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
        setErr(e.name === 'NotAllowedError' ? 'Camera access was blocked. Allow it in Settings → Safari → Camera, or type the barcode below.' : `Camera unavailable: ${e.message}`);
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
function ResultRow({ food, onPick, sub }) {
  const sv = food.servings?.[0];
  const n = scale(food.per100, sv ? sv.g : 100);
  return html`<button class="list-item" onClick=${() => onPick(food)}>
    <div class="grow" style="min-width:0">
      <div class="ellipsis">${food.name}</div>
      <div class="small muted ellipsis">${food.brand ? `${food.brand} · ` : ''}${sv ? sv.label : '100 g'} · ${pf(n)}${sub ? ` · ${sub}` : ''}</div>
    </div>
    ${food.verified && html`<span class="tag good" title="USDA generic food">USDA</span>`}
    <div class="num" style="font-weight:600">${fmt(n.kcal)}</div>
  </button>`;
}

export function AddFood() {
  const s = useStore();
  const { params } = parseRoute();
  const mode = params.recipe ? { type: 'recipe', recipeId: params.recipe } : { type: 'diary', date: params.date || today(), meal: Number(params.meal || 0) };
  const [tab, setTab] = useState(params.tab || 'search');
  const [q, setQ] = useState('');
  const [online, setOnline] = useState({ usda: null, off: null, branded: null, loading: false, error: null });
  const [picked, setPicked] = useState(null);
  const [quick, setQuick] = useState(false);
  const [scanMsg, setScanMsg] = useState(null);
  const [scanKey, setScanKey] = useState(0);

  const local = q.trim().length >= 2 ? searchLocal(s, q.trim()) : [];
  const runSearch = async () => {
    const term = q.trim();
    if (term.length < 2) return;
    setOnline({ usda: null, off: null, branded: null, loading: true, error: null });
    const [u, o] = await Promise.allSettled([searchUSDA(term, s.settings.usdaKey), searchOFF(term)]);
    setOnline({
      usda: u.status === 'fulfilled' ? u.value : [], off: o.status === 'fulfilled' ? o.value : [], branded: null, loading: false,
      error: [u, o].filter((x) => x.status === 'rejected').map((x) => x.reason.message).join(' ') || null,
    });
  };
  const moreBranded = async () => {
    try {
      const b = await searchUSDA(q.trim(), s.settings.usdaKey, { branded: true });
      setOnline({ ...online, branded: b });
    } catch (e) { toast(e.message); }
  };
  const onScan = async (code) => {
    setScanMsg(`Looking up ${code}…`);
    const food = await lookupBarcode(getState(), code, s.settings.usdaKey);
    if (food) { setScanMsg(null); setPicked(food); } else {
      setScanMsg(html`No match for ${code}. <a href=${`#/food/custom?barcode=${code}&date=${mode.date || ''}&meal=${mode.meal ?? ''}&recipe=${mode.recipeId || ''}`}>Create it as a custom food</a> from the label, and it'll scan instantly next time.`);
    }
  };
  const closePicked = (saved) => {
    setPicked(null);
    if (saved && mode.type === 'recipe') go(`/food/recipe?id=${mode.recipeId}`);
  };
  const logSaved = (m) => {
    update((st) => {
      const list = st.foodLog[mode.date] || [];
      for (const it of m.items) list.push({ ...it, id: uid(), meal: mode.meal, t: Date.now() });
      st.foodLog[mode.date] = list;
    });
    toast(`Logged ${m.name}`);
    go(`/food?date=${mode.date}`);
  };

  const recents = [...new Set([...s.favorites, ...s.recentFoods])].map((id) => findFood(s, id)).filter(Boolean);
  const mine = [...Object.values(s.recipes).map(recipeToFood), ...Object.values(s.foods).filter((f) => f.custom)];
  const tabs = [['search', 'Search'], ['scan', 'Scan'], ['recent', 'Recent'], ['mine', 'Mine']];
  if (mode.type === 'diary') tabs.push(['meals', 'Meals']);

  return html`<div class="screen">
    <${Header} backTo="" title=${mode.type === 'recipe' ? 'Add ingredient' : `Add to ${mealName(s, mode.meal)}`}
      sub=${mode.type === 'diary' ? fmtDate(mode.date) : s.recipes[mode.recipeId]?.name}
      right=${mode.type === 'diary' && html`<button class="btn small" onClick=${() => setQuick(true)}>Quick add</button>`} />
    <${Seg} options=${tabs} value=${tab} onChange=${(t) => { setTab(t); setScanKey(scanKey + 1); setScanMsg(null); }} />
    <div class="mt12"></div>

    ${tab === 'search' && html`<form class="row mb8" onSubmit=${(e) => { e.preventDefault(); runSearch(); document.activeElement?.blur(); }}>
        <input class="input grow" type="search" placeholder="Search foods" value=${q} autoFocus
          onInput=${(e) => setQ(e.target.value)} enterkeyhint="search" />
        <button class="btn primary" type="submit">Search</button>
      </form>
      ${local.length > 0 && html`<div class="section-label">Your foods & basics</div>
        <div class="list">${local.map((f) => html`<${ResultRow} food=${f} onPick=${setPicked} />`)}</div>`}
      ${online.loading && html`<div class="empty small">Searching USDA and Open Food Facts…</div>`}
      ${online.error && html`<div class="notice warn small">${online.error}</div>`}
      ${online.usda?.length > 0 && html`<div class="section-label">Generic foods (USDA)</div>
        <div class="list">${online.usda.map((f) => html`<${ResultRow} food=${f} onPick=${setPicked} />`)}</div>`}
      ${online.off?.length > 0 && html`<div class="section-label">Branded (Open Food Facts)</div>
        <div class="list">${online.off.map((f) => html`<${ResultRow} food=${f} onPick=${setPicked} />`)}</div>`}
      ${online.usda && !online.branded && html`<button class="btn block small" onClick=${moreBranded}>More branded results (USDA)</button>`}
      ${online.branded?.length > 0 && html`<div class="section-label">Branded (USDA)</div>
        <div class="list">${online.branded.map((f) => html`<${ResultRow} food=${f} onPick=${setPicked} />`)}</div>`}
      ${!q && html`<p class="small muted center mt16">Type a food and tap Search. Basics and your own foods show up as you type; online databases search on submit.</p>`}
      <div class="row mt12"><button class="btn small grow" onClick=${() => go(`/food/custom?date=${mode.date || ''}&meal=${mode.meal ?? ''}&recipe=${mode.recipeId || ''}`)}>+ Custom food</button></div>`}

    ${tab === 'scan' && html`<div>
      ${!picked && !scanMsg && html`<${Scanner} key=${scanKey} onCode=${onScan} />`}
      ${scanMsg && html`<div class="notice small">${scanMsg}</div><button class="btn block" onClick=${() => { setScanMsg(null); setScanKey(scanKey + 1); }}>Scan again</button>`}
    </div>`}

    ${tab === 'recent' && (recents.length
      ? html`<div class="list">${recents.map((f) => html`<${ResultRow} food=${f} onPick=${setPicked} sub=${s.favorites.includes(f.id) ? '★' : ''} />`)}</div>`
      : html`<${Empty}>Foods you log show up here. Star a food to pin it.</${Empty}>`)}

    ${tab === 'mine' && html`<div>
      <div class="row mb8">
        <button class="btn small grow" onClick=${() => go(`/food/custom?date=${mode.date || ''}&meal=${mode.meal ?? ''}&recipe=${mode.recipeId || ''}`)}>+ Custom food</button>
        ${mode.type === 'diary' && html`<button class="btn small grow" onClick=${() => {
          const id = uid();
          update((st) => { st.recipes[id] = { id, name: 'New recipe', items: [], servings: 1, cookedWeight: null }; });
          go(`/food/recipe?id=${id}&date=${mode.date}&meal=${mode.meal}`);
        }}>+ Recipe</button>`}
      </div>
      ${mine.length ? html`<div class="list">${mine.map((f) => html`<${ResultRow} food=${f} onPick=${setPicked}
        sub=${f.source === 'recipe' ? 'Recipe' : 'Custom'} />`)}</div>` : html`<${Empty}>No custom foods or recipes yet.</${Empty}>`}
      ${mine.some((f) => f.source === 'recipe') && html`<p class="tiny muted">Edit recipes from More → Recipes.</p>`}
    </div>`}

    ${tab === 'meals' && (Object.keys(s.savedMeals).length
      ? html`<div class="list">${Object.values(s.savedMeals).map((m) => {
        const t = entryTotals(m.items);
        return html`<div class="list-item">
          <div class="grow"><div>${m.name}</div><div class="small muted">${m.items.length} items · ${fmt(t.kcal)} kcal · ${pf(t)}</div></div>
          <button class="btn small primary" onClick=${() => logSaved(m)}>Log</button>
          <button class="icon-btn" aria-label=${`Delete ${m.name}`} onClick=${() => confirm(`Delete saved meal "${m.name}"?`) && update((st) => { delete st.savedMeals[m.id]; })}>✕</button>
        </div>`;
      })}</div>`
      : html`<${Empty}>In the diary, tap <b>Save</b> on a meal to reuse it here.</${Empty}>`)}

    ${picked && html`<${FoodSheet} open food=${picked} mode=${mode} onClose=${closePicked} key=${picked.id} />`}
    ${quick && html`<${QuickAddSheet} open date=${mode.date} meal=${mode.meal} onClose=${(saved) => { setQuick(false); if (saved) go(`/food?date=${mode.date}`); }} />`}
  </div>`;
}

// ---------- Custom food ----------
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
    else if (params.date) go(`/food/add?date=${params.date}&meal=${params.meal || 0}&tab=mine`);
    else back('/more/foods');
  };
  const num = (label, k, suffix = 'g') => html`<${Field} label=${label}><${NumInput} value=${f[k]} onChange=${set(k)} suffix=${suffix} /></${Field}>`;
  return html`<div class="screen">
    <${Header} backTo="" title=${existing ? 'Edit food' : 'Custom food'} />
    <p class="small muted">Enter values from the nutrition label for one serving.</p>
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
    <${Header} backTo=${params.date ? `/food?date=${params.date}` : '/more/recipes'} title="Recipe" />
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
        <button class="icon-btn" aria-label="Remove ingredient" onClick=${() => update((st) => { st.recipes[r.id].items.splice(i, 1); })}>✕</button>
      </div>`)}
    </div>
    <button class="btn block" onClick=${() => go(`/food/add?recipe=${r.id}`)}>+ Add ingredient</button>
    <div class="card mt12">
      <div class="small muted">Per serving${r.cookedWeight ? ` (${fmt(food.servings[0].g)} g cooked)` : ''}</div>
      <div class="mid-num num">${fmt(per.kcal)} kcal</div>
      <div class="small num mt8">${pf(per)}</div>
    </div>
    ${params.date && html`<button class="btn primary block" disabled=${!r.items.length}
      onClick=${() => { logFood(params.date, Number(params.meal || 0), food, food.servings[0].g, food.servings[0].label, 1); go(`/food?date=${params.date}`); }}>Log 1 serving</button>`}
    <button class="btn danger block mt8" onClick=${() => { if (confirm(`Delete recipe "${r.name}"?`)) { update((st) => { delete st.recipes[r.id]; }); back('/more/recipes'); } }}>Delete recipe</button>
  </div>`;
}

export { findFood };

// Sheets for the health data you log yourself: Morning Check-In, Water and Cardio.
// Any screen can open one with openSheet('checkin' | 'water' | 'cardio' | 'weight' | 'quick').
import {
  html, useState, useEffect, today, addDays, fmt, fmtDate, cls, isIOS,
} from '../lib.js';
import { update, useStore } from '../store.js';
import {
  tracking, on, healthDay, setDay, addWater, setDated, addCardio, removeCardio, latestDated,
  parseHealthText, fmtH, CARDIO_TYPES, METRICS,
} from '../health.js';
import {
  Sheet, Field, NumInput, Icon, Glyph, Picker, Rings, Seg, toast, go,
} from './components.js';
import { WeightSheet, defaultMeal } from './today.js';
import { QuickAddSheet } from './food.js';

let current = null;
const listeners = new Set();
export function openSheet(name, props = {}) {
  current = { name, props, n: Date.now() };
  listeners.forEach((l) => l());
}
export function SheetHost() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  if (!current) return null;
  const close = () => { current = null; force((n) => n + 1); };
  const { name, props, n } = current;
  const C = {
    checkin: CheckInSheet, water: WaterSheet, cardio: CardioSheet, weight: WeightSheet, quick: QuickAddSheet,
  }[name];
  if (!C) return null;
  const extra = name === 'quick' ? { date: today(), meal: defaultMeal() } : {};
  return html`<${C} key=${n} open onClose=${close} ...${extra} ...${props} />`;
}

function Row({ glyph, color, label, children }) {
  return html`<div class="field">
    <label class="row" style="gap:8px"><span class="fi" style="width:20px;height:20px"><${Glyph} name=${glyph} color=${color} /></span>${label}</label>
    ${children}
  </div>`;
}

export function CheckInSheet({ open, onClose, date: d0 }) {
  const s = useStore();
  const t = today();
  const [date, setDate] = useState(d0 || t);
  const row = healthDay(s, date);
  const morning = new Date().getHours() < 12;
  const [stepsDay, setStepsDay] = useState(morning ? 'yesterday' : 'today');
  const stepsDate = stepsDay === 'yesterday' ? addDays(date, -1) : date;
  const [v, setV] = useState(() => ({
    weight: s.weights[date] ?? null,
    sleep: row.sleep ?? null,
    energy: row.energy ?? null,
    rhr: row.rhr ?? null,
    hrv: row.hrv ?? null,
    steps: healthDay(s, stepsDate).steps ?? null,
    bodyFat: s.health?.bodyFat?.[date] ?? null,
    vo2: s.health?.vo2?.[date] ?? null,
    activeKcal: healthDay(s, addDays(date, -1)).activeKcal ?? null,
    restingKcal: healthDay(s, addDays(date, -1)).restingKcal ?? null,
  }));
  const [pasteBox, setPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const set = (k) => (x) => setV((p) => ({ ...p, [k]: x }));
  const tr = tracking(s);

  const applyParsed = (text) => {
    const p = parseHealthText(text);
    const n = Object.keys(p).length;
    if (!n) { toast('No Health values found in that text'); return false; }
    setV((cur) => ({ ...cur, ...p }));
    if (p.steps != null) setStepsDay('yesterday');
    toast(`Filled ${n} value${n === 1 ? '' : 's'} from Apple Health`);
    return true;
  };
  const paste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (applyParsed(text)) return;
    } catch { /* clipboard blocked: fall back to a paste box */ }
    setPasteBox(true);
  };

  const save = () => {
    if (v.weight != null && (v.weight < 50 || v.weight > 700)) { toast('Enter your weight in lb'); return; }
    if (v.sleep != null && (v.sleep < 0 || v.sleep > 16)) { toast('Enter sleep in hours, like 7.5'); return; }
    update((st) => {
      if (v.weight != null) st.weights[date] = v.weight;
      setDay(st, date, {
        sleep: v.sleep, energy: v.energy, rhr: on(st, 'rhr') ? v.rhr : row.rhr, hrv: on(st, 'hrv') ? v.hrv : row.hrv,
      });
      if (v.steps != null || healthDay(st, stepsDate).steps != null) setDay(st, stepsDate, { steps: v.steps });
      if (on(st, 'bodyFat')) setDated(st, 'bodyFat', date, v.bodyFat);
      if (on(st, 'vo2')) setDated(st, 'vo2', date, v.vo2);
      // Apple Watch energy is a full day's total, so it belongs to yesterday.
      if (on(st, 'watchKcal')) setDay(st, addDays(date, -1), { activeKcal: v.activeKcal, restingKcal: v.restingKcal, totalKcal: null });
    });
    toast('Check-in saved');
    onClose();
  };
  const lastVo2 = latestDated(s, 'vo2');
  return html`<${Sheet} open=${open} onClose=${onClose} title="Morning Check-In">
    <p class="small muted" style="margin:-2px 0 14px">${date === t ? 'How did you wake up?' : fmtDate(date, { noRelative: true })} Fill in what you have. Every field is optional.</p>
    <button class="btn block mb16" onClick=${paste}><${Glyph} name="apple" />Paste from Apple Health</button>
    ${pasteBox && html`<div class="card inner mb16">
      <div class="small muted mb8">Paste the text your Forge Shortcut copied:</div>
      <textarea class="input" rows="3" value=${pasteText} onInput=${(e) => setPasteText(e.target.value)} placeholder="steps=8123 sleep=7.4 rhr=56 hrv=48 active=640 restingenergy=1780"></textarea>
      <div class="row mt8"><button class="btn small" onClick=${() => go('/more/help?topic=health')}>Set up the Shortcut</button>
        <button class="btn small primary grow" onClick=${() => { if (applyParsed(pasteText)) setPasteBox(false); }}>Fill in</button></div>
    </div>`}
    <div class="grid2">
      <${Row} glyph="weigh" color="#9c88ff" label="Weight"><${NumInput} value=${v.weight} onChange=${set('weight')} suffix="lb" /></${Row}>
      <${Row} glyph="moon" color="#7d8cff" label="Sleep"><${NumInput} value=${v.sleep} onChange=${set('sleep')} suffix="h" /></${Row}>
    </div>
    <${Row} glyph="burst" color="#f2c224" label="Energy">
      <div class="energy-row" role="radiogroup" aria-label="Energy, 1 to 5">
        ${[1, 2, 3, 4, 5].map((n) => html`<button role="radio" aria-checked=${v.energy === n} class=${cls(v.energy === n && 'on')}
          onClick=${() => set('energy')(v.energy === n ? null : n)}>${n}</button>`)}
      </div>
      <div class="tiny muted" style="padding-left:2px">1 = drained · 5 = ready to go</div>
    </${Row}>
    <${Row} glyph="shoe" color="#34c68e" label="Steps">
      <${Seg} small value=${stepsDay} onChange=${(x) => { setStepsDay(x); setV((p) => ({ ...p, steps: healthDay(s, x === 'yesterday' ? addDays(date, -1) : date).steps ?? null })); }}
        options=${[['yesterday', 'Yesterday'], ['today', 'So far today']]} />
      <${NumInput} value=${v.steps} onChange=${set('steps')} decimal=${false} placeholder=${tr.steps ? `Target ${fmt(tr.steps)}` : 'Steps'} />
    </${Row}>
    ${(on(s, 'rhr') || on(s, 'hrv')) && html`<div class="grid2">
      ${on(s, 'rhr') && html`<${Row} glyph="heart" color="#ff6b8b" label="Resting HR"><${NumInput} value=${v.rhr} onChange=${set('rhr')} decimal=${false} suffix="bpm" /></${Row}>`}
      ${on(s, 'hrv') && html`<${Row} glyph="hrv" color="#34c68e" label="HRV"><${NumInput} value=${v.hrv} onChange=${set('hrv')} decimal=${false} suffix="ms" /></${Row}>`}
    </div>`}
    ${on(s, 'watchKcal') && html`<${Row} glyph="watch" color="#ff8a4c" label="Apple Watch calories, yesterday">
      <div class="grid2">
        <${NumInput} value=${v.activeKcal} onChange=${set('activeKcal')} decimal=${false} suffix="active" ariaLabel="Active energy" />
        <${NumInput} value=${v.restingKcal} onChange=${set('restingKcal')} decimal=${false} suffix="resting" ariaLabel="Resting energy" />
      </div>
      <div class="tiny muted" style="padding-left:2px">${v.activeKcal != null && v.restingKcal != null ? `${fmt(v.activeKcal + v.restingKcal)} cal total. ` : ''}From Fitness → Activity, or Health → Active Energy and Resting Energy. Forge only compares these with your usual; it never adds them to your targets.</div>
    </${Row}>`}
    ${(on(s, 'bodyFat') || on(s, 'vo2')) && html`<div class="grid2">
      ${on(s, 'bodyFat') && html`<${Row} glyph="bodyfat" color=${METRICS.bodyFat.color} label="Body fat"><${NumInput} value=${v.bodyFat} onChange=${set('bodyFat')} suffix="%" /></${Row}>`}
      ${on(s, 'vo2') && html`<${Row} glyph="vo2" color="#4fc3ff" label="VO₂ max"><${NumInput} value=${v.vo2} onChange=${set('vo2')} placeholder=${lastVo2 ? `Last ${lastVo2.v}` : ''} /></${Row}>`}
    </div>`}
    <${Field} label="Date"><input class="input" type="date" value=${date} max=${t}
      onChange=${(e) => {
        const d = e.target.value || t;
        const r = healthDay(s, d);
        setDate(d);
        setV({
          weight: s.weights[d] ?? null, sleep: r.sleep ?? null, energy: r.energy ?? null, rhr: r.rhr ?? null, hrv: r.hrv ?? null,
          steps: healthDay(s, stepsDay === 'yesterday' ? addDays(d, -1) : d).steps ?? null, bodyFat: s.health?.bodyFat?.[d] ?? null, vo2: s.health?.vo2?.[d] ?? null,
          activeKcal: healthDay(s, addDays(d, -1)).activeKcal ?? null, restingKcal: healthDay(s, addDays(d, -1)).restingKcal ?? null,
        });
      }} /></${Field}>
    <div class="row">
      ${on(s, 'cardio') && html`<button class="btn" onClick=${() => { onClose(); setTimeout(() => openSheet('cardio'), 260); }}><${Glyph} name="cardio" color="#ff6b8b" />Cardio</button>`}
      <button class="btn primary grow" onClick=${save}>Save Check-In</button>
    </div>
    ${isIOS && !tr.shortcut && html`<p class="tiny muted mt12 center">Tip: a one-time Shortcut can copy these from Apple Health for you. <a href="#/more/help?topic=health" onClick=${onClose}>Set it up</a></p>`}
  </${Sheet}>`;
}

export function WaterSheet({ open, onClose }) {
  const s = useStore();
  const t = today();
  const tr = tracking(s);
  const had = healthDay(s, t).water || 0;
  const [custom, setCustom] = useState(null);
  const add = (oz) => update((st) => addWater(st, oz, t));
  const target = tr.water || 90;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Water">
    <div class="center" style="display:flex;justify-content:center;margin:4px 0 18px">
      <${Rings} size=${170} stroke=${12} rings=${[{ pct: had / target, color: 'var(--water)', track: 'var(--fill-2)' }]}
        label=${`${fmt(had)} of ${fmt(target)} ounces`}>
        <div style="font-size:40px;font-weight:760;line-height:1" class="num">${fmt(had)}</div>
        <div class="muted small">of ${fmt(target)} oz</div>
      <//>
    </div>
    <div class="water-quick">
      ${[8, 12, 16, 24].map((oz) => html`<button onClick=${() => add(oz)}><${Glyph} name="drop" />+${oz} oz</button>`)}
    </div>
    <div class="row mt16">
      <div class="grow"><${NumInput} value=${custom} onChange=${setCustom} suffix="oz" placeholder="Other amount" /></div>
      <button class="btn" disabled=${!custom} onClick=${() => { add(custom); setCustom(null); }}>Add</button>
      <button class="btn" disabled=${!had} onClick=${() => add(-Math.min(had, tr.glass || 8))} aria-label="Remove one glass"><${Icon} name="minus" /></button>
    </div>
    <p class="tiny muted mt12">One tap on Home's + adds ${tr.glass || 8} oz. Change your target and glass size in Settings → Health Tracking.</p>
  </${Sheet}>`;
}

export function CardioSheet({ open, onClose }) {
  const s = useStore();
  const t = today();
  const [type, setType] = useState('walk');
  const [minutes, setMinutes] = useState(null);
  const [hr, setHr] = useState(null);
  const [date, setDate] = useState(t);
  const recent = [...(s.health?.cardio || [])].reverse().slice(0, 6);
  const save = () => {
    if (!minutes || minutes <= 0 || minutes > 600) { toast('Enter how many minutes'); return; }
    update((st) => addCardio(st, { type, minutes, hr, date }));
    toast('Cardio logged');
    onClose();
  };
  const label = (k) => CARDIO_TYPES.find(([v]) => v === k)?.[1] || k;
  return html`<${Sheet} open=${open} onClose=${onClose} title="Log Cardio">
    <${Field} label="Type"><${Picker} value=${type} options=${CARDIO_TYPES} onChange=${setType} ariaLabel="Cardio type" /></${Field}>
    <div class="grid2">
      <${Field} label="Minutes"><${NumInput} value=${minutes} onChange=${setMinutes} decimal=${false} suffix="min" autoFocus /></${Field}>
      <${Field} label="Avg heart rate" opt="optional"><${NumInput} value=${hr} onChange=${setHr} decimal=${false} suffix="bpm" /></${Field}>
    </div>
    <${Field} label="Date"><input class="input" type="date" value=${date} max=${t} onChange=${(e) => setDate(e.target.value || t)} /></${Field}>
    <button class="btn primary block" onClick=${save}>Save</button>
    <p class="tiny muted mt12">Cardio is tracked for your recovery and progress only. It never changes your calorie target: Forge measures your real expenditure from your weight trend and food logs.</p>
    ${recent.length > 0 && html`<div class="section-label">Recent</div>
      <div class="list">${recent.map((c) => html`<div class="list-item">
        <div class="grow"><div>${label(c.type)} · ${c.minutes} min${c.hr ? ` · ${c.hr} bpm` : ''}</div><div class="li-sub">${fmtDate(c.date)}</div></div>
        <button class="icon-btn sm plain" aria-label="Delete" onClick=${() => update((st) => removeCardio(st, c.id))}><${Icon} name="trash" /></button>
      </div>`)}</div>`}
  </${Sheet}>`;
}

export { fmtH };

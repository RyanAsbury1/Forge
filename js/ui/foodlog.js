// Food Log: an hourly timeline for one day, and the logger (search, scan, AI, quick add, library)
// that collects foods in a basket and logs them together at one time.
import {
  html, useState, useEffect, useRef, today, addDays, fmt, fmtDate, uid, cls, parseYmd, haptic, dateRange,
} from '../lib.js';
import { update, useStore, getState } from '../store.js';
import {
  entryTotals, targetsOn, dayInfo, refRmr, CONTEXT_TAGS,
} from '../nutrition/algo.js';
import {
  searchLocal, searchUSDA, searchOFF, lookupBarcode, recipeToFood, scale,
} from '../nutrition/foods.js';
import { estimateMeal, readLabel, blobToDataUrl } from '../nutrition/ai.js';
import {
  PageHead, RoundBtn, Sheet, Field, NumInput, Icon, Glyph, Empty, go, back, toast, parseRoute, resizeImage,
} from './components.js';
import {
  FoodSheet, QuickAddSheet, Scanner, ResultRow, FoodAvatar, SaveMealSheet, findFood, nowMinutes, fmtClock, TIME_OPTIONS, setLabelDraft,
} from './food.js';
import { weekStart } from '../motivation.js';
import { hideKcal } from './dashboard.js';

const DAY3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const pf = (n) => `P ${fmt(n.protein)} · F ${fmt(n.fat)} · C ${fmt(n.carbs)}`;
// "80 g", "1 medium", "2 × 1 cup"
const qtyLabel = (e) => {
  if (e.quick) return 'Quick add';
  if (e.source === 'ai') return e.servingLabel || 'AI estimate';
  const q = Math.round((e.qty || 0) * 100) / 100;
  if (['g', 'ml', 'oz', 'fl oz'].includes(e.servingLabel)) return `${q} ${e.servingLabel}`;
  return q === 1 ? e.servingLabel : `${q} × ${e.servingLabel}`;
};

// ---------- Day totals ----------
export function MacroSummary({ s, date, extra }) {
  const tg = targetsOn(s, date);
  const e = entryTotals([...(s.foodLog[date] || []), ...(extra || [])]);
  const rows = [['kcal', 'Calories', 'var(--text)', ''], ['protein', 'Protein', 'var(--protein)', 'g'], ['fat', 'Fat', 'var(--fat)', 'g'], ['carbs', 'Carbs', 'var(--carbs)', 'g']]
    .filter(([k]) => k !== 'kcal' || !hideKcal(s));
  return html`<div class=${cls('msum', rows.length === 3 && 'three')}>${rows.map(([k, l, c, u]) => {
    const t = tg?.[k] || 0;
    const v = e[k] || 0;
    const over = t && v > t * 1.05;
    return html`<div class="ms" aria-label=${`${l}: ${fmt(v)}${u ? ' g' : ''} of ${fmt(t)}${u ? ' g' : ''}`}>
      <div class="ms-l">${l}</div>
      <div class="ms-v num">${fmt(v)}${u && html`<small> ${u}</small>`}</div>
      <div class="ms-bar"><i style=${`width:${t ? Math.min(100, (v / t) * 100) : 0}%;background:${over ? 'var(--over)' : c}`}></i></div>
      <div class=${cls('ms-of', over && 'over')}>of ${fmt(t)}</div>
    </div>`;
  })}</div>`;
}
// "1,290 cal left · 48 g protein to go"
function leftLine(s, date) {
  const tg = targetsOn(s, date);
  if (!tg) return null;
  const e = entryTotals(s.foodLog[date]);
  const kc = Math.round(tg.kcal - e.kcal);
  const pr = Math.round(tg.protein - e.protein);
  const parts = [
    !hideKcal(s) && (kc >= 0 ? `${fmt(kc)} cal left` : `${fmt(-kc)} cal over`),
    pr > 0 ? `${fmt(pr)} g protein to go` : 'Protein target met',
  ].filter(Boolean);
  return parts.join(' · ');
}
const copyDay = (s, from, to) => {
  const prev = s.foodLog[from] || [];
  if (!prev.length) { toast('Nothing logged that day'); return false; }
  update((st) => { st.foodLog[to] = [...(st.foodLog[to] || []), ...prev.map((e) => ({ ...e, id: uid(), t: Date.now() }))]; });
  toast(`Copied ${prev.length} item${prev.length === 1 ? '' : 's'}`);
  return true;
};

// ---------- Week strip ----------
function WeekPills({ s, date, onPick }) {
  const ws = weekStart(date);
  const t = today();
  const rr = refRmr(s);
  return html`<div class="wpills">
    <button class="icon-btn plain sm" aria-label="Previous week" onClick=${() => onPick(addDays(date, -7))}><${Icon} name="left" /></button>
    ${DAY3.map((l, i) => {
      const d = addDays(ws, i);
      const st = dayInfo(s, d, rr).status;
      const logged = (s.foodLog[d] || []).length > 0;
      return html`<button class=${cls('wp', d === date && 'on', d === t && 'today', d > t && 'future')} aria-pressed=${d === date}
        aria-label=${fmtDate(d, { noRelative: true })} onClick=${() => { haptic(); onPick(d); }}>
        <span class="wp-l">${l.slice(0, 1)}</span><span class="wp-d num">${parseYmd(d).getDate()}</span>
        <i class=${cls('wp-dot', st === 'complete' || st === 'fasted' ? 'ok' : logged ? 'part' : '')}></i>
      </button>`;
    })}
    <button class="icon-btn plain sm" aria-label="Next week" disabled=${addDays(ws, 7) > t} onClick=${() => onPick(addDays(date, 7) > t ? t : addDays(date, 7))}><${Icon} name="right" /></button>
  </div>`;
}

// ---------- Day menu: status, context, copy, save ----------
function DayMenu({ s, date, onClose }) {
  const entries = s.foodLog[date] || [];
  const status = s.dayStatus[date];
  const tags = s.context?.[date] || [];
  const [saving, setSaving] = useState(false);
  const setStatus = (v) => update((st) => { if (!v) delete st.dayStatus[date]; else st.dayStatus[date] = v; });
  const toggleTag = (k) => update((st) => {
    st.context = st.context || {};
    const cur = new Set(st.context[date] || []);
    if (cur.has(k)) cur.delete(k); else cur.add(k);
    if (cur.size) st.context[date] = [...cur]; else delete st.context[date];
  });
  const copyFrom = (from) => { if (copyDay(s, from, date)) onClose(); };
  if (saving) return html`<${SaveMealSheet} items=${entries} defaultName=${`Meals ${fmtDate(date, { noRelative: true })}`} onClose=${onClose} />`;
  const opts = [[null, 'Automatic', 'Forge checks whether the day looks complete'], ['complete', 'Complete', 'Everything you ate is logged'], ['partial', 'Incomplete', 'Something’s missing, so leave this day out'], ['fasted', 'Fasted', 'You ate nothing on purpose']];
  return html`<${Sheet} open onClose=${onClose} title=${fmtDate(date)}>
    <div class="section-label" style="margin-top:0">This day for expenditure</div>
    <div class="opt-list">${opts.filter(([v]) => v !== 'fasted' || !entries.length).map(([v, l, sub]) => html`<button class=${cls('opt', (status || null) === v && 'on')} onClick=${() => setStatus(v)}>
      <div class="grow"><div>${l}</div><div class="tiny muted">${sub}</div></div>${(status || null) === v && html`<${Icon} name="check" />`}</button>`)}</div>
    <div class="section-label">Anything unusual?</div>
    <p class="tiny muted" style="margin:-4px 2px 8px">Tagged days still count, but weigh less when Forge reads your weight trend.</p>
    <div class="chips">${CONTEXT_TAGS.map(([k, l]) => html`<button class=${cls('chip', tags.includes(k) && 'on')} aria-pressed=${tags.includes(k)} onClick=${() => toggleTag(k)}>${l}</button>`)}</div>
    <div class="section-label">Actions</div>
    <div class="opt-list">
      <button class="opt" onClick=${() => copyFrom(addDays(date, -1))}><${Icon} name="copy" /><span class="grow">Copy the day before</span></button>
      ${date !== today() && entries.length > 0 && html`<button class="opt" onClick=${() => {
        update((st) => { st.foodLog[today()] = [...(st.foodLog[today()] || []), ...entries.map((e) => ({ ...e, id: uid(), t: Date.now() }))]; });
        toast('Copied to today'); onClose();
      }}><${Icon} name="copy" /><span class="grow">Copy this day to today</span></button>`}
      ${entries.length > 0 && html`<button class="opt" onClick=${() => setSaving(true)}><${Icon} name="bookmark" /><span class="grow">Save all as a meal</span></button>`}
      <button class="opt" onClick=${() => { onClose(); go('/dash/nutrition'); }}><${Icon} name="chart" /><span class="grow">Nutrients</span></button>
      ${entries.length > 0 && html`<button class="opt danger" onClick=${() => {
        if (!confirm(`Delete all ${entries.length} entries on ${fmtDate(date, { noRelative: true })}?`)) return;
        update((st) => { delete st.foodLog[date]; }); onClose();
      }}><${Icon} name="trash" /><span class="grow">Clear this day</span></button>`}
    </div>
  </${Sheet}>`;
}

// ---------- Food Log ----------
// What the day is, for the status button. Tapping it opens the day menu.
function dayStatus(s, date, info) {
  const n = (s.foodLog[date] || []).length;
  return {
    open: n ? ['In progress', 'part'] : ['Not started', 'none'],
    complete: ['Complete', 'ok'],
    fasted: ['Fasted', 'fast'],
    partial: ['Incomplete', 'part'],
    suspect: ['Looks incomplete', 'part'],
    unlogged: ['Not logged', 'none'],
  }[info.status] || ['Day options', 'none'];
}
export function FoodLog() {
  const s = useStore();
  const { params } = parseRoute();
  const t = today();
  const date = params.date && params.date <= t ? params.date : t;
  const setDate = (d) => go(`/food?date=${d}`);
  const entries = [...(s.foodLog[date] || [])].sort((a, b) => (a.time ?? 0) - (b.time ?? 0) || a.t - b.t);
  const [editing, setEditing] = useState(null);
  const [menu, setMenu] = useState(false);
  const [saving, setSaving] = useState(false);
  const nowRef = useRef(null);
  const isToday = date === t;
  const nowMin = nowMinutes();
  const info = dayInfo(s, date, refRmr(s));
  const tags = s.context?.[date] || [];
  const [stText, stDot] = dayStatus(s, date, info);
  useEffect(() => {
    if (isToday && nowRef.current && !params.date && entries.length > 10) nowRef.current.scrollIntoView({ block: 'center' });
  }, [date]);
  const open = (e) => {
    if (e.quick || e.source === 'ai' || !e.foodId) { setEditing({ quick: e }); return; }
    const food = findFood(s, e.foodId);
    if (!food) { setEditing({ quick: e }); return; }
    setEditing({ food, entry: e });
  };
  const over = isToday ? 'Today' : date === addDays(t, -1) ? 'Yesterday' : parseYmd(date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  // Only hours with food get a row. Today also gets a Now marker with the add button beside it.
  const hours = [...new Set(entries.map((e) => Math.floor((e.time ?? 720) / 60)))];
  const lastMin = entries.length ? (entries[entries.length - 1].time ?? 720) : null;
  const addAt = isToday ? null : Math.min(23 * 60, lastMin != null ? (Math.floor(lastMin / 60) + 1) * 60 : 12 * 60);
  const addRow = html`<button class="tl-add" onClick=${() => go(`/log?date=${date}${addAt != null ? `&time=${addAt}` : ''}`)}>
    <${Icon} name="plus" />${isToday ? 'Add food now' : `Add food at ${fmtClock(addAt)}`}</button>`;
  const nowRow = html`<div class="tl-now" ref=${nowRef} aria-label=${`Now, ${fmtClock(nowMin)}`}><span>Now</span><i></i></div>`;
  const group = (h) => {
    const list = entries.filter((e) => Math.floor((e.time ?? 720) / 60) === h);
    return html`<div class="tl-hour" key=${h}>
      <div class="tl-time">${fmtClock(h * 60)}</div>
      <div class="tl-body">${list.map((e) => html`<button class="tl-entry" onClick=${() => open(e)}>
        <span class="te-main">
          <span class="te-n ellipsis">${e.name}${e.source === 'ai' ? html` <span class="tag">AI</span>` : ''}</span>
          <span class="te-s ellipsis">${qtyLabel(e)} · ${fmtClock(e.time ?? 720)}</span>
        </span>
        <span class="te-r">
          ${!hideKcal(s) && html`<span class="te-k">${fmt(e.n.kcal)}</span>`}
          <span class="te-m">${pf(e.n)}</span>
        </span>
      </button>`)}</div>
    </div>`;
  };
  const past = isToday ? hours.filter((h) => h * 60 <= nowMin) : hours;
  const later = isToday ? hours.filter((h) => h * 60 > nowMin) : [];
  const left = entries.length ? leftLine(s, date) : null;
  return html`<div class="screen foodlog">
    <${PageHead} over=${over} title="Food Log" right=${html`
      <button class="status-btn" onClick=${() => setMenu(true)} aria-label=${`Day status: ${stText}. Day options`}><i class=${cls('sdot', stDot)}></i>${stText}</button>
      <label class="round-btn" aria-label="Pick a date"><${Icon} name="calendar" /><input type="date" class="hidden-date" value=${date} max=${t} onChange=${(e) => e.target.value && setDate(e.target.value)} /></label>`} />
    <${WeekPills} s=${s} date=${date} onPick=${setDate} />
    <div class="card msum-card"><${MacroSummary} s=${s} date=${date} /></div>
    ${left && html`<p class="fl-left">${left}</p>`}
    ${tags.length > 0 && html`<button class="day-status" onClick=${() => setMenu(true)} aria-label="Day tags">
      ${tags.map((k) => html`<span class="ds tag">${CONTEXT_TAGS.find((x) => x[0] === k)?.[1]}</span>`)}
      <${Icon} name="right" /></button>`}
    <div class="hourline">
      ${!entries.length && html`<p class="tl-empty">${isToday ? 'Nothing logged yet today.' : 'Nothing logged this day.'}</p>`}
      ${past.map(group)}
      ${isToday && nowRow}
      ${isToday && addRow}
      ${later.map(group)}
      ${!isToday && addRow}
    </div>
    <div class="fl-actions">
      <button class="btn" onClick=${() => copyDay(s, addDays(date, -1), date)}><${Icon} name="copy" />${isToday ? 'Copy yesterday' : 'Copy the day before'}</button>
      <button class="btn" disabled=${!entries.length} onClick=${() => setSaving(true)}><${Icon} name="bookmark" />Save as meal</button>
    </div>
    ${editing?.food && html`<${FoodSheet} open food=${editing.food} initial=${editing.entry} mode=${{ type: 'edit', date, entryId: editing.entry.id }} onClose=${() => setEditing(null)} />`}
    ${editing?.quick && html`<${QuickAddSheet} open date=${date} entry=${editing.quick} onClose=${() => setEditing(null)} />`}
    ${menu && html`<${DayMenu} s=${s} date=${date} onClose=${() => setMenu(false)} />`}
    ${saving && html`<${SaveMealSheet} items=${entries} defaultName=${`Meals ${fmtDate(date, { noRelative: true })}`} onClose=${() => setSaving(false)} />`}
  </div>`;
}

// ---------- Basket: foods waiting to be logged together ----------
let basket = [];
const basketListeners = new Set();
const setBasket = (b) => { basket = b; basketListeners.forEach((l) => l()); };
function useBasket() {
  const [, f] = useState(0);
  useEffect(() => { const l = () => f((n) => n + 1); basketListeners.add(l); return () => basketListeners.delete(l); }, []);
  return basket;
}
const addToBasket = (e) => { setBasket([...basket, e]); haptic(); toast(`Added ${e.name}`); };

function BasketSheet({ s, onClose, onLog }) {
  const b = useBasket();
  const tot = entryTotals(b);
  return html`<${Sheet} open onClose=${onClose} title=${`Basket (${b.length})`}>
    ${!b.length && html`<${Empty} icon="basket">Foods you pick land here, so you can log a whole meal at once.</${Empty}>`}
    <div class="list">${b.map((e, i) => html`<div class="list-item">
      <${FoodAvatar} name=${e.name} n=${e.n} />
      <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:560">${e.name}</div><div class="tiny muted ellipsis">${qtyLabel(e)} · ${pf(e.n)}</div></div>
      ${!hideKcal(s) && html`<div class="num">${fmt(e.n.kcal)}</div>`}
      <button class="icon-btn sm" aria-label=${`Remove ${e.name}`} onClick=${() => setBasket(b.filter((_, j) => j !== i))}><${Icon} name="close" /></button>
    </div>`)}</div>
    ${b.length > 0 && html`<div class="small muted mt8 mb8">${hideKcal(s) ? '' : `${fmt(tot.kcal)} cal · `}${pf(tot)}</div>
      <div class="row"><button class="btn" onClick=${() => setBasket([])}>Clear</button>
        <button class="btn primary grow" onClick=${onLog}>Log ${b.length} food${b.length === 1 ? '' : 's'}</button></div>`}
  </${Sheet}>`;
}

// ---------- Logger ----------
const TABS = [['scan', 'Scan', 'barcode'], ['search', 'Search', 'search'], ['ai', 'AI', 'ai'], ['quick', 'Quick Add', 'bolt'], ['library', 'Library', 'book']];

export function Logger() {
  const s = useStore();
  const { params } = parseRoute();
  const t = today();
  const date = params.date || t;
  const [time, setTime] = useState(params.time != null ? Number(params.time) : nowMinutes());
  const [tab, setTab] = useState(TABS.some((x) => x[0] === params.tab) ? params.tab : 'search');
  const [picked, setPicked] = useState(null);
  const [showBasket, setShowBasket] = useState(false);
  const b = useBasket();
  const tg = targetsOn(s, date);
  const have = entryTotals([...(s.foodLog[date] || []), ...b]);
  const close = () => { if (b.length && !confirm(`Discard ${b.length} food${b.length === 1 ? '' : 's'} in your basket?`)) return; setBasket([]); back('/food'); };
  const logAll = () => {
    if (!b.length) return;
    const n = b.length;
    update((st) => { st.foodLog[date] = [...(st.foodLog[date] || []), ...b.map((e) => ({ ...e, id: uid(), time, t: Date.now() }))]; });
    setBasket([]);
    toast(`Logged ${n} food${n === 1 ? '' : 's'} at ${fmtClock(time)}`);
    go(`/food?date=${date}`);
  };
  const pick = (food) => setPicked(food);
  return html`<div class="screen logger">
    <header class="lg-top">
      <button class="nav-back" aria-label="Close" onClick=${close}><${Icon} name="close" /></button>
      <label class="pill">
        <${Icon} name="clock" /><span>${fmtClock(time)}</span>
        <select aria-label="Time" value=${time} onChange=${(e) => setTime(Number(e.target.value))}>${TIME_OPTIONS.map(([v, l]) => html`<option value=${v}>${l}</option>`)}</select>
      </label>
      ${!hideKcal(s) && html`<span class="pill num">${fmt(have.kcal)} / ${fmt(tg?.kcal || 0)}</span>`}
      <button class=${cls('pill basket-pill', b.length && 'full')} onClick=${() => setShowBasket(true)} aria-label=${`Basket, ${b.length} foods`}><${Icon} name="basket" /><span class="num">${b.length}</span></button>
    </header>
    <div class="lg-tabs" role="tablist" style=${`--n:${TABS.length};--i:${Math.max(0, TABS.findIndex((x) => x[0] === tab))}`}><i class="seg-thumb" aria-hidden="true"></i>${TABS.map(([k, l, ic]) => html`<button role="tab" aria-selected=${tab === k} class=${tab === k ? 'on' : ''} onClick=${() => { haptic(); setTab(k); }}>
      <${Icon} name=${ic} /><span>${l}</span></button>`)}</div>
    <div class="lg-body">
      ${tab === 'search' && html`<${SearchTab} s=${s} time=${time} onPick=${pick} focus=${params.focus === '1'} />`}
      ${tab === 'scan' && html`<${ScanTab} s=${s} date=${date} time=${time} onPick=${pick} initial=${params.mode === 'label' ? 'label' : 'barcode'} />`}
      ${tab === 'ai' && html`<${AiTab} s=${s} time=${time} initial=${params.mode === 'snap' ? 'snap' : 'describe'} />`}
      ${tab === 'quick' && html`<${QuickTab} time=${time} />`}
      ${tab === 'library' && html`<${LibraryTab} s=${s} date=${date} time=${time} onPick=${pick} initial=${params.lib} />`}
    </div>
    ${b.length > 0 && html`<div class="lg-foot"><button class="btn primary block xl" onClick=${logAll}>Log ${b.length} food${b.length === 1 ? '' : 's'}${hideKcal(s) ? '' : ` · ${fmt(entryTotals(b).kcal)} cal`}</button></div>`}
    ${picked && html`<${FoodSheet} open food=${picked} key=${picked.id} mode=${{ type: 'basket', time, onAdd: addToBasket }} onClose=${() => setPicked(null)} />`}
    ${showBasket && html`<${BasketSheet} s=${s} onClose=${() => setShowBasket(false)} onLog=${() => { setShowBasket(false); logAll(); }} />`}
  </div>`;
}

// Foods you usually log around this time of day, most frequent first.
function picksFor(s, time) {
  const count = {};
  const since = addDays(today(), -60);
  for (const [d, list] of Object.entries(s.foodLog)) {
    if (d < since) continue;
    for (const e of list) {
      if (!e.foodId || Math.abs((e.time ?? 720) - time) > 90) continue;
      count[e.foodId] = (count[e.foodId] || 0) + 1;
    }
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1]).map(([id]) => findFood(s, id)).filter(Boolean).slice(0, 8);
}

function SearchTab({ s, time, onPick, focus }) {
  const [q, setQ] = useState('');
  const [online, setOnline] = useState({ usda: null, off: null, loading: false, error: null });
  const input = useRef(null);
  useEffect(() => { if (focus) setTimeout(() => input.current?.focus(), 250); }, []);
  const term = q.trim();
  const local = term.length >= 2 ? searchLocal(s, term) : [];
  const run = async () => {
    if (term.length < 2) return;
    setOnline({ usda: null, off: null, loading: true, error: null });
    const [u, o] = await Promise.allSettled([searchUSDA(term, s.settings.usdaKey), searchOFF(term)]);
    setOnline({
      usda: u.status === 'fulfilled' ? u.value : [], off: o.status === 'fulfilled' ? o.value : [], loading: false,
      error: [u, o].filter((x) => x.status === 'rejected').map((x) => x.reason.message).join(' ') || null,
    });
  };
  const picks = picksFor(s, time);
  const recent = s.recentFoods.map((id) => findFood(s, id)).filter(Boolean).filter((f) => !picks.includes(f)).slice(0, 12);
  return html`<div>
    <form class="search-bar" onSubmit=${(e) => { e.preventDefault(); run(); document.activeElement?.blur(); }}>
      <${Icon} name="search" />
      <input ref=${input} type="search" placeholder="Search foods" value=${q} aria-label="Search foods" enterkeyhint="search"
        onInput=${(e) => { setQ(e.target.value); setOnline({ usda: null, off: null, loading: false, error: null }); }} />
      ${q && html`<button type="submit" class="btn small primary">Search</button>`}
    </form>
    ${!term && html`
      ${picks.length > 0 && html`<div class="section-label">Usual picks around ${fmtClock(time)}</div><div class="list">${picks.map((f) => html`<${ResultRow} food=${f} onPick=${onPick} />`)}</div>`}
      ${recent.length > 0 && html`<div class="section-label">Recent</div><div class="list">${recent.map((f) => html`<${ResultRow} food=${f} onPick=${onPick} />`)}</div>`}
      ${!picks.length && !recent.length && html`<${Empty} icon="search">Search the USDA and Open Food Facts databases, or scan a barcode.</${Empty}>`}`}
    ${term && html`
      ${local.length > 0 && html`<div class="section-label">Your foods & basics</div><div class="list">${local.map((f) => html`<${ResultRow} food=${f} onPick=${onPick} />`)}</div>`}
      ${online.loading && html`<div class="empty small">Searching…</div>`}
      ${online.error && html`<div class="notice warn small">${online.error}</div>`}
      ${online.usda?.length > 0 && html`<div class="section-label">Generic (USDA)</div><div class="list">${online.usda.map((f) => html`<${ResultRow} food=${f} onPick=${onPick} />`)}</div>`}
      ${online.off?.length > 0 && html`<div class="section-label">Branded (Open Food Facts)</div><div class="list">${online.off.map((f) => html`<${ResultRow} food=${f} onPick=${onPick} />`)}</div>`}
      ${!online.usda && !online.loading && html`<button class="btn block mt8" onClick=${run}><${Icon} name="search" />Search online for “${term}”</button>`}
      ${online.usda && !online.usda.length && !online.off?.length && !local.length && html`<div class="empty small">No matches. Try fewer words, or add it as a custom food.</div>`}`}
  </div>`;
}

function ScanTab({ s, date, time, onPick, initial = 'barcode' }) {
  const [mode, setMode] = useState(initial);
  const [msg, setMsg] = useState(null);
  const [key, setKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const onCode = async (code) => {
    setMsg(`Looking up ${code}…`);
    const food = await lookupBarcode(getState(), code, s.settings.usdaKey);
    if (food) { setMsg(null); onPick(food); setKey(key + 1); } else {
      setMsg(html`No match for ${code}. Try the Label tab to read the nutrition panel, or <a href=${`#/food/custom?barcode=${code}&date=${date}&time=${time}`}>enter it yourself</a>. Next time it scans instantly.`);
    }
  };
  const onLabel = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const img = await blobToDataUrl(await resizeImage(file, 1280));
      const lab = await readLabel({ key: s.settings.aiKey, model: s.settings.aiModel, image: img });
      const g = lab.servingG || null;
      setLabelDraft({ ...lab, servingG: g });
      go(`/food/custom?date=${date}&time=${time}`);
    } catch (e) { toast(e.message); }
    setBusy(false);
  };
  return html`<div>
    <div class="seg mb16" role="tablist" style=${`--n:2;--i:${mode === 'label' ? 1 : 0}`}><i class="seg-thumb" aria-hidden="true"></i>${[['barcode', 'Barcode'], ['label', 'Nutrition label']].map(([k, l]) => html`<button role="tab" aria-selected=${mode === k} class=${mode === k ? 'on' : ''} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    ${mode === 'barcode' && html`${!msg && html`<${Scanner} key=${key} onCode=${onCode} />`}
      ${msg && html`<div class="notice small">${msg}</div><button class="btn block" onClick=${() => { setMsg(null); setKey(key + 1); }}>Scan again</button>`}`}
    ${mode === 'label' && html`<div class="card center">
      <span class="big-glyph"><${Glyph} name="recipe" color="#9c88ff" /></span>
      <p class="muted">Take a photo of the Nutrition Facts panel. AI reads the numbers into a custom food you can check before saving.</p>
      ${s.settings.aiKey ? html`<label class=${cls('btn primary block', busy && 'disabled')}><${Icon} name="camera" />${busy ? 'Reading the label…' : 'Photograph label'}
        <input type="file" accept="image/*" capture="environment" style="display:none" disabled=${busy} onChange=${onLabel} /></label>`
        : html`<${AiSetup} />`}
    </div>`}
  </div>`;
}

function AiSetup() {
  return html`<div class="notice small">AI logging needs your OpenRouter key. Add it in <a href="#/more/ai">Settings → AI Food Logging</a>.</div>`;
}

function AiTab({ s, time, initial = 'describe' }) {
  const [mode, setMode] = useState(initial);
  const [text, setText] = useState('');
  const [img, setImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState(null);
  const [edit, setEdit] = useState(null);
  const run = async (image) => {
    if (!image && text.trim().length < 3) { toast('Describe what you ate'); return; }
    setBusy(true);
    setRes(null);
    try {
      setRes(await estimateMeal({ key: s.settings.aiKey, model: s.settings.aiModel, text: text.trim() || null, image }));
    } catch (e) { toast(e.message); }
    setBusy(false);
  };
  const onPhoto = async (ev) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    const url = await blobToDataUrl(await resizeImage(file, 1024));
    setImg(url);
    run(url);
  };
  const toEntry = (x) => ({ id: uid(), time, foodId: null, source: 'ai', name: x.name, servingLabel: x.amount, grams: x.grams, qty: 1, n: x.n, t: Date.now() });
  const addAll = () => { for (const x of res.items) basket.push(toEntry(x)); setBasket([...basket]); toast(`Added ${res.items.length} to basket`); setRes(null); setText(''); setImg(null); };
  if (!s.settings.aiKey) return html`<div class="card center"><span class="big-glyph"><${Icon} name="ai" /></span><p class="muted">Describe a meal or snap a photo and AI estimates it.</p><${AiSetup} /></div>`;
  return html`<div>
    <div class="seg mb16" role="tablist" style=${`--n:2;--i:${mode === 'snap' ? 1 : 0}`}><i class="seg-thumb" aria-hidden="true"></i>${[['describe', 'Describe'], ['snap', 'Photo']].map(([k, l]) => html`<button role="tab" aria-selected=${mode === k} class=${mode === k ? 'on' : ''} onClick=${() => setMode(k)}>${l}</button>`)}</div>
    ${mode === 'describe' && html`<div>
      <textarea class="input" rows="3" placeholder="e.g. 2 eggs scrambled in butter, 2 slices sourdough toast, black coffee" value=${text} onInput=${(e) => setText(e.target.value)}></textarea>
      <button class="btn primary block mt8" disabled=${busy} onClick=${() => run(null)}><${Icon} name="ai" />${busy ? 'Estimating…' : 'Estimate'}</button>
    </div>`}
    ${mode === 'snap' && html`<div class="card center">
      ${img ? html`<img src=${img} alt="Your meal" class="ai-photo" />` : html`<p class="muted">Photograph your plate from above, with everything in frame.</p>`}
      <input class="input mt8" placeholder="Optional: add details (e.g. cooked in olive oil)" value=${text} onInput=${(e) => setText(e.target.value)} />
      <label class=${cls('btn primary block mt8', busy && 'disabled')}><${Icon} name="camera" />${busy ? 'Estimating…' : img ? 'Retake photo' : 'Take photo'}
        <input type="file" accept="image/*" capture="environment" style="display:none" disabled=${busy} onChange=${onPhoto} /></label>
    </div>`}
    ${res && html`<div class="mt16">
      <div class="section-label" style="margin-top:0">Estimate</div>
      <div class="list">${res.items.map((x, i) => html`<button class="result" onClick=${() => setEdit(i)}>
        <${FoodAvatar} name=${x.name} n=${x.n} />
        <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:560">${x.name}</div><div class="tiny muted ellipsis mt4">${x.amount} · ${pf(x.n)}</div></div>
        ${!hideKcal(s) && html`<div class="kcal">${fmt(x.n.kcal)}<small>cal</small></div>`}
      </button>`)}</div>
      ${res.note && html`<p class="tiny muted">${res.note}</p>`}
      <p class="tiny muted">AI estimates can be off, especially for oils, sauces and portion size. Tap an item to fix it. Forge treats these days as a little less certain.</p>
      <button class="btn primary block" onClick=${addAll}>Add ${res.items.length} to basket</button>
    </div>`}
    ${edit != null && html`<${QuickAddSheet} open entry=${toEntry(res.items[edit])} onAdd=${(e) => { const items = [...res.items]; items[edit] = { ...items[edit], name: e.name, n: e.n }; setRes({ ...res, items }); }} onClose=${() => setEdit(null)} />`}
    <p class="tiny muted mt16">Your description or photo is sent to OpenRouter and the AI model you chose. Nothing else from Forge is sent.</p>
  </div>`;
}

function QuickTab({ time }) {
  const [v, setV] = useState({ kcal: null, protein: null, fat: null, carbs: null, name: '' });
  const set = (k) => (x) => setV({ ...v, [k]: x });
  const calc = Math.round((v.protein || 0) * 4 + (v.carbs || 0) * 4 + (v.fat || 0) * 9);
  const add = () => {
    const kcal = v.kcal ?? (calc || null);
    if (!kcal) { toast('Enter calories or macros'); return; }
    addToBasket({ id: uid(), time, foodId: null, quick: true, name: v.name || 'Quick add', grams: 0, n: { kcal, protein: v.protein || 0, carbs: v.carbs || 0, fat: v.fat || 0 }, t: Date.now() });
    setV({ kcal: null, protein: null, fat: null, carbs: null, name: '' });
  };
  return html`<div class="card">
    <${Field} label="Calories"><${NumInput} value=${v.kcal} onChange=${set('kcal')} placeholder=${calc ? String(calc) : ''} decimal=${false} suffix="cal" /></${Field}>
    <div class="grid3">
      <${Field} label="Protein"><${NumInput} value=${v.protein} onChange=${set('protein')} suffix="g" /></${Field}>
      <${Field} label="Fat"><${NumInput} value=${v.fat} onChange=${set('fat')} suffix="g" /></${Field}>
      <${Field} label="Carbs"><${NumInput} value=${v.carbs} onChange=${set('carbs')} suffix="g" /></${Field}>
    </div>
    <${Field} label="Label (optional)"><input class="input" value=${v.name} onInput=${(e) => setV({ ...v, name: e.target.value })} placeholder="e.g. Coffee shop muffin" /></${Field}>
    <button class="btn primary block" onClick=${add}>Add to basket</button>
    <p class="tiny muted mt8">Quick adds count fully, but Forge treats days built mostly from them as a little less certain.</p>
  </div>`;
}

function LibraryTab({ s, date, time, onPick, initial }) {
  const [lib, setLib] = useState(initial || 'foods');
  const [sort, setSort] = useState('recent');
  const custom = Object.values(s.foods).filter((f) => f.custom);
  const recipes = Object.values(s.recipes).map(recipeToFood);
  const favs = s.favorites.map((id) => findFood(s, id)).filter(Boolean);
  const meals = Object.values(s.savedMeals);
  const order = (xs) => (sort === 'az' ? [...xs].sort((a, b) => a.name.localeCompare(b.name)) : xs);
  const newRecipe = () => {
    const id = uid();
    update((st) => { st.recipes[id] = { id, name: 'New recipe', items: [], servings: 1, cookedWeight: null }; });
    go(`/food/recipe?id=${id}&date=${date}&time=${time}`);
  };
  const logMeal = (m) => { for (const it of m.items) basket.push({ ...it, id: uid(), time, t: Date.now() }); setBasket([...basket]); toast(`Added ${m.name}`); };
  return html`<div>
    <div class="row between mb8">
      <div class="seg grow" role="tablist" style=${`--n:4;--i:${Math.max(0, ['foods', 'recipes', 'meals', 'favs'].indexOf(lib))}`}><i class="seg-thumb" aria-hidden="true"></i>${[['foods', 'Foods'], ['recipes', 'Recipes'], ['meals', 'Meals'], ['favs', 'Favorites']].map(([k, l]) => html`<button role="tab" aria-selected=${lib === k} class=${lib === k ? 'on' : ''} aria-label=${k === 'favs' ? 'Favorites' : undefined} onClick=${() => setLib(k)}>${l}</button>`)}</div>
    </div>
    <div class="row between mb8">
      <button class="link-btn small" onClick=${() => setSort(sort === 'az' ? 'recent' : 'az')}><${Icon} name="sort" />${sort === 'az' ? 'A–Z' : 'Newest'}</button>
      ${lib === 'foods' && html`<button class="btn small" onClick=${() => go(`/food/custom?date=${date}&time=${time}`)}><${Icon} name="plus" />Custom food</button>`}
      ${lib === 'recipes' && html`<button class="btn small" onClick=${newRecipe}><${Icon} name="plus" />Recipe</button>`}
    </div>
    ${lib === 'foods' && (custom.length ? html`<div class="list">${order([...custom].reverse()).map((f) => html`<${ResultRow} food=${f} onPick=${onPick} sub="Custom" />`)}</div>`
      : html`<${Empty} icon="user">Foods you create (or read from a label) live here.</${Empty}>`)}
    ${lib === 'recipes' && (recipes.length ? html`<div class="list">${order(recipes).map((f) => html`<${ResultRow} food=${f} onPick=${onPick} sub="Recipe" />`)}</div>`
      : html`<${Empty} icon="book">Build a recipe once, then log it by the serving.</${Empty}>`)}
    ${lib === 'favs' && (favs.length ? html`<div class="list">${order(favs).map((f) => html`<${ResultRow} food=${f} onPick=${onPick} />`)}</div>`
      : html`<${Empty} icon="star">Tap the star on any food to keep it here.</${Empty}>`)}
    ${lib === 'meals' && (meals.length ? html`<div class="list">${order(meals).map((m) => {
      const tt = entryTotals(m.items);
      return html`<div class="list-item">
        <${FoodAvatar} name=${m.name} n=${tt} />
        <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:560">${m.name}</div><div class="tiny muted mt4">${m.items.length} items${hideKcal(s) ? '' : ` · ${fmt(tt.kcal)} cal`}</div></div>
        <button class="btn small primary" onClick=${() => logMeal(m)}>Add</button>
        <button class="icon-btn" aria-label=${`Delete ${m.name}`} onClick=${() => confirm(`Delete saved meal "${m.name}"?`) && update((st) => { delete st.savedMeals[m.id]; })}><${Icon} name="trash" /></button>
      </div>`;
    })}</div>` : html`<${Empty} icon="bookmark">On the Food Log, tap Save as meal to reuse a day’s foods.</${Empty}>`)}
  </div>`;
}

export { addToBasket, setBasket };

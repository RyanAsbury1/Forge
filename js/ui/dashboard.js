// Dashboard: the home tab. Sections of small cards you can reorder or hide (Customize Dashboard).
import {
  html, useState, useRef, today, addDays, fmt, fmtDate, parseYmd, cls, dateRange, mean, haptic,
} from '../lib.js';
import { update, useStore } from '../store.js';
import {
  entryTotals, expenditureModel, trendModel, targetsOn, dayInfo, refRmr, goalEta, energyDensity, latestBodyFat,
  watchKcal, checkInDue, nextCheckIn, CONFIDENCE, GOALS,
} from '../nutrition/algo.js';
import { motivation, weekStart } from '../motivation.js';
import {
  healthDay, tracking, on, datedSeries, fmtH, addWater,
} from '../health.js';
import {
  PageHead, RoundBtn, ProfileButton, LogBar, Header, Icon, Glyph, Toggle, go, toast,
} from './components.js';
import {
  MorningCheckIn, CoachCard, QuestsCard, UpNext, RecoveryCard, GhostCard, StreaksCard, Reminder, InstallBanner,
} from './today.js';
import { CheckInNotice } from './strategy.js';
import { openSheet } from './checkin.js';

export const hideKcal = (s) => !!s.settings?.hideCalories;
const DAY1 = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const signed = (v, dp = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), dp)}`;

// ---- Layout: sections and their cards ----
export const DASH = [
  { id: 'week', title: 'This Week', cards: [['week', 'Weekly nutrition']] },
  { id: 'insights', title: 'Insights', cards: [['expenditure', 'Expenditure'], ['trend', 'Weight trend'], ['goal', 'Goal progress'], ['balance', 'Energy balance']] },
  { id: 'habits', title: 'Habits', cards: [['weighins', 'Weigh-ins'], ['logging', 'Food logging']] },
  { id: 'body', title: 'Body', cards: [['scale', 'Scale weight'], ['bodyfat', 'Body fat'], ['measure', 'Measurements & photos']] },
  { id: 'nutrition', title: 'Today’s Nutrition', cards: [['kcal', 'Calories'], ['protein', 'Protein'], ['fat', 'Fat'], ['carbs', 'Carbs'], ['micros', 'Micronutrients']] },
  { id: 'general', title: 'Activity & Recovery', cards: [['steps', 'Steps'], ['watch', 'Watch calories'], ['water', 'Water'], ['sleep', 'Sleep'], ['rhr', 'Resting heart rate'], ['hrv', 'HRV']] },
  { id: 'training', title: 'Training', cards: [['upnext', 'Next workout'], ['strength', 'Strength trend']] },
  { id: 'motivation', title: 'Motivation', cards: [['coach', 'Coach note'], ['quests', 'Today’s quests'], ['streaks', 'Streaks'], ['ghost', 'Ghost Mode']] },
];
export function dashLayout(s) {
  const d = s.settings?.dashboard || {};
  const ids = DASH.map((x) => x.id);
  const order = [...(d.order || []).filter((x) => ids.includes(x)), ...ids.filter((x) => !(d.order || []).includes(x))];
  return { order, off: d.off || {} };
}
const cardOn = (s, id) => !dashLayout(s).off[id];

// ---- Small building blocks ----
function Tile({ title, onClick, children, wide, cls: c }) {
  return html`<button class=${cls('tile', wide && 'wide', c)} onClick=${() => { haptic(); onClick?.(); }}>
    <div class="tile-head"><span>${title}</span><${Icon} name="right" /></div>
    ${children}
  </button>`;
}
function Big({ value, unit, sub, subTone }) {
  return html`<div class="tile-big"><span class="v">${value}</span>${unit && html`<span class="u">${unit}</span>`}</div>
    ${sub && html`<div class=${cls('tile-sub', subTone)}>${sub}</div>`}`;
}
// A thin line with a soft fill, sized to the tile.
export function Spark({ values, color = 'var(--accent-2)', height = 46, band }) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (pts.length < 2) return html`<div class="spark-empty" style=${`height:${height}px`}></div>`;
  const all = [...pts.map((p) => p[1]), ...(band || []).flatMap((b) => [b.lo, b.hi])].filter((v) => v != null);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const n = values.length - 1 || 1;
  const X = (i) => (i / n) * 100;
  const Y = (v) => height - 3 - ((v - lo) / span) * (height - 6);
  const line = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i).toFixed(2)},${Y(v).toFixed(2)}`).join('');
  const bandPath = band ? (() => {
    const b = band.map((x, i) => [i, x]).filter(([, x]) => x?.lo != null);
    if (b.length < 2) return null;
    return `${b.map(([i, x], k) => `${k ? 'L' : 'M'}${X(i)},${Y(x.hi)}`).join('')}${[...b].reverse().map(([i, x]) => `L${X(i)},${Y(x.lo)}`).join('')}Z`;
  })() : null;
  const last = pts[pts.length - 1];
  return html`<svg class="tspark" viewBox=${`0 0 100 ${height}`} preserveAspectRatio="none" style=${`height:${height}px`} aria-hidden="true">
    ${bandPath && html`<path d=${bandPath} fill=${color} opacity=".16" />`}
    <path d=${line} fill="none" stroke=${color} stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    <circle cx=${X(last[0])} cy=${Y(last[1])} r="3" fill=${color} stroke="var(--surface)" stroke-width="2" vector-effect="non-scaling-stroke" />
  </svg>`;
}
// Seven vertical bars with day letters, today outlined.
function WeekBars({ days, values, target, color = 'var(--accent-2)', stack }) {
  const max = Math.max(target || 0, ...values.map((v) => v || 0), ...(stack || []).map((x) => (x?.a || 0) + (x?.b || 0))) || 1;
  const t = today();
  return html`<div class="wbars" aria-hidden="true">
    ${days.map((d, i) => {
      const v = values[i];
      const st = stack?.[i];
      return html`<div class=${cls('wb', d === t && 'now', d > t && 'future')}>
        <div class="wb-track">
          ${target ? html`<i class="wb-tgt" style=${`bottom:${(target / max) * 100}%`}></i>` : null}
          ${st ? html`<b style=${`height:${((st.b || 0) / max) * 100}%;background:${color};opacity:.45`}></b><b class="top" style=${`height:${((st.a || 0) / max) * 100}%;background:${color}`}></b>`
            : v ? html`<b style=${`height:${Math.max(4, (v / max) * 100)}%;background:${color}`}></b>` : null}
        </div>
        <span>${DAY1[i]}</span>
      </div>`;
    })}
  </div>`;
}
// Last-30-days habit grid: filled dots for done, half for partial.
function DotGrid({ days, state }) {
  return html`<div class="dotgrid" aria-hidden="true">${days.map((d) => html`<i class=${cls(state(d), d === today() && 'now')}></i>`)}</div>`;
}

// ---- Weekly nutrition (two pages: intake vs targets, energy balance) ----
const ROWS = [['kcal', 'Calories', 'var(--accent-2)', '', 'flame'], ['protein', 'Protein', 'var(--protein)', 'g', 'P'], ['fat', 'Fat', 'var(--fat)', 'g', 'F'], ['carbs', 'Carbs', 'var(--carbs)', 'g', 'C']];
// Calories mark: a solid flame with a cut-out core, drawn in the palette's accent color.
const FLAME = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12.6 1.2c.6 3.3 2.3 5.2 4 7.1 1.8 2 3.6 4.1 3.6 7.3 0 4.2-3.7 7.6-8.2 7.6s-8.2-3.4-8.2-7.6c0-2.8 1.4-4.8 3.1-6.4.2 1.9.9 3.3 2.2 4.2-.4-4.3 1.3-7.6 3.5-12.2zM12 21c1.9 0 3.4-1.5 3.4-3.4 0-1.6-.9-2.7-1.9-3.8-.4 1-1 1.8-1.9 2.2.1-1.5-.2-2.7-.9-3.8-1.3 1.3-2.1 2.9-2.1 5C8.6 19.5 10.1 21 12 21z" /></svg>`;
function WeeklyNutrition({ s }) {
  const [mode, setMode] = useState('eaten');
  const [page, setPage] = useState(0);
  const [selDay, setSelDay] = useState(null);
  const scroller = useRef(null);
  const t = today();
  const ws = weekStart(t);
  const days = dateRange(ws, addDays(ws, 6));
  const eaten = days.map((d) => entryTotals(s.foodLog[d]));
  // The right-hand numbers are for one day: today, or the day tapped in the grid.
  const si = Math.max(0, days.indexOf(selDay && days.includes(selDay) ? selDay : t));
  const pick = (i) => { haptic(); setSelDay(days[i]); };
  const tg = days.map((d) => targetsOn(s, d));
  const rows = ROWS.filter(([k]) => k !== 'kcal' || !hideKcal(s));
  const exp = expenditureModel(s);
  const expAt = Object.fromEntries(exp.series.map((x) => [x.date, x.tdee]));
  const rr = refRmr(s);
  const bal = days.map((d) => {
    const info = dayInfo(s, d, rr);
    if (!(info.status === 'complete' || info.status === 'fasted') || expAt[d] == null) return null;
    return info.kcal - expAt[d];
  });
  const balSum = bal.reduce((a, b) => a + (b || 0), 0);
  const balDays = bal.filter((b) => b != null).length;
  const perLb = energyDensity(s, trendModel(s).slice(-1)[0]?.trend || 170).perLb;
  const balMax = Math.max(300, ...bal.map((b) => Math.abs(b || 0)));
  const onScroll = () => {
    const el = scroller.current;
    if (el) setPage(Math.round(el.scrollLeft / el.clientWidth));
  };
  const goPage = (i) => scroller.current?.scrollTo({ left: i * scroller.current.clientWidth, behavior: 'smooth' });
  return html`<div class="card wk-card">
    <div class="pager" ref=${scroller} onScroll=${onScroll}>
      <section class="page" aria-label="Weekly nutrition">
        <div class="row between wk-top">
          <button class="tile-head plain" onClick=${() => go('/dash/nutrition?range=week')}><span>Weekly Nutrition</span><${Icon} name="right" /></button>
          <div class="mini-seg" role="tablist">
            ${[['eaten', 'Eaten'], ['left', 'Left']].map(([k, l]) => html`<button role="tab" aria-selected=${mode === k} class=${mode === k ? 'on' : ''} onClick=${() => setMode(k)}>${l}</button>`)}
          </div>
        </div>
        ${rows.map(([k, label, color, u, mark]) => {
          const dayE = Math.round(eaten[si][k] || 0);
          const dayT = Math.round(tg[si]?.[k] || 0);
          return html`<div class="wn-row">
            <div class="wn-cells">${days.map((d, i) => {
              const target = tg[i]?.[k] || 0;
              const e = eaten[i][k] || 0;
              const future = d > t;
              const pct = target ? (mode === 'eaten' ? e / target : Math.max(0, target - e) / target) : 0;
              return html`<div class=${cls('wn-cell', i === si && 'sel', future && 'future')} onClick=${() => pick(i)}>
                <i style=${`height:${Math.min(100, pct * 100)}%;background:${color};${pct > 1.05 && mode === 'eaten' ? 'box-shadow:inset 0 3px 0 var(--over)' : ''}`}></i></div>`;
            })}</div>
            <div class="wn-total num" aria-label=${`${label}: ${fmt(dayE)}${u} of ${fmt(dayT)}${u}`}>${fmt(mode === 'eaten' ? dayE : Math.max(0, dayT - dayE))}<small>${mode === 'eaten' ? `${u} / ${fmt(dayT)}${u}` : `${u} left`}</small></div>
            <span class="wn-mark" style=${`color:${color}`} title=${label}>${mark === 'flame' ? FLAME : mark}</span>
          </div>`;
        })}
        <div class="wn-row days"><div class="wn-cells">${days.map((d, i) => html`<button class=${cls(i === si && 'sel', d === t && 'now')} aria-pressed=${i === si} aria-label=${`Show ${d === t ? 'today' : DAY1[i]}`} onClick=${() => pick(i)}>${DAY1[i]}</button>`)}</div><div class="wn-total"></div><span class="wn-mark"></span></div>
      </section>
      <section class="page" aria-label="Energy balance">
        <div class="row between wk-top">
          <button class="tile-head plain" onClick=${() => go('/dash/expenditure')}><span>Energy Balance</span><${Icon} name="right" /></button>
          <span class="tiny muted">intake − expenditure</span>
        </div>
        <div class="bal-chart" aria-hidden="true">
          ${days.map((d, i) => {
            const b = bal[i];
            const h = b == null ? 0 : (Math.abs(b) / balMax) * 50;
            return html`<div class=${cls('bal-col', d === t && 'now')}>
              <div class="bal-up">${b > 0 && html`<i style=${`height:${h * 2}%`}></i>`}</div>
              <div class="bal-down">${b < 0 && html`<i style=${`height:${h * 2}%`}></i>`}</div>
              <span>${DAY1[i]}</span>
            </div>`;
          })}
        </div>
        <div class="bal-sum">
          ${balDays ? html`<div><b class="num">${signed(Math.round(balSum), 0)}</b> cal over ${balDays} complete day${balDays === 1 ? '' : 's'}</div>
            <div class="tiny muted">Roughly ${signed(balSum / perLb, 2)} lb of tissue. It's an estimate, so the trend line has the final say.</div>`
            : html`<div class="small muted">Shows once you have complete food logs and an expenditure estimate for this week.</div>`}
        </div>
      </section>
    </div>
    <div class="pager-dots">${[0, 1].map((i) => html`<button aria-label=${`Page ${i + 1}`} class=${page === i ? 'on' : ''} onClick=${() => goPage(i)}></button>`)}</div>
  </div>`;
}

// ---- Insight tiles ----
function ExpenditureTile({ s }) {
  const m = expenditureModel(s);
  const c = m.current;
  const last = m.series.slice(-30);
  return html`<${Tile} title="Expenditure" onClick=${() => go('/dash/expenditure')}>
    <${Big} value=${hideKcal(s) ? '—' : fmt(c.display)} unit="cal" sub=${CONFIDENCE[c.state].label} subTone=${c.state} />
    <${Spark} values=${last.map((x) => x.tdee)} band=${last.map((x) => ({ lo: x.lo, hi: x.hi }))} color="#a48cff" />
  </${Tile}>`;
}
function TrendTile({ s }) {
  const tr = trendModel(s);
  const cur = tr[tr.length - 1];
  const wk = tr.length > 7 ? tr[tr.length - 8] : null;
  const d = cur && wk ? cur.trend - wk.trend : null;
  return html`<${Tile} title="Weight Trend" onClick=${() => go('/dash/weight')}>
    <${Big} value=${cur ? fmt(cur.trend, 1) : '—'} unit="lb" sub=${d == null ? 'Weigh in to start' : `${signed(d)} lb this week`} />
    <${Spark} values=${tr.slice(-30).map((x) => x.trend)} color="#5aa9ff" />
  </${Tile}>`;
}
function GoalTile({ s }) {
  const g = s.goal;
  const tr = trendModel(s);
  const cur = tr[tr.length - 1]?.trend;
  const start = g.startWeight || tr[0]?.trend;
  if (!['lose', 'gain'].includes(g.type) || !g.goalWeight || !cur || !start) {
    const band = cur ? Math.max(1, Math.round(0.01 * cur)) : null;
    return html`<${Tile} title="Goal" onClick=${() => go('/strategy')}>
      <${Big} value=${GOALS[g.type]?.label.split(' ')[0] || 'Maintain'} sub=${g.type === 'maintain' && band ? `Holding near ${fmt(cur, 0)} lb, ±${band} lb` : 'Set a goal weight in Strategy'} />
    </${Tile}>`;
  }
  const total = Math.abs(g.goalWeight - start);
  const done = Math.max(0, Math.min(total, (g.type === 'lose' ? start - cur : cur - start)));
  const pct = total ? done / total : 0;
  return html`<${Tile} title="Goal Progress" onClick=${() => go('/dash/goal')}>
    <${Big} value=${`${Math.round(pct * 100)}%`} sub=${`${fmt(Math.abs(g.goalWeight - cur), 1)} lb to ${fmt(g.goalWeight, 0)} lb`} />
    <div class="goal-bar"><i style=${`width:${pct * 100}%`}></i></div>
  </${Tile}>`;
}
function BalanceTile({ s }) {
  const exp = expenditureModel(s);
  const expAt = Object.fromEntries(exp.series.map((x) => [x.date, x.tdee]));
  const rr = refRmr(s);
  const ds = dateRange(addDays(today(), -7), addDays(today(), -1));
  const vals = ds.map((d) => {
    const i = dayInfo(s, d, rr);
    return (i.status === 'complete' || i.status === 'fasted') && expAt[d] != null ? i.kcal - expAt[d] : null;
  });
  const ok = vals.filter((v) => v != null);
  const avg = ok.length ? mean(ok) : null;
  return html`<${Tile} title="Energy Balance" onClick=${() => go('/dash/expenditure')}>
    <${Big} value=${avg == null || hideKcal(s) ? '—' : signed(Math.round(avg), 0)} unit=${avg == null ? '' : 'cal/day'} sub=${avg == null ? 'Needs complete days' : avg < 0 ? 'Average deficit, last 7 days' : 'Average surplus, last 7 days'} />
  </${Tile}>`;
}

// ---- Habits ----
function HabitTile({ s, kind }) {
  const t = today();
  const days = dateRange(addDays(t, -29), t);
  const ws = weekStart(t);
  const rr = refRmr(s);
  const state = kind === 'weigh'
    ? (d) => (s.weights[d] != null ? 'on' : '')
    : (d) => {
      const st = dayInfo(s, d, rr).status;
      if (st === 'complete' || st === 'fasted') return 'on';
      if (st === 'partial' || st === 'suspect' || (st === 'open' && (s.foodLog[d] || []).length)) return 'half';
      return '';
    };
  const week = dateRange(ws, t).filter((d) => state(d) === 'on').length;
  const wsDays = dateRange(ws, t).length;
  return html`<${Tile} title=${kind === 'weigh' ? 'Weigh-Ins' : 'Food Logging'} onClick=${() => go(`/dash/habit?k=${kind}`)}>
    <${DotGrid} days=${days} state=${state} />
    <div class="tile-sub">${week} of ${wsDays} day${wsDays === 1 ? '' : 's'} this week</div>
  </${Tile}>`;
}

// ---- Body ----
function ScaleTile({ s }) {
  const ws = Object.keys(s.weights).sort().slice(-7);
  const vals = ws.map((d) => s.weights[d]);
  const last = ws[ws.length - 1];
  return html`<${Tile} title="Scale Weight" onClick=${() => go('/dash/weight?view=entries')}>
    <${Big} value=${last ? fmt(s.weights[last], 1) : '—'} unit="lb" sub=${last ? fmtDate(last) : 'No weigh-ins yet'} />
    <${Spark} values=${vals} color="#8f8fa3" height=${34} />
  </${Tile}>`;
}
function BodyFatTile({ s }) {
  const bf = latestBodyFat(s);
  const xs = datedSeries(s, 'bodyFat').slice(-10);
  return html`<${Tile} title="Body Fat" onClick=${() => go('/dash/bodyfat')}>
    <${Big} value=${bf ? fmt(bf.pct, 1) : '—'} unit="%" sub=${bf ? (bf.measured ? 'Latest measurement' : 'Your estimate') : 'Add an estimate'} />
    ${xs.length > 1 && html`<${Spark} values=${xs.map((x) => x.v)} color="#c9b8ff" height=${34} />`}
  </${Tile}>`;
}
function MeasureTile({ s }) {
  const last = s.measurements[s.measurements.length - 1];
  return html`<${Tile} title="Measurements & Photos" onClick=${() => go('/progress?tab=body')}>
    <${Big} value=${String(s.photos.length)} unit=${s.photos.length === 1 ? 'photo' : 'photos'} sub=${last ? `Measured ${fmtDate(last.date)}` : 'Tape and photos see what the scale misses'} />
  </${Tile}>`;
}

// ---- Today's nutrition ----
function MacroTile({ s, k }) {
  const t = today();
  const row = ROWS.find((r) => r[0] === k);
  const e = entryTotals(s.foodLog[t])[k] || 0;
  const target = targetsOn(s, t)?.[k] || 0;
  const pct = target ? e / target : 0;
  const left = target - e;
  return html`<${Tile} title=${row[1]} onClick=${() => go('/food')}>
    <${Big} value=${fmt(e)} unit=${`${row[3] || 'cal'} / ${fmt(target)}`} sub=${target ? (left >= 0 ? `${fmt(left)}${row[3] ? ' g' : ''} left` : `${fmt(-left)}${row[3] ? ' g' : ''} over`) : ''} />
    <div class="hbar"><i style=${`width:${Math.min(100, (pct / 1.25) * 100)}%;background:${row[2]}`}></i><b style="left:80%"></b></div>
  </${Tile}>`;
}
function MicrosTile() {
  return html`<${Tile} title="Micronutrients" onClick=${() => go('/dash/nutrition')}>
    <div class="tile-sub mt4">Fiber, sodium, vitamins and minerals from what you've logged.</div>
  </${Tile}>`;
}

// ---- Activity & recovery ----
function MetricTile({ s, k }) {
  const t = today();
  const ws = weekStart(t);
  const days = dateRange(ws, addDays(ws, 6));
  const tr = tracking(s);
  const cfg = {
    steps: { title: 'Steps', get: (r) => r.steps, unit: '', target: tr.steps, color: '#34c68e', last: true },
    watch: { title: 'Watch Calories', get: (r) => watchKcal(r), unit: 'cal', color: '#ff8a4c', last: true },
    water: { title: 'Water', get: (r) => r.water, unit: 'oz', target: tr.water, color: 'var(--water)' },
    sleep: { title: 'Sleep', get: (r) => r.sleep, unit: '', target: tr.sleep, color: '#7d8cff', fmt: fmtH },
    rhr: { title: 'Resting HR', get: (r) => r.rhr, unit: 'bpm', color: '#ff6b8b', spark: true },
    hrv: { title: 'HRV', get: (r) => r.hrv, unit: 'ms', color: '#34c68e', spark: true },
  }[k];
  const vals = days.map((d) => cfg.get(healthDay(s, d)) ?? null);
  // Steps and watch calories are full-day totals: show yesterday's until today's is in.
  const showDay = cfg.last && cfg.get(healthDay(s, t)) == null ? addDays(t, -1) : t;
  const v = cfg.get(healthDay(s, showDay));
  const f = cfg.fmt || ((x) => fmt(x));
  const recent = cfg.spark ? dateRange(addDays(t, -29), t).map((d) => cfg.get(healthDay(s, d)) ?? null) : null;
  const sub = v == null ? 'Add in the Morning Check-In' : showDay === t ? 'Today' : 'Yesterday';
  const stack = k === 'watch' ? days.map((d) => {
    const r = healthDay(s, d);
    return r.activeKcal != null ? { a: r.activeKcal, b: r.restingKcal || 0 } : null;
  }) : null;
  return html`<${Tile} title=${cfg.title} onClick=${() => go(`/dash/metric?k=${k === 'watch' ? 'watchKcal' : k}`)} cls=${k === 'water' && 'has-add'}>
    <${Big} value=${v == null ? '—' : f(v)} unit=${v == null ? '' : cfg.unit} sub=${sub} />
    ${recent ? html`<${Spark} values=${recent} color=${cfg.color} height=${34} />`
      : html`<${WeekBars} days=${days} values=${vals} target=${cfg.target} color=${cfg.color} stack=${stack} />`}
  </${Tile}>`;
}
function WaterAdd({ s }) {
  const g = tracking(s).glass || 8;
  return html`<button class="tile-add" aria-label=${`Add ${g} ounces of water`} onClick=${(e) => {
    e.stopPropagation();
    update((st) => addWater(st, g));
    toast(`+${g} oz water`);
  }}><${Icon} name="plus" /></button>`;
}

function StrengthTile({ s }) {
  return html`<${Tile} title="Strength Trend" onClick=${() => go('/progress?tab=performance')}>
    <div class="tile-sub mt4">Estimated one-rep max for every lift you repeat.</div>
  </${Tile}>`;
}

// ---- The screen ----
function Section({ s, sec, m }) {
  const t = today();
  const offs = dashLayout(s).off;
  const show = (id) => !offs[id];
  const tr = tracking(s);
  const cards = [];
  const add = (id, node) => { if (show(id) && node) cards.push(node); };
  switch (sec.id) {
    case 'week': add('week', html`<${WeeklyNutrition} s=${s} />`); break;
    case 'insights':
      add('expenditure', html`<${ExpenditureTile} s=${s} />`);
      add('trend', html`<${TrendTile} s=${s} />`);
      add('goal', html`<${GoalTile} s=${s} />`);
      if (!hideKcal(s)) add('balance', html`<${BalanceTile} s=${s} />`);
      break;
    case 'habits': add('weighins', html`<${HabitTile} s=${s} kind="weigh" />`); add('logging', html`<${HabitTile} s=${s} kind="food" />`); break;
    case 'body':
      add('scale', html`<${ScaleTile} s=${s} />`);
      add('bodyfat', html`<${BodyFatTile} s=${s} />`);
      add('measure', html`<${MeasureTile} s=${s} />`);
      break;
    case 'nutrition':
      if (!hideKcal(s)) add('kcal', html`<${MacroTile} s=${s} k="kcal" />`);
      add('protein', html`<${MacroTile} s=${s} k="protein" />`);
      add('fat', html`<${MacroTile} s=${s} k="fat" />`);
      add('carbs', html`<${MacroTile} s=${s} k="carbs" />`);
      add('micros', html`<${MicrosTile} />`);
      break;
    case 'general':
      if (tr.steps) add('steps', html`<${MetricTile} s=${s} k="steps" />`);
      if (on(s, 'watchKcal')) add('watch', html`<${MetricTile} s=${s} k="watch" />`);
      if (tr.water) add('water', html`<div class="tile-wrap"><${MetricTile} s=${s} k="water" /><${WaterAdd} s=${s} /></div>`);
      if (tr.sleep) add('sleep', html`<${MetricTile} s=${s} k="sleep" />`);
      if (on(s, 'rhr')) add('rhr', html`<${MetricTile} s=${s} k="rhr" />`);
      if (on(s, 'hrv')) add('hrv', html`<${MetricTile} s=${s} k="hrv" />`);
      break;
    case 'training': add('upnext', html`<div class="span2"><${UpNext} s=${s} /></div>`); add('strength', html`<${StrengthTile} s=${s} />`); break;
    case 'motivation':
      add('coach', html`<div class="span2"><${CoachCard} s=${s} /></div>`);
      add('quests', html`<div class="span2"><${QuestsCard} s=${s} m=${m} /></div>`);
      add('streaks', html`<div class="span2"><${StreaksCard} m=${m} /></div>`);
      add('ghost', html`<div class="span2"><${GhostCard} s=${s} /></div>`);
      break;
    default:
  }
  if (!cards.length) return null;
  return html`<section class="dsec">
    <h2 class="dsec-title">${sec.title}</h2>
    <div class=${cls('tiles', sec.id === 'week' && 'one')}>${cards}</div>
  </section>`;
}

export function Dashboard() {
  const s = useStore();
  const t = today();
  const m = motivation(s);
  const { order } = dashLayout(s);
  const due = checkInDue(s);
  const unseen = s.checkIns.filter((c) => !c.seen && c.type === 'weekly' && c.reason).slice(-1)[0];
  const d = parseYmd(t);
  return html`<div class="screen with-logbar">
    <${PageHead} over=${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} title="Dashboard"
      right=${html`<${RoundBtn} icon="sliders" label="Customize dashboard" onClick=${() => go('/dash/customize')} /><${ProfileButton} />`} />
    <${InstallBanner} s=${s} />
    ${due && html`<button class="card due-card rise" onClick=${() => go('/strategy/checkin')}>
      <span class="due-ic"><${Glyph} name="strategy" /></span>
      <div class="grow"><div class="due-t">Your weekly check-in is ready</div><div class="due-s">Review last week's data and see if your targets should change.</div></div>
      <${Icon} name="right" /></button>`}
    ${unseen && html`<${CheckInNotice} ci=${unseen} />`}
    <${MorningCheckIn} s=${s} t=${t} />
    <${RecoveryCard} s=${s} t=${t} />
    ${order.map((id) => html`<${Section} key=${id} s=${s} sec=${DASH.find((x) => x.id === id)} m=${m} />`)}
    <${Reminder} s=${s} t=${t} />
    ${!due && s.program && !s.settings.pauseCoaching && html`<p class="footnote center">Next check-in ${fmtDate(nextCheckIn(s))}</p>`}
    <${LogBar} date=${t} />
  </div>`;
}

// ---- Customize ----
export function CustomizeDashboard() {
  const s = useStore();
  const { order, off } = dashLayout(s);
  const save = (patch) => update((st) => { st.settings.dashboard = { order, off, ...(st.settings.dashboard || {}), ...patch }; });
  const move = (i, dir) => {
    const o = [...order];
    const j = i + dir;
    if (j < 0 || j >= o.length) return;
    [o[i], o[j]] = [o[j], o[i]];
    haptic();
    save({ order: o });
  };
  const toggle = (id, v) => save({ off: { ...off, [id]: !v } });
  return html`<div class="screen">
    <${Header} backTo="/dash" title="Customize Dashboard" sub="Move sections up or down and choose which cards to show. Hidden cards keep collecting data."
      right=${html`<button class="link-btn" onClick=${() => { update((st) => { st.settings.dashboard = null; }); toast('Dashboard reset'); }}>Reset</button>`} />
    ${order.map((id, i) => {
      const sec = DASH.find((x) => x.id === id);
      return html`<div class="card cz-sec">
        <div class="row between">
          <h3>${sec.title}</h3>
          <div class="row" style="gap:6px">
            <button class="icon-btn sm" aria-label=${`Move ${sec.title} up`} disabled=${i === 0} onClick=${() => move(i, -1)}><${Icon} name="up" /></button>
            <button class="icon-btn sm" aria-label=${`Move ${sec.title} down`} disabled=${i === order.length - 1} onClick=${() => move(i, 1)}><${Icon} name="down" /></button>
          </div>
        </div>
        <div class="cz-cards">${sec.cards.map(([cid, label]) => html`<label class="toggle-row"><span class="grow">${label}</span>
          <${Toggle} checked=${!off[cid]} onChange=${(v) => toggle(cid, v)} label=${label} /></label>`)}</div>
        ${id === 'general' && html`<p class="tiny muted mt8">Steps, water, sleep, heart and watch cards follow what you track in Settings → Health Tracking.</p>`}
      </div>`;
    })}
  </div>`;
}

export { cardOn };

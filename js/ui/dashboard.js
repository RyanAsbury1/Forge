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
  PageHead, RoundBtn, ProfileButton, Header, Icon, Toggle, go, toast,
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
  { id: 'week', title: 'This week', cards: [['week', 'Weekly nutrition']] },
  { id: 'insights', title: 'Insights', cards: [['expenditure', 'Expenditure'], ['trend', 'Weight trend'], ['goal', 'Goal progress'], ['balance', 'Energy balance']] },
  { id: 'habits', title: 'Habits', cards: [['weighins', 'Weigh-ins'], ['logging', 'Food logging']] },
  { id: 'body', title: 'Body', cards: [['scale', 'Scale weight'], ['bodyfat', 'Body fat'], ['measure', 'Measurements & photos']] },
  { id: 'nutrition', title: 'Today’s nutrition', cards: [['kcal', 'Calories'], ['protein', 'Protein'], ['fat', 'Fat'], ['carbs', 'Carbs'], ['micros', 'Micronutrients']] },
  { id: 'general', title: 'Activity & recovery', cards: [['steps', 'Steps'], ['watch', 'Watch calories'], ['water', 'Water'], ['sleep', 'Sleep'], ['rhr', 'Resting heart rate'], ['hrv', 'HRV']] },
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
const weekday = (d) => parseYmd(d).toLocaleDateString(undefined, { weekday: 'long' });
const monthDay = (d) => parseYmd(d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
// "Dec 8 – 14", or "Dec 29 – Jan 4" across a month.
const weekRange = (a, b) => (parseYmd(a).getMonth() === parseYmd(b).getMonth() ? `${monthDay(a)} – ${parseYmd(b).getDate()}` : `${monthDay(a)} – ${monthDay(b)}`);

// ---- Small building blocks ----
function Tile({ title, onClick, children, cls: c, label }) {
  return html`<button class=${cls('tile', c)} aria-label=${label} onClick=${() => { haptic(); onClick?.(); }}>
    <div class="tile-head"><span>${title}</span><${Icon} name="right" /></div>
    ${children}
  </button>`;
}
function Big({ value, unit, sub, subTone }) {
  return html`<div class="tile-big"><span class="v">${value}</span>${unit && html`<span class="u">${unit}</span>`}</div>
    ${sub && html`<div class=${cls('tile-sub', subTone)}>${sub}</div>`}`;
}
// A thin line, optionally over a soft range band, sized to its box. Ends in a dot.
export function Spark({ values, color = 'var(--text-2)', height = 44, band, bandColor = 'var(--text)', bandOpacity = 0.07, width = 1.5 }) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (pts.length < 2) return html`<div class="spark-empty" style=${`height:${height}px`}></div>`;
  const all = [...pts.map((p) => p[1]), ...(band || []).flatMap((b) => [b?.lo, b?.hi])].filter((v) => v != null);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const span = hi - lo || 1;
  const n = values.length - 1 || 1;
  const X = (i) => (i / n) * 100;
  const Y = (v) => height - 4 - ((v - lo) / span) * (height - 8);
  const line = pts.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i).toFixed(2)},${Y(v).toFixed(2)}`).join('');
  const bandPath = band ? (() => {
    const b = band.map((x, i) => [i, x]).filter(([, x]) => x?.lo != null);
    if (b.length < 2) return null;
    return `${b.map(([i, x], k) => `${k ? 'L' : 'M'}${X(i)},${Y(x.hi)}`).join('')}${[...b].reverse().map(([i, x]) => `L${X(i)},${Y(x.lo)}`).join('')}Z`;
  })() : null;
  const last = pts[pts.length - 1];
  return html`<svg class="tile-chart draw" viewBox=${`0 0 100 ${height}`} preserveAspectRatio="none" style=${`height:${height}px`} aria-hidden="true">
    ${bandPath && html`<path d=${bandPath} style=${`fill:${bandColor}`} opacity=${bandOpacity} />`}
    <path d=${line} fill="none" style=${`stroke:${color}`} stroke-width=${width} vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
    <path d=${`M${X(last[0])},${Y(last[1])}h0.01`} style=${`stroke:${color}`} stroke-width="5" stroke-linecap="round" vector-effect="non-scaling-stroke" />
  </svg>`;
}
// Scale weigh-ins as dots, the trend as a line through them.
function TrendChart({ rows, height = 44 }) {
  const all = rows.flatMap((r) => [r.weight, r.trend]).filter((v) => v != null);
  if (rows.filter((r) => r.trend != null).length < 2) return html`<div class="spark-empty" style=${`height:${height}px`}></div>`;
  const lo = Math.min(...all);
  const span = Math.max(...all) - lo || 1;
  const n = rows.length - 1 || 1;
  const X = (i) => ((i / n) * 100).toFixed(2);
  const Y = (v) => (height - 4 - ((v - lo) / span) * (height - 8)).toFixed(2);
  const line = rows.map((r, i) => [i, r.trend]).filter(([, v]) => v != null).map(([i, v], k) => `${k ? 'L' : 'M'}${X(i)},${Y(v)}`).join('');
  const dots = rows.map((r, i) => (r.weight != null ? `M${X(i)},${Y(r.weight)}h0.01` : '')).join('');
  return html`<svg class="tile-chart draw" viewBox=${`0 0 100 ${height}`} preserveAspectRatio="none" style=${`height:${height}px`} aria-hidden="true">
    <path d=${dots} style="stroke:var(--text-3)" stroke-width="3.2" stroke-linecap="round" vector-effect="non-scaling-stroke" />
    <path d=${line} fill="none" style="stroke:var(--series-1)" stroke-width="1.75" vector-effect="non-scaling-stroke" stroke-linejoin="round" stroke-linecap="round" />
  </svg>`;
}
// Bars above and below a baseline: surplus up, deficit down. A day still in progress is an outline.
function DivBars({ values, pending, mini, labels, now }) {
  const max = Math.max(300, ...values.map((v) => Math.abs(v || 0)));
  return html`<div class=${cls('bal-chart', mini && 'mini')} aria-hidden="true">
    ${values.map((b, i) => {
      const h = b == null ? 0 : (Math.abs(b) / max) * 100;
      return html`<div class=${cls('bal-col', now === i && 'now')}>
        <div class="bal-up">${b > 0 && html`<i style=${`height:${h}%`}></i>`}</div>
        <div class="bal-down">${b < 0 && html`<i style=${`height:${h}%`}></i>`}</div>
        ${labels && html`<span>${labels[i]}</span>`}
      </div>`;
    })}
    ${pending && html`<div class="bal-col pending"><div class="bal-up"><i></i></div><div class="bal-down"></div></div>`}
  </div>`;
}
// Seven small bars for a week, today in full ink.
function MiniWeek({ days, values, target }) {
  const max = Math.max(target || 0, ...values.map((v) => v || 0)) || 1;
  const t = today();
  const w = 64 / 7;
  return html`<svg class="mini" viewBox="0 0 64 20" aria-hidden="true">
    ${days.map((d, i) => {
      const v = values[i];
      const h = v ? Math.max(2, (v / max) * 20) : 0;
      return html`<rect x=${i * w + w / 2 - 2} y=${20 - (v ? h : 2)} width="4" height=${v ? h : 2} rx="1.5"
        style=${`fill:${d === t ? 'var(--text)' : v ? 'var(--track-2)' : 'var(--track)'}`} />`;
    })}
  </svg>`;
}
function MiniLine({ values }) {
  const pts = values.map((v, i) => [i, v]).filter(([, v]) => v != null);
  if (pts.length < 2) return html`<span></span>`;
  const lo = Math.min(...pts.map((p) => p[1]));
  const span = Math.max(...pts.map((p) => p[1])) - lo || 1;
  const n = values.length - 1 || 1;
  const X = (i) => ((i / n) * 60 + 2).toFixed(2);
  const Y = (v) => (17 - ((v - lo) / span) * 14).toFixed(2);
  const last = pts[pts.length - 1];
  return html`<svg class="mini" viewBox="0 0 64 20" aria-hidden="true">
    <path d=${pts.map(([i, v], k) => `${k ? 'L' : 'M'}${X(i)},${Y(v)}`).join('')} fill="none" style="stroke:var(--text-3)" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
    <circle cx=${X(last[0])} cy=${Y(last[1])} r="2.2" style="fill:var(--text)" />
  </svg>`;
}
// Last-30-days habit grid: filled dots for done, half for partial.
function DotGrid({ days, state }) {
  return html`<div class="dotgrid" aria-hidden="true">${days.map((d) => html`<i class=${cls(state(d), d === today() && 'now')}></i>`)}</div>`;
}

// ---- Weekly nutrition (two pages: intake vs targets, energy balance) ----
// Calorie bars are neutral ink so they never clash with a macro color; the flame carries the palette.
const ROWS = [['kcal', 'Calories', 'var(--text)', '', 'flame'], ['protein', 'Protein', 'var(--protein)', 'g', 'P'], ['fat', 'Fat', 'var(--fat)', 'g', 'F'], ['carbs', 'Carbs', 'var(--carbs)', 'g', 'C']];
// Calories mark: a solid flame with a cut-out core, drawn in the palette's accent color.
const FLAME = html`<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M12.6 1.2c.6 3.3 2.3 5.2 4 7.1 1.8 2 3.6 4.1 3.6 7.3 0 4.2-3.7 7.6-8.2 7.6s-8.2-3.4-8.2-7.6c0-2.8 1.4-4.8 3.1-6.4.2 1.9.9 3.3 2.2 4.2-.4-4.3 1.3-7.6 3.5-12.2zM12 21c1.9 0 3.4-1.5 3.4-3.4 0-1.6-.9-2.7-1.9-3.8-.4 1-1 1.8-1.9 2.2.1-1.5-.2-2.7-.9-3.8-1.3 1.3-2.1 2.9-2.1 5C8.6 19.5 10.1 21 12 21z" /></svg>`;
// What the day's food log is: shown on the selected day and drawn into its column.
function dayState(s, d, rr, t) {
  if (d > t) return { col: 'future', label: 'Upcoming', tone: 'dim', data: false };
  const info = dayInfo(s, d, rr);
  const n = (s.foodLog[d] || []).length;
  if (info.status === 'open') return n ? { col: '', label: 'In progress', data: true } : { col: '', label: 'Not started', tone: 'dim', data: false };
  if (info.status === 'complete') return { col: '', label: 'Complete', tone: 'good', data: true };
  if (info.status === 'fasted') return { col: '', label: 'Fasted', tone: 'good', data: true };
  if (info.status === 'unlogged') return { col: 'unlogged', label: 'Not logged', tone: 'dim', data: false };
  return { col: 'partial', label: 'Incomplete', data: n > 0 };
}
function WeeklyNutrition({ s }) {
  const [mode, setMode] = useState('eaten');
  const [page, setPage] = useState(0);
  const [selDay, setSelDay] = useState(null);
  const scroller = useRef(null);
  const t = today();
  const ws = weekStart(t);
  const days = dateRange(ws, addDays(ws, 6));
  const eaten = days.map((d) => entryTotals(s.foodLog[d]));
  const rr = refRmr(s);
  const states = days.map((d) => dayState(s, d, rr, t));
  // The numbers are for one day: today, or the day tapped in the grid.
  const si = Math.max(0, days.indexOf(selDay && days.includes(selDay) ? selDay : t));
  const pick = (i) => { haptic(); setSelDay(days[i]); };
  const tg = days.map((d) => targetsOn(s, d));
  const rows = ROWS.filter(([k]) => k !== 'kcal' || !hideKcal(s));
  const exp = expenditureModel(s);
  const expAt = Object.fromEntries(exp.series.map((x) => [x.date, x.tdee]));
  const bal = days.map((d) => {
    const info = dayInfo(s, d, rr);
    if (!(info.status === 'complete' || info.status === 'fasted') || expAt[d] == null) return null;
    return info.kcal - expAt[d];
  });
  const balSum = bal.reduce((a, b) => a + (b || 0), 0);
  const balDays = bal.filter((b) => b != null).length;
  const perLb = energyDensity(s, trendModel(s).slice(-1)[0]?.trend || 170).perLb;
  const onScroll = () => {
    const el = scroller.current;
    if (el) setPage(Math.round(el.scrollLeft / el.clientWidth));
  };
  const goPage = (i) => scroller.current?.scrollTo({ left: i * scroller.current.clientWidth, behavior: 'smooth' });
  const head = rows[0];
  const st = states[si];
  const hE = Math.round(eaten[si][head[0]] || 0);
  const hT = Math.round(tg[si]?.[head[0]] || 0);
  const hU = head[0] === 'kcal' ? 'cal' : `g ${head[1].toLowerCase()}`;
  const hLeft = hT - hE;
  const pct = (i, k) => { const target = tg[i]?.[k] || 0; return target ? (eaten[i][k] || 0) / target : 0; };
  const has = (c) => states.some((x) => x.col === c);
  const anyOver = days.some((d, i) => d <= t && rows.some(([k]) => pct(i, k) > 1.03));
  return html`<div class="card wk-card rise">
    <div class="pager" ref=${scroller} onScroll=${onScroll}>
      <section class="page" aria-label="Weekly nutrition">
        <div class="wn-head">
          <button class="t" onClick=${() => go('/dash/nutrition?range=week')}>Nutrition<${Icon} name="right" /></button>
          <div class="mini-seg" role="tablist" aria-label="Show eaten or left" style=${`--n:2;--i:${mode === 'left' ? 1 : 0}`}>
            <i class="seg-thumb" aria-hidden="true"></i>
            ${[['eaten', 'Eaten'], ['left', 'Left']].map(([k, l]) => html`<button role="tab" aria-selected=${mode === k} class=${mode === k ? 'on' : ''} onClick=${() => { if (mode !== k) haptic(); setMode(k); }}>${l}</button>`)}
          </div>
        </div>
        <div class="wn-sel" aria-live="polite">
          <div>
            <div class="d">${days[si] === t ? 'Today' : weekday(days[si])}</div>
            <div class="v">${!st.data ? html`–<small> of ${fmt(hT)} ${hU}</small>`
              : mode === 'eaten' ? html`${fmt(hE)}<small> / ${fmt(hT)} ${hU}</small>`
                : html`${fmt(Math.abs(hLeft))}<small> ${hU} ${hLeft < 0 ? 'over' : 'left'}</small>`}</div>
          </div>
          <span class=${cls('pill-status', st.tone)}>${st.label}</span>
        </div>
        <div class="wn-grid">
          ${days.map((d, i) => html`<button class=${cls('wn-col', states[i].col, i === si && 'sel', d === t && 'now')} aria-pressed=${i === si}
            aria-label=${`${d === t ? 'Today' : weekday(d)}, ${states[i].label}${states[i].data && tg[i] ? `, ${fmt(eaten[i][head[0]] || 0)} of ${fmt(tg[i][head[0]] || 0)} ${hU}` : ''}`} onClick=${() => pick(i)}>
            ${rows.map(([k, , color]) => {
              const p = d > t ? 0 : pct(i, k);
              return html`<div class="wn-cell"><div class="wn-bar">
                ${p > 0 && html`<i style=${`height:${Math.min(100, p * 100)}%;background:${color}`}></i>`}
                ${p > 1.03 && html`<b class="notch" style="background:var(--over)"></b>`}
              </div></div>`;
            })}
            <div class="wn-day">${DAY1[i]}<i></i></div>
          </button>`)}
          <div class="wn-vals">
            ${rows.map(([k, label, color, u, mark]) => {
              const e = Math.round(eaten[si][k] || 0);
              const target = Math.round(tg[si]?.[k] || 0);
              const left = target - e;
              return html`<div class="wn-val" aria-label=${`${label}: ${st.data ? `${fmt(e)}${u ? ' g' : ''} of ${fmt(target)}${u ? ' g' : ''}` : 'no data'}`}>
                <div class="n">${!st.data ? html`<span class="m">–</span><span class="s">of ${fmt(target)}${u ? ' g' : ''}</span>`
                  : mode === 'eaten' ? html`<span class="m">${fmt(e)}</span><span class="s">of ${fmt(target)}${u ? ' g' : ''}</span>`
                    : html`<span class="m">${fmt(Math.abs(left))}</span><span class=${cls('s', left < 0 && 'over')}>${u ? `${u} ` : ''}${left < 0 ? 'over' : 'left'}</span>`}</div>
                <span class="wn-mark" style=${`color:${k === 'kcal' ? 'var(--kcal)' : color}`} title=${label}>${mark === 'flame' ? FLAME : mark}</span>
              </div>`;
            })}
          </div>
        </div>
        ${(has('partial') || has('unlogged') || anyOver) && html`<div class="wn-legend" aria-hidden="true">
          ${has('partial') && html`<span><i class="lg-part"></i>Incomplete</span>`}
          ${has('unlogged') && html`<span><i class="lg-miss"></i>Not logged</span>`}
          ${anyOver && html`<span><i class="lg-over"></i>Over target</span>`}
        </div>`}
      </section>
      <section class="page" aria-label="Energy balance">
        <div class="wn-head">
          <button class="t" onClick=${() => go('/dash/expenditure')}>Energy balance<${Icon} name="right" /></button>
          <span class="tiny muted">Intake minus expenditure</span>
        </div>
        <${DivBars} values=${bal} labels=${DAY1} now=${days.indexOf(t)} />
        <div class="bal-sum">
          ${balDays ? html`<div><b class="num">${signed(Math.round(balSum), 0)}</b> cal over ${balDays} complete day${balDays === 1 ? '' : 's'}</div>
            <div class="tiny muted mt4">Roughly ${signed(balSum / perLb, 2)} lb of tissue. It's an estimate, so the trend line has the final say.</div>`
            : html`<div class="small muted">Shows once you have complete food logs and an expenditure estimate for this week.</div>`}
        </div>
      </section>
    </div>
    <div class="pager-dots">${[0, 1].map((i) => html`<button aria-label=${i ? 'Energy balance' : 'Weekly nutrition'} class=${page === i ? 'on' : ''} onClick=${() => goPage(i)}></button>`)}</div>
  </div>`;
}

// ---- Insight tiles ----
function ExpenditureTile({ s }) {
  const m = expenditureModel(s);
  const c = m.current;
  const last = m.series.slice(-30);
  const pm = c.displayHi != null && c.displayLo != null ? Math.round((c.displayHi - c.displayLo) / 2) : null;
  return html`<${Tile} title="Expenditure" onClick=${() => go('/dash/expenditure')}>
    <${Big} value=${hideKcal(s) ? '—' : fmt(c.display)} unit="cal" sub=${`${CONFIDENCE[c.state].label}${pm && !hideKcal(s) ? ` · ±${fmt(pm)}` : ''}`} subTone=${c.state} />
    <${Spark} values=${last.map((x) => x.tdee)} band=${last.map((x) => ({ lo: x.lo, hi: x.hi }))} />
  </${Tile}>`;
}
function TrendTile({ s }) {
  const tr = trendModel(s);
  const cur = tr[tr.length - 1];
  const wk = tr.length > 7 ? tr[tr.length - 8] : null;
  const d = cur && wk ? cur.trend - wk.trend : null;
  const g = s.goal?.type;
  const tone = d == null || Math.abs(d) < 0.05 || !['lose', 'gain'].includes(g) ? 'away' : (g === 'lose' ? d < 0 : d > 0) ? 'toward' : 'away';
  return html`<${Tile} title="Weight trend" onClick=${() => go('/dash/weight')}>
    <${Big} value=${cur ? fmt(cur.trend, 1) : '—'} unit="lb" />
    <div class="tile-sub">${d == null ? 'Weigh in to start' : html`<span class=${tone}>${d < 0 ? '↓' : d > 0 ? '↑' : ''} ${fmt(Math.abs(d), 1)} lb</span> this week`}</div>
    <${TrendChart} rows=${tr.slice(-30)} />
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
  return html`<${Tile} title="Goal progress" onClick=${() => go('/dash/goal')}>
    <${Big} value=${Math.round(pct * 100)} unit="%" sub=${`${fmt(Math.abs(g.goalWeight - cur), 1)} lb to go`} />
    <div class="tile-goal">
      <div class="goal-bar"><i style=${`width:${pct * 100}%`}></i><b class="tick" style="left:0"></b><b class="tick" style="left:100%"></b></div>
      <div class="ends"><span>${fmt(start, 1)}</span><span>${fmt(g.goalWeight, 1)}</span></div>
    </div>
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
  return html`<${Tile} title="Energy balance" onClick=${() => go('/dash/expenditure')}>
    <${Big} value=${avg == null || hideKcal(s) ? '—' : signed(Math.round(avg), 0)} unit=${avg == null ? '' : 'cal'} sub=${avg == null ? 'Needs complete days' : avg < 0 ? '7-day average deficit' : '7-day average surplus'} />
    <${DivBars} values=${vals} pending mini />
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
  return html`<${Tile} title=${kind === 'weigh' ? 'Weigh-ins' : 'Food logging'} onClick=${() => go(`/dash/habit?k=${kind}`)}>
    <${Big} value=${week} unit=${`of ${wsDays}`} sub="days this week" />
    <${DotGrid} days=${days} state=${state} />
  </${Tile}>`;
}

// ---- Body ----
function ScaleTile({ s }) {
  const ws = Object.keys(s.weights).sort().slice(-14);
  const vals = ws.map((d) => s.weights[d]);
  const last = ws[ws.length - 1];
  return html`<${Tile} title="Scale weight" onClick=${() => go('/dash/weight?view=entries')}>
    <${Big} value=${last ? fmt(s.weights[last], 1) : '—'} unit="lb" sub=${last ? fmtDate(last) : 'No weigh-ins yet'} />
    <${Spark} values=${vals} />
  </${Tile}>`;
}
function BodyFatTile({ s }) {
  const bf = latestBodyFat(s);
  const xs = datedSeries(s, 'bodyFat').slice(-10);
  return html`<${Tile} title="Body fat" onClick=${() => go('/dash/bodyfat')}>
    <${Big} value=${bf ? fmt(bf.pct, 1) : '—'} unit="%" sub=${bf ? (bf.measured ? 'Latest measurement' : 'Your estimate') : 'Add an estimate'} />
    ${xs.length > 1 && html`<${Spark} values=${xs.map((x) => x.v)} />`}
  </${Tile}>`;
}
function MeasureTile({ s }) {
  const last = s.measurements[s.measurements.length - 1];
  return html`<${Tile} title="Measurements & photos" onClick=${() => go('/progress?tab=body')}>
    <${Big} value=${String(s.photos.length)} unit=${s.photos.length === 1 ? 'photo' : 'photos'} sub=${last ? `Measured ${fmtDate(last.date)}` : 'Tape and photos see what the scale misses'} />
  </${Tile}>`;
}

// ---- Today's nutrition: a row per target ----
function MacroRow({ s, k }) {
  const t = today();
  const row = ROWS.find((r) => r[0] === k);
  const e = entryTotals(s.foodLog[t])[k] || 0;
  const target = targetsOn(s, t)?.[k] || 0;
  const pct = target ? e / target : 0;
  const u = row[3] ? ' g' : '';
  return html`<button class="nrow" onClick=${() => go('/food')} aria-label=${`${row[1]}: ${fmt(e)}${u} of ${fmt(target)}${u}`}>
    <div class="nrow-top"><span>${row[1]}</span><span class="v"><b class=${cls(pct > 1.05 && 'over')}>${fmt(e)}</b><span> / ${fmt(target)}${u}</span></span></div>
    <div class="hbar"><i style=${`width:${Math.min(100, (pct / 1.25) * 100)}%;background:${row[2]}`}></i><b style="left:80%"></b></div>
  </button>`;
}
function MicrosRow() {
  return html`<button class="nrow link" onClick=${() => go('/dash/nutrition')}>
    <div class="nrow-top"><span>Micronutrients<small class="muted"> · fiber, sodium, vitamins</small></span><${Icon} name="right" /></div>
  </button>`;
}

// ---- Activity & recovery: a row per metric ----
function MetricRow({ s, k }) {
  const t = today();
  const ws = weekStart(t);
  const days = dateRange(ws, addDays(ws, 6));
  const tr = tracking(s);
  const cfg = {
    steps: { title: 'Steps', get: (r) => r.steps, unit: '', target: tr.steps, last: true },
    watch: { title: 'Watch calories', get: (r) => watchKcal(r), unit: 'cal', last: true },
    water: { title: 'Water', get: (r) => r.water, unit: 'oz', target: tr.water },
    sleep: { title: 'Sleep', get: (r) => r.sleep, unit: '', target: tr.sleep, fmt: fmtH },
    rhr: { title: 'Resting HR', get: (r) => r.rhr, unit: 'bpm', spark: true },
    hrv: { title: 'HRV', get: (r) => r.hrv, unit: 'ms', spark: true },
  }[k];
  const vals = days.map((d) => cfg.get(healthDay(s, d)) ?? null);
  // Steps and watch calories are full-day totals: show yesterday's until today's is in.
  const showDay = cfg.last && cfg.get(healthDay(s, t)) == null ? addDays(t, -1) : t;
  const v = cfg.get(healthDay(s, showDay));
  const f = cfg.fmt || ((x) => fmt(x));
  const recent = cfg.spark ? dateRange(addDays(t, -29), t).map((d) => cfg.get(healthDay(s, d)) ?? null) : null;
  const sub = v == null ? 'Add in the morning check-in' : showDay === t ? 'Today' : 'Yesterday';
  const water = k === 'water';
  const glass = tr.glass || 8;
  const row = html`<button class="arow" onClick=${() => go(`/dash/metric?k=${k === 'watch' ? 'watchKcal' : k}`)}>
    <span class="l">${cfg.title}<small>${sub}</small></span>
    <span class="v">${v == null ? '—' : f(v)}${v != null && cfg.unit && html`<span> ${cfg.unit}</span>`}</span>
    ${water ? html`<span></span>` : recent ? html`<${MiniLine} values=${recent} />` : html`<${MiniWeek} days=${days} values=${vals} target=${cfg.target} />`}
  </button>`;
  if (!water) return row;
  return html`<div class="arow-wrap">${row}
    <button class="arow-btn" aria-label=${`Add ${glass} ounces of water`} onClick=${() => { haptic(); update((st) => addWater(st, glass)); toast(`+${glass} oz water`); }}><${Icon} name="plus" />${glass} oz</button>
  </div>`;
}

function StrengthRow() {
  return html`<button class="row-card" onClick=${() => go('/progress?tab=performance')}>
    <div class="grow"><div class="rt">Strength trend</div><div class="rs">Estimated one-rep max for every lift you repeat</div></div>
    <span class="chev"><${Icon} name="right" /></span>
  </button>`;
}

// ---- The screen ----
function Section({ s, sec, m }) {
  const t = today();
  const offs = dashLayout(s).off;
  const show = (id) => !offs[id];
  const tr = tracking(s);
  const cards = [];
  const add = (id, node) => { if (show(id) && node) cards.push(node); };
  let head = sec.title;
  let meta = null;
  let wrap = 'tiles';
  switch (sec.id) {
    case 'week': {
      const ws = weekStart(t);
      meta = html`<span class="meta">${weekRange(ws, addDays(ws, 6))}</span>`;
      wrap = null;
      add('week', html`<${WeeklyNutrition} s=${s} />`);
      break;
    }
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
      head = 'Today';
      meta = html`<button class="link-btn" onClick=${() => go('/dash/nutrition')}>Details</button>`;
      wrap = 'card nrows';
      if (!hideKcal(s)) add('kcal', html`<${MacroRow} s=${s} k="kcal" />`);
      add('protein', html`<${MacroRow} s=${s} k="protein" />`);
      add('fat', html`<${MacroRow} s=${s} k="fat" />`);
      add('carbs', html`<${MacroRow} s=${s} k="carbs" />`);
      add('micros', html`<${MicrosRow} />`);
      break;
    case 'general':
      wrap = 'card arows';
      if (tr.steps) add('steps', html`<${MetricRow} s=${s} k="steps" />`);
      if (on(s, 'watchKcal')) add('watch', html`<${MetricRow} s=${s} k="watch" />`);
      if (tr.water) add('water', html`<${MetricRow} s=${s} k="water" />`);
      if (tr.sleep) add('sleep', html`<${MetricRow} s=${s} k="sleep" />`);
      if (on(s, 'rhr')) add('rhr', html`<${MetricRow} s=${s} k="rhr" />`);
      if (on(s, 'hrv')) add('hrv', html`<${MetricRow} s=${s} k="hrv" />`);
      break;
    case 'training': wrap = 'tiles rows'; add('upnext', html`<${UpNext} s=${s} />`); add('strength', html`<${StrengthRow} />`); break;
    case 'motivation':
      wrap = 'tiles rows';
      add('coach', html`<${CoachCard} s=${s} />`);
      add('quests', html`<${QuestsCard} s=${s} m=${m} />`);
      add('streaks', html`<${StreaksCard} m=${m} />`);
      add('ghost', html`<${GhostCard} s=${s} />`);
      break;
    default:
  }
  if (!cards.length) return null;
  return html`<section class="dsec" aria-label=${head}>
    <div class="sec-head"><h2>${head}</h2>${meta}</div>
    ${wrap ? html`<div class=${wrap}>${cards}</div>` : cards}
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
  return html`<div class="screen dash">
    <${PageHead} over=${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} title="Dashboard"
      right=${html`<${RoundBtn} icon="sliders" label="Customize dashboard" onClick=${() => go('/dash/customize')} /><${ProfileButton} />`} />
    <div class="dash-top">
      <${InstallBanner} s=${s} />
      ${due && html`<button class="card due-card rise" onClick=${() => go('/strategy/checkin')}>
        <span class="due-ic" aria-hidden="true"></span>
        <div class="grow"><div class="due-t">Weekly check-in ready</div><div class="due-s">Review last week and see if your targets should change.</div></div>
        <${Icon} name="right" /></button>`}
      ${unseen && html`<${CheckInNotice} ci=${unseen} />`}
      <${MorningCheckIn} s=${s} t=${t} />
      <${RecoveryCard} s=${s} t=${t} />
    </div>
    ${order.map((id) => html`<${Section} key=${id} s=${s} sec=${DASH.find((x) => x.id === id)} m=${m} />`)}
    <div class="dash-foot"><${Reminder} s=${s} t=${t} /></div>
    ${!due && s.program && !s.settings.pauseCoaching && html`<p class="footnote center">Next check-in ${fmtDate(nextCheckIn(s))}</p>`}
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
    <${Header} backTo="/dash" title="Customize dashboard" sub="Move sections up or down and choose which cards to show. Hidden cards keep collecting data."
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

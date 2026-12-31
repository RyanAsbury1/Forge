import {
  html, useState, today, fmt, fmtDate, fmtShort, fmtCompact, uid, addDays, dateRange, mean, cls,
} from '../lib.js';
import { update, useStore, savePhoto, deletePhoto } from '../store.js';
import { trendSeries, expenditureSeries, entryTotals, dayIncluded } from '../nutrition/algo.js';
import { getExercise, MUSCLES } from '../training/library.js';
import { allSessions } from '../training/engine.js';
import {
  TopBar, Seg, Sheet, Field, NumInput, Chips, Empty, Icon, Glyph, Sparkline, PhotoImg, resizeImage, parseRoute, go, toast,
} from './components.js';
import { motivation } from '../motivation.js';
import {
  on, series, datedSeries, avgOf, tracking, fmtH,
} from '../health.js';
import { openSheet } from './checkin.js';

function Delta({ v, unit = '', dp = 1, goodWhen }) {
  if (v == null) return null;
  const good = goodWhen == null ? null : goodWhen === 'down' ? v < 0 : v > 0;
  return html`<span class="delta" style=${good == null ? '' : good ? 'color:var(--good-text)' : 'color:var(--bad)'}>
    <${Icon} name=${v >= 0 ? 'up' : 'down'} />${fmt(Math.abs(v), dp)}${unit}</span>`;
}

// One "Key Metrics" row: label, latest value, and the change with an arrow colored by whether it's good.
function MetricRow({ label, value, delta, dp = 1, unit = '', lowerBetter, onClick }) {
  const flat = delta == null || Math.abs(delta) < 10 ** -dp / 2;
  const good = flat ? null : lowerBetter ? delta < 0 : delta > 0;
  return html`<button class="metric-row" onClick=${onClick} disabled=${!onClick}>
    <span class="ml">${label}</span><span class="mv">${value}</span>
    <span class=${cls('md', flat ? 'flat' : good ? 'good' : 'bad')}>${delta == null ? '' : flat ? '–' : html`<${Icon} name=${delta < 0 ? 'down' : 'up'} />${fmt(Math.abs(delta), dp)}${unit}`}</span>
  </button>`;
}
import { TimeChart, RangePicker, inRange } from './charts.js';
import { ExerciseInfoSheet, exerciseHistory } from './exercise.js';

const BLUE = 'var(--series-1)';
const LIGHT = 'var(--text-2)';
const GRAY = 'var(--text-3)';

export const MEASURES = [
  ['waist', 'Waist', 'in'], ['chest', 'Chest', 'in'], ['hips', 'Hips', 'in'], ['arm', 'Arm (flexed)', 'in'],
  ['thigh', 'Thigh', 'in'], ['calf', 'Calf', 'in'], ['neck', 'Neck', 'in'], ['bf', 'Body fat', '%'],
];

function MeasureSheet({ onClose }) {
  const s = useStore();
  const last = s.measurements[s.measurements.length - 1]?.values || {};
  const [date, setDate] = useState(today());
  const [v, setV] = useState({});
  const save = () => {
    const values = Object.fromEntries(Object.entries(v).filter(([, x]) => x != null));
    if (!Object.keys(values).length) { toast('Enter at least one measurement'); return; }
    update((st) => {
      const existing = st.measurements.find((m) => m.date === date);
      if (existing) Object.assign(existing.values, values);
      else st.measurements.push({ id: uid(), date, values });
      st.measurements.sort((a, b) => (a.date < b.date ? -1 : 1));
    });
    onClose();
  };
  return html`<${Sheet} open onClose=${onClose} title="Add measurements">
    <${Field} label="Date"><input class="input" type="date" value=${date} max=${today()} onChange=${(e) => setDate(e.target.value)} /></${Field}>
    <p class="tiny muted">Measure relaxed (except arm), same time of day, tape snug but not tight.</p>
    <div class="grid2">${MEASURES.map(([k, label, unit]) => html`<${Field} label=${label}>
      <${NumInput} value=${v[k]} onChange=${(x) => setV({ ...v, [k]: x })} suffix=${unit} placeholder=${last[k] != null ? String(last[k]) : ''} /></${Field}>`)}</div>
    <button class="btn primary block" onClick=${save}>Save</button>
  </${Sheet}>`;
}

// Change in a dated series over the last `days` (latest minus the latest value on or before the start).
function changeOver(xs, days) {
  if (!xs.length) return null;
  const last = xs[xs.length - 1];
  const from = addDays(last.date, -days);
  const base = [...xs].reverse().find((x) => x.date <= from) || (xs.length > 1 ? xs[0] : null);
  return base && base !== last ? last.v - base.v : null;
}

function WeightTab() {
  const s = useStore();
  const [range, setRange] = useState('30');
  const tr = trendSeries(s.weights);
  const pts = inRange(tr.map((p) => ({ ...p, d: p.date })), range, today());
  const first = pts.find((p) => p.trend != null);
  const last = pts[pts.length - 1];
  const change = first && last ? last.trend - first.trend : null;
  const weekAgo = tr.length > 7 ? tr[tr.length - 8].trend : null;
  const perWeek = last?.trend != null && weekAgo != null ? last.trend - weekAgo : null;
  const bf = datedSeries(s, 'bodyFat');
  const vo2 = datedSeries(s, 'vo2');
  const t = today();
  const rhrNow = avgOf(s, 'rhr', addDays(t, -6), t);
  const rhrPrev = avgOf(s, 'rhr', addDays(t, -13), addDays(t, -7));
  const goalDir = s.goal.type === 'lose' ? 'down' : s.goal.type === 'gain' ? 'up' : null;
  return html`<div>
    <div class="row between" style="align-items:flex-end;margin:2px 2px 8px">
      <div><div class="muted small">Trend weight</div><div class="big-num" style="margin-top:4px">${fmt(last?.trend, 1)}<span class="unit">lb</span></div></div>
      <div class="right"><${Delta} v=${change} unit=" lb" goodWhen=${goalDir} /><div class="tiny muted mt4">${RANGES_LABEL[range]}</div></div>
    </div>
    <${TimeChart} unit=" lb" yFmt=${(x) => fmt(x, 1)} height=${210} series=${[
      { key: 't', label: 'Trend', color: BLUE, area: true, points: pts.map((p) => ({ d: p.date, v: p.trend })) },
      { key: 'w', label: 'Scale weight', color: GRAY, type: 'dots', points: pts.map((p) => ({ d: p.date, v: p.weight })) },
    ]} />
    <${RangePicker} value=${range} onChange=${setRange} />
    <div class="row between" style="margin:22px 2px 10px"><h2 class="sec-title">Key Metrics</h2>
      <button class="btn small" onClick=${() => openSheet('weight')}><${Icon} name="plus" />Weigh in</button></div>
    <${MetricRow} label="Weekly change" value=${perWeek == null ? '–' : `${perWeek >= 0 ? '+' : '−'}${fmt(Math.abs(perWeek), 2)} lb`} />
    ${on(s, 'bodyFat') && html`<${MetricRow} label="Body fat" value=${bf.length ? `${fmt(bf[bf.length - 1].v, 1)}%` : '–'} delta=${changeOver(bf, 30)} unit="%" lowerBetter onClick=${() => openSheet('checkin')} />`}
    ${on(s, 'vo2') && html`<${MetricRow} label="VO₂ Max" value=${vo2.length ? fmt(vo2[vo2.length - 1].v, 1) : '–'} delta=${changeOver(vo2, 30)} onClick=${() => openSheet('checkin')} />`}
    ${on(s, 'rhr') && html`<${MetricRow} label="Resting HR" value=${rhrNow == null ? '–' : `${Math.round(rhrNow)} bpm`} delta=${rhrNow != null && rhrPrev != null ? rhrNow - rhrPrev : null} dp=${0} lowerBetter onClick=${() => openSheet('checkin')} />`}
    <p class="footnote">The trend smooths out water and food swings, so judge progress by it, not by single weigh-ins. Body fat and VO₂ max compare with 30 days ago; resting HR with last week.</p>
  </div>`;
}
const RANGES_LABEL = { 7: 'past week', 30: 'past month', 90: 'past 3 months', 180: 'past 6 months', 365: 'past year' };

function BodyComp() {
  const s = useStore();
  const [range, setRange] = useState('90');
  const [measureOpen, setMeasureOpen] = useState(false);
  const [measure, setMeasure] = useState('waist');
  const bf = datedSeries(s, 'bodyFat');
  const tr = trendSeries(s.weights);
  const trendAt = (d) => [...tr].reverse().find((p) => p.date <= d && p.trend != null)?.trend;
  const lean = bf.map((x) => { const w = trendAt(x.date); return w ? { d: x.date, v: Math.round(w * (1 - x.v / 100) * 10) / 10 } : null; }).filter(Boolean);
  const mPts = s.measurements.filter((m) => m.values[measure] != null).map((m) => ({ d: m.date, v: m.values[measure] }));
  const end = today();
  return html`<div>
    ${on(s, 'bodyFat') || bf.length ? html`<div class="card rise">
      <div class="card-title"><h3>Body fat</h3><button class="btn small" onClick=${() => openSheet('checkin')}><${Icon} name="plus" />Log</button></div>
      ${bf.length ? html`<div class="grid2 mb12">
          <div><div class="mid-num">${fmt(bf[bf.length - 1].v, 1)}<span class="unit">%</span></div><div class="tiny muted">Latest</div></div>
          <div><div class="mid-num">${lean.length ? fmt(lean[lean.length - 1].v, 1) : '–'}<span class="unit">lb</span></div><div class="tiny muted">Lean mass (trend × lean %)</div></div>
        </div>
        <${RangePicker} value=${range} onChange=${setRange} />
        <div class="mt12"><${TimeChart} unit="%" yFmt=${(x) => fmt(x, 1)} height=${150} series=${[{ key: 'bf', label: 'Body fat', color: 'var(--series-1)', area: true, points: inRange(bf.map((x) => ({ d: x.date, v: x.v })), range, end) }]} /></div>
        ${lean.length > 1 && html`<${TimeChart} unit=" lb" yFmt=${(x) => fmt(x, 1)} height=${130} series=${[{ key: 'lean', label: 'Lean mass', color: 'var(--series-1)', area: true, points: inRange(lean, range, end) }]} />`}`
        : html`<${Empty} icon="target">Log body fat from a smart scale or DEXA in Morning Check-In to see body fat and lean mass here.</${Empty}>`}
    </div>` : ''}
    <div class="card rise">
      <div class="card-title"><h3>Measurements</h3><button class="btn small" onClick=${() => setMeasureOpen(true)}><${Icon} name="plus" />Add</button></div>
      <div class="mb12"><${Chips} scroll small options=${MEASURES.map(([k, l]) => [k, l])} value=${measure} onChange=${(v) => v && setMeasure(v)} /></div>
      ${mPts.length ? html`<${TimeChart} height=${150} series=${[{ key: measure, label: MEASURES.find((m) => m[0] === measure)[1], color: BLUE, area: true, points: mPts }]}
        yFmt=${(x) => fmt(x, 1)} />` : html`<${Empty} icon="sliders">No ${MEASURES.find((m) => m[0] === measure)[1].toLowerCase()} entries yet.</${Empty}>`}
    </div>
    <h2 class="sec-title" style="margin:22px 2px 12px">Progress Photos</h2>
    <${Photos} />
    ${measureOpen && html`<${MeasureSheet} onClose=${() => setMeasureOpen(false)} />`}
  </div>`;
}

function Nutrition() {
  const s = useStore();
  const [range, setRange] = useState('90');
  const exp = expenditureSeries(s);
  const end = addDays(today(), -1);
  const ePts = inRange(exp.series.map((x) => ({ d: x.date, v: Math.round(x.tdee) })), range, end);
  const start = ePts[0]?.d || addDays(end, -30);
  const days = start <= end ? dateRange(start, end) : [];
  const targetAt = (d) => {
    const ci = [...s.checkIns].reverse().find((c) => c.date <= d);
    return ci?.targets?.kcal ?? null;
  };
  const intake = days.map((d) => ({ d, v: dayIncluded(s, d) ? Math.round(entryTotals(s.foodLog[d]).kcal) : null }));
  const targets = days.map((d) => ({ d, v: targetAt(d) }));
  const last7 = dateRange(addDays(end, -6), end).filter((d) => dayIncluded(s, d));
  const avg = (k) => mean(last7.map((d) => entryTotals(s.foodLog[d])[k]));
  return html`<div>
    <div class="card rise">
      <div class="card-title"><h3>Expenditure</h3><span class="tag">Learned from your logs</span></div>
      <div class="hero-stat">
        <div class="big-num">${fmt(exp.current)}<span class="unit">cal/day</span></div>
        <div class="right tiny muted">Started at<br/><b class="num" style="color:var(--text)">${fmt(exp.prior)}</b></div>
      </div>
      <${RangePicker} value=${range} onChange=${setRange} />
      <div class="mt16"><${TimeChart} unit=" cal" series=${[{ key: 'e', label: 'Expenditure', color: 'var(--series-1)', area: true, points: ePts }]} /></div>
    </div>
    <div class="card rise">
      <div class="card-title"><h3>Intake vs target</h3></div>
      <div class="stat-row mb16" style="grid-template-columns:repeat(3,1fr)">
        <div><div class="sv">${fmt(avg('kcal'))}</div><div class="sk">7-day cal</div></div>
        <div><div class="sv">${fmt(avg('protein'))}<span class="faint" style="font-size:12px"> g</span></div><div class="sk">Protein</div></div>
        <div><div class="sv">${last7.length}<span class="faint" style="font-size:12px">/7</span></div><div class="sk">Days logged</div></div>
      </div>
      <${TimeChart} zero unit=" cal" series=${[
        { key: 'i', label: 'Intake (complete days)', color: BLUE, type: 'bars', points: intake },
        { key: 't', label: 'Target', color: LIGHT, dashed: true, points: targets },
      ]} />
    </div>
    <div class="section-label">Check-ins</div>
    <div class="list">${[...s.checkIns].reverse().slice(0, 20).map((c) => html`<div class="list-item has-icon">
      <span class="li-icon" style="background:var(--surface-3);color:var(--accent-2)"><${Icon} name="calendar" /></span>
      <div class="grow" style="min-width:0"><div style="font-weight:600">${fmtDate(c.date)}${c.type === 'start' ? ' · Start' : c.type === 'manual' ? ' · Manual' : ''}</div>
        <div class="tiny muted mt4">Expenditure ${fmt(c.expenditure)}${c.weeklyChange != null ? ` · trend ${c.weeklyChange >= 0 ? '+' : ''}${fmt(c.weeklyChange, 1)} lb/wk` : ''}${c.avgIntake != null ? ` · ate ${fmt(c.avgIntake)}/day` : ''}</div></div>
      <div class="num" style="text-align:right"><b>${fmt(c.targets.kcal)}</b><div class="tiny muted">P${c.targets.protein} C${c.targets.carbs} F${c.targets.fat}</div></div>
    </div>`)}</div>
  </div>`;
}

function Strength() {
  const s = useStore();
  const [info, setInfo] = useState(null);
  const [all, setAll] = useState(false);
  const ids = [...new Set(allSessions(s).filter((x) => x.status === 'done').flatMap((x) => x.exercises.map((e) => e.exerciseId)))];
  const rows = ids.map((id) => {
    const h = exerciseHistory(s, id).filter((x) => !x.isDeload);
    if (!h.length) return null;
    const firstBest = h[0].best;
    const lastBest = h[h.length - 1].best;
    return { id, ex: getExercise(s, id), n: h.length, last: lastBest, change: lastBest - firstBest, date: h[h.length - 1].date, hist: h.map((x) => x.best) };
  }).filter((r) => r && r.ex).sort((a, b) => (a.date < b.date ? 1 : -1));
  const m = motivation(s);
  return html`<div>
    <div class="grid3 mb12 rise">
      <div class="card center" style="padding:14px 6px;margin:0"><div class="mid-num">${fmt(m.totals.workouts)}</div><div class="tiny muted">Workouts</div></div>
      <div class="card center" style="padding:14px 6px;margin:0"><div class="mid-num" style="color:var(--gold)">${fmt(m.totals.prs)}</div><div class="tiny muted">Records</div></div>
      <div class="card center" style="padding:14px 6px;margin:0"><div class="mid-num">${fmtCompact(m.totals.volume)}</div><div class="tiny muted">lb lifted</div></div>
    </div>
    <h2 class="sec-title" style="margin:20px 2px 6px">Strength</h2>
    ${!rows.length ? html`<${Empty} icon="trophy">Finish a workout to see strength trends here.</${Empty}>` : html`
    <p class="small muted mb12">Estimated 1-rep max from your best set each session, adjusted for reps in reserve. Tap a lift for its chart and history.</p>`}
    <div class="list">${rows.slice(0, all ? rows.length : 6).map((r) => html`<button class="list-item" onClick=${() => setInfo(r.id)}>
      <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:600">${r.ex.name}</div><div class="tiny muted mt4">${MUSCLES[r.ex.muscle].label} · ${r.n} sessions · ${fmtShort(r.date)}</div></div>
      <div style="width:64px"><${Sparkline} values=${r.hist} height=${28} color=${r.change > 0 ? 'var(--good)' : 'var(--series-1)'} /></div>
      <div style="text-align:right;min-width:52px"><b class="num">${fmt(r.last)}</b><div class=${`tiny num ${r.change > 0 ? 'good' : 'muted'}`}>${r.change >= 0 ? '+' : ''}${fmt(r.change)}</div></div>
    </button>`)}</div>
    ${rows.length > 6 && html`<button class="view-all" onClick=${() => setAll(!all)}>${all ? 'Show fewer' : `Show all ${rows.length} lifts`}</button>`}
    <${HealthMetrics} />
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
  </div>`;
}

// Health: 7-day averages against the week before, each with a chart on tap.
function HealthMetrics() {
  const s = useStore();
  const [open, setOpen] = useState(null);
  const [range, setRange] = useState('30');
  const t = today();
  const tr = tracking(s);
  const wk = (key) => [avgOf(s, key, addDays(t, -6), t), avgOf(s, key, addDays(t, -13), addDays(t, -7))];
  const cardioMin = (from, to) => (s.health?.cardio || []).filter((c) => c.date >= from && c.date <= to).reduce((a, c) => a + (c.minutes || 0), 0);
  const rows = [];
  if (tr.steps || series(s, 'steps', addDays(t, -30)).length) { const [a, b] = wk('steps'); rows.push(['steps', 'Steps', a == null ? '–' : fmt(a), a != null && b != null ? a - b : null, 0, false, null]); }
  if (tr.sleep || series(s, 'sleep', addDays(t, -30)).length) { const [a, b] = wk('sleep'); rows.push(['sleep', 'Sleep', fmtH(a), a != null && b != null ? a - b : null, 1, false, null, ' h']); }
  if (on(s, 'rhr')) { const [a, b] = wk('rhr'); rows.push(['rhr', 'Resting HR', a == null ? '–' : `${Math.round(a)} bpm`, a != null && b != null ? a - b : null, 0, true, null]); }
  if (on(s, 'hrv')) { const [a, b] = wk('hrv'); rows.push(['hrv', 'HRV', a == null ? '–' : `${Math.round(a)} ms`, a != null && b != null ? a - b : null, 0, false, null]); }
  if (on(s, 'vo2')) { const xs = datedSeries(s, 'vo2'); rows.push(['vo2', 'VO₂ Max', xs.length ? fmt(xs[xs.length - 1].v, 1) : '–', changeOver(xs, 30), 1, false, null]); }
  if (on(s, 'cardio')) { const a = cardioMin(addDays(t, -6), t); const b = cardioMin(addDays(t, -13), addDays(t, -7)); rows.push(['cardio', 'Cardio this week', `${fmt(a)} min`, a - b, 0, false, null]); }
  if (!rows.length) return null;
  const pointsFor = (key) => {
    if (key === 'vo2') return datedSeries(s, 'vo2').map((x) => ({ d: x.date, v: x.v }));
    if (key === 'cardio') {
      const by = {};
      for (const c of s.health?.cardio || []) by[c.date] = (by[c.date] || 0) + (c.minutes || 0);
      return Object.entries(by).map(([d, v]) => ({ d, v })).sort((a, b) => (a.d < b.d ? -1 : 1));
    }
    return series(s, key, '0000-00-00').map((x) => ({ d: x.date, v: x.v }));
  };
  return html`<div>
    <div class="row between" style="margin:22px 2px 6px"><h2 class="sec-title">Health</h2>
      <button class="btn small" onClick=${() => openSheet('checkin')}><${Icon} name="plus" />Check-In</button></div>
    <p class="small muted mb12">Last 7 days against the 7 before. Tap a row for its chart.</p>
    ${rows.map(([key, label, value, delta, dp, lowerBetter, color, unit]) => html`
      <${MetricRow} label=${label} value=${value} delta=${delta} dp=${dp} unit=${unit || ''} lowerBetter=${lowerBetter} onClick=${() => setOpen(open === key ? null : key)} />
      ${open === key && html`<div class="card" style="margin-top:-2px">
        <${TimeChart} height=${150} zero=${key === 'steps' || key === 'cardio'} yFmt=${(x) => (key === 'sleep' ? fmt(x, 1) : fmt(x))}
          series=${[{ key, label, color: 'var(--series-1)', area: key !== 'cardio', type: key === 'cardio' ? 'bars' : undefined, points: inRange(pointsFor(key), range, t) }]} />
        <${RangePicker} value=${range} onChange=${setRange} />
        ${key === 'cardio' && html`<button class="btn small mt12" onClick=${() => openSheet('cardio')}><${Icon} name="plus" />Log cardio</button>`}
      </div>`}`)}
  </div>`;
}

// ---- Photos ----
function Photos() {
  const s = useStore();
  const [pose, setPose] = useState('front');
  const [view, setView] = useState(null);
  const [compare, setCompare] = useState([]);
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const blob = await resizeImage(file);
      const id = uid();
      await savePhoto(id, blob);
      update((st) => { st.photos.push({ id, date: today(), pose }); });
      toast('Photo saved on this phone');
    } catch { toast('Could not read that photo'); }
    setBusy(false);
  };
  const photos = [...s.photos].sort((a, b) => (a.date < b.date ? 1 : -1));
  const toggleCompare = (id) => setCompare(compare.includes(id) ? compare.filter((x) => x !== id) : [...compare, id].slice(-2));
  return html`<div>
    <div class="card rise">
      <div class="row"><span class="fi" style="width:28px;height:28px"><${Glyph} name="camera" color="#9c88ff" /></span><h3>Add a progress photo</h3></div>
      <div class="mt16"><${Seg} small options=${[['front', 'Front'], ['side', 'Side'], ['back', 'Back']]} value=${pose} onChange=${setPose} /></div>
      <label class="btn primary block mt12"><${Icon} name="camera" />${busy ? 'Saving…' : 'Take or choose photo'}
        <input type="file" accept="image/*" style="display:none" onChange=${add} /></label>
      <p class="tiny muted mt8">Same spot, lighting and time of day each time. Photos stay in this app on your phone (include them in backups from Settings → Backup & Restore).</p>
    </div>
    ${compare.length === 2 && html`<div class="card"><div class="card-title"><h3>Compare</h3><button class="btn small" onClick=${() => setCompare([])}>Clear</button></div>
      <div class="grid2">${compare.map((id) => {
        const p = s.photos.find((x) => x.id === id);
        return html`<div><${PhotoImg} id=${id} style="width:100%;border-radius:14px" /><div class="small muted center">${p ? fmtShort(p.date) : ''}</div></div>`;
      })}</div></div>`}
    ${photos.length ? html`<p class="tiny muted">Tap a photo to view it. Mark two with Compare to see them side by side.</p>
      <div class="photo-grid">${photos.map((p) => html`<button onClick=${() => setView(p)} aria-label=${`Photo ${p.date} ${p.pose}`}
        style=${compare.includes(p.id) ? 'outline:3px solid var(--accent);outline-offset:-3px' : ''}>
        <${PhotoImg} id=${p.id} /><span class="cap">${fmtShort(p.date)} · ${p.pose}</span></button>`)}</div>`
      : html`<${Empty} icon="camera">No photos yet. One every 2–4 weeks shows changes the scale misses.</${Empty}>`}
    ${view && html`<${Sheet} open onClose=${() => setView(null)} title=${`${fmtDate(view.date)} · ${view.pose}`}>
      <${PhotoImg} id=${view.id} style="width:100%;border-radius:18px" />
      <div class="row mt12">
        <button class="btn grow" onClick=${() => { toggleCompare(view.id); setView(null); }}>${compare.includes(view.id) ? 'Remove from compare' : 'Compare'}</button>
        <button class="btn danger" onClick=${async () => {
          if (!confirm('Delete this photo permanently?')) return;
          await deletePhoto(view.id);
          update((st) => { st.photos = st.photos.filter((x) => x.id !== view.id); });
          setView(null);
        }}>Delete</button>
      </div>
    </${Sheet}>`}
  </div>`;
}

export function Progress() {
  const { params } = parseRoute();
  const map = { photos: 'body', strength: 'performance' };
  const tab = map[params.tab] || params.tab || 'weight';
  return html`<div class="screen">
    <${TopBar} title="Progress" />
    <div class="seg soft" role="tablist" style="margin-bottom:16px">
      ${[['weight', 'Weight'], ['body', 'Body Comp'], ['performance', 'Performance'], ['nutrition', 'Nutrition']].map(([k, l]) => html`<button role="tab"
        aria-selected=${tab === k} class=${tab === k ? 'on' : ''} style="font-size:14px;padding:8px 2px" onClick=${() => go(`/progress?tab=${k}`)}>${l}</button>`)}
    </div>
    ${tab === 'weight' && html`<${WeightTab} />`}
    ${tab === 'body' && html`<${BodyComp} />`}
    ${tab === 'performance' && html`<${Strength} />`}
    ${tab === 'nutrition' && html`<${Nutrition} />`}
  </div>`;
}

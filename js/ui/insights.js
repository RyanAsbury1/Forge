// Detail screens behind the Dashboard cards: weight trend, expenditure, goal progress, habits,
// daily metrics (steps, watch calories, sleep…), body fat and the nutrition overview.
import {
  html, useState, today, addDays, fmt, fmtDate, fmtShort, parseYmd, cls, dateRange, mean, diffDays,
} from '../lib.js';
import { update, useStore } from '../store.js';
import {
  trendModel, expenditureModel, weightRate, energyDensity, dataQuality, goalEta, CONFIDENCE, GOALS, entryTotals,
  targetsOn, dayInfo, refRmr, watchKcal, activityState, latestBodyFat, weeklyLb,
} from '../nutrition/algo.js';
import { addNutrients, MICROS } from '../nutrition/foods.js';
import {
  healthDay, tracking, datedSeries, setDated, fmtH, on,
} from '../health.js';
import { weekStart, monthKey, prevMonth } from '../motivation.js';
import {
  Header, Icon, Glyph, Seg, Sheet, Field, NumInput, go, toast, parseRoute,
} from './components.js';
import { TimeChart, RangePicker, inRange } from './charts.js';
import { openSheet } from './checkin.js';
import { hideKcal } from './dashboard.js';

const signed = (v, dp = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), dp)}`;
const LABEL = { 7: 'Past week', 30: 'Past month', 90: 'Past 3 months', 180: 'Past 6 months', 365: 'Past year', all: 'All time' };

function Stat({ label, value, sub }) {
  return html`<div class="stat"><div class="sl">${label}</div><div class="sv num">${value}</div>${sub && html`<div class="ss">${sub}</div>`}</div>`;
}
function InfoRow({ label, value, sub, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return html`<${Tag} class="info-row" onClick=${onClick}>
    <div class="grow"><div class="il">${label}</div>${sub && html`<div class="is">${sub}</div>`}</div>
    <div class="iv num">${value}</div>${onClick && html`<${Icon} name="right" />`}
  </${Tag}>`;
}
function Explainer({ title, children }) {
  const [open, setOpen] = useState(false);
  return html`<div class="card explain">
    <button class="row between" style="width:100%;background:none;border:0;color:inherit;padding:0" onClick=${() => setOpen(!open)} aria-expanded=${open}>
      <span class="row" style="gap:8px"><${Glyph} name="bulb" color="#f2c224" /><b>${title}</b></span><${Icon} name=${open ? 'collapse' : 'chevdown'} /></button>
    ${open && html`<div class="small muted mt12">${children}</div>`}
  </div>`;
}

// ---------- Weight trend ----------
export function WeightTrend() {
  const s = useStore();
  const { params } = parseRoute();
  const [range, setRange] = useState('90');
  const [view, setView] = useState(params.view === 'entries' ? 'entries' : 'chart');
  const t = today();
  const tr = trendModel(s);
  const pts = inRange(tr.map((p) => ({ ...p, d: p.date })), range, t);
  const first = pts[0];
  const last = pts[pts.length - 1];
  const avg = pts.length ? mean(pts.map((p) => p.trend)) : null;
  const diff = first && last ? last.trend - first.trend : null;
  const cur = tr[tr.length - 1];
  const change = (n) => {
    if (!cur || tr.length <= n) return null;
    return cur.trend - tr[tr.length - 1 - n].trend;
  };
  const rate = weightRate(s, 21) || weightRate(s, 14);
  const wkRate = rate ? rate.slope * 7 : null;
  const perLb = cur ? energyDensity(s, cur.trend).perLb : 3150;
  const g = s.goal;
  const months = {};
  for (const d of Object.keys(s.weights).sort().reverse()) (months[monthKey(d)] = months[monthKey(d)] || []).push(d);
  const trendAt = Object.fromEntries(tr.map((x) => [x.date, x]));
  return html`<div class="screen">
    <${Header} backTo="/dash" title="Weight trend" right=${html`<button class="icon-btn" aria-label="Add weigh-in" onClick=${() => openSheet('weight')}><${Icon} name="plus" /></button>`} />
    <${Seg} options=${[['chart', 'Trend'], ['entries', 'Scale entries']]} value=${view} onChange=${setView} />
    ${view === 'chart' && html`
      <div class="stat-row mt16">
        <${Stat} label="Average" value=${avg == null ? '—' : `${fmt(avg, 1)} lb`} sub=${LABEL[range]} />
        <${Stat} label="Change" value=${diff == null ? '—' : `${signed(diff)} lb`} sub=${first ? `since ${fmtShort(first.d)}` : ''} />
      </div>
      <div class="card">
        <${TimeChart} unit=" lb" yFmt=${(x) => fmt(x, 1)} height=${220} series=${[
          { key: 't', label: 'Trend weight', color: 'var(--series-1)', area: true, points: pts.map((p) => ({ d: p.d, v: p.trend })) },
          { key: 'w', label: 'Scale weight', color: 'var(--text-3)', type: 'dots', points: pts.map((p) => ({ d: p.d, v: p.weight, hollow: p.outlier })) },
        ]} />
        <${RangePicker} value=${range} onChange=${setRange} all />
      </div>
      <h2 class="dsec-title">Changes</h2>
      <div class="card list-card">
        ${[[3, '3 days'], [7, '7 days'], [14, '14 days'], [30, '30 days'], [90, '90 days']].map(([n, l]) => {
          const c = change(n);
          return html`<${InfoRow} label=${l} value=${c == null ? '—' : `${signed(c)} lb`} />`;
        })}
      </div>
      <h2 class="dsec-title">Insights</h2>
      <div class="card list-card">
        <${InfoRow} label="Trend weight" value=${cur ? `${fmt(cur.trend, 1)} lb` : '—'} sub=${cur ? `±${fmt(cur.sd * 1.28, 1)} lb (80% range)` : ''} />
        <${InfoRow} label="Weekly rate" value=${wkRate == null ? '—' : `${signed(wkRate, 2)} lb`} sub=${rate ? `From your weigh-ins over ${rate.days} days, ±${fmt(rate.se * 7 * 1.28, 2)} lb` : 'Needs 2 weeks of weigh-ins'} />
        ${wkRate != null && !hideKcal(s) && html`<${InfoRow} label=${wkRate < 0 ? 'Implied deficit' : 'Implied surplus'} value=${`${fmt(Math.abs((wkRate * perLb) / 7), 0)} cal/day`} sub=${`At about ${fmt(perLb, 0)} cal per lb for your body composition`} />`}
        ${wkRate != null && cur && html`<${InfoRow} label="In 30 days, if this continues" value=${`${fmt(cur.trend + wkRate * (30 / 7) * 0.7, 1)}–${fmt(cur.trend + wkRate * (30 / 7), 1)} lb`} />`}
        ${['lose', 'gain'].includes(g.type) && html`<${InfoRow} label="Goal rate" value=${`${signed(weeklyLb(g.type, g.ratePct, cur?.trend || 170), 2)} lb/wk`} onClick=${() => go('/strategy')} />`}
      </div>
      <${Explainer} title="Why a trend?">
        Scale weight moves a pound or more a day from water, salt, carbs and what's still in your gut. The trend line filters that out with a statistical model that expects real change to be slow. Odd weigh-ins (hollow dots) count for less, and days you tag as travel, illness or a big salty meal count for less still. Weigh in most mornings, after the bathroom and before eating, for the steadiest trend.
      </${Explainer}>`}
    ${view === 'entries' && html`<div class="mt16">
      ${!Object.keys(months).length && html`<div class="empty">No weigh-ins yet. Tap + to add one.</div>`}
      ${Object.entries(months).map(([mk, ds]) => html`<h2 class="dsec-title">${parseYmd(`${mk}-01`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h2>
        <div class="card list-card">${ds.map((d) => {
          const prev = Object.keys(s.weights).filter((x) => x < d).sort().pop();
          const dl = prev ? s.weights[d] - s.weights[prev] : null;
          return html`<button class="entry-row" onClick=${() => openSheet('weight', { date: d })}>
            <div class="grow"><div class="el">${fmtDate(d, { noRelative: true })}</div>
              <div class="es">${trendAt[d] ? `Trend ${fmt(trendAt[d].trend, 1)} lb` : ''}${trendAt[d]?.outlier ? ' · counted lightly' : ''}${(s.context?.[d] || []).length ? ` · ${s.context[d].join(', ')}` : ''}</div></div>
            <div class="ev num">${fmt(s.weights[d], 1)} lb${dl != null && html`<small class=${dl < 0 ? 'down' : dl > 0 ? 'up' : ''}>${signed(dl)}</small>`}</div>
          </button>`;
        })}</div>`)}
    </div>`}
  </div>`;
}

// ---------- Expenditure ----------
export function Expenditure() {
  const s = useStore();
  const [range, setRange] = useState('90');
  const t = today();
  const m = expenditureModel(s);
  const c = m.current;
  const q = dataQuality(s);
  const pts = inRange(m.series.map((x) => ({ ...x, d: x.date })), range, t);
  const avg = pts.length ? mean(pts.map((p) => p.tdee)) : null;
  const diff = pts.length > 1 ? pts[pts.length - 1].tdee - pts[0].tdee : null;
  const watch = pts.map((p) => ({ d: p.d, v: watchKcal(healthDay(s, p.d)) }));
  const hasWatch = watch.some((x) => x.v != null);
  const intake = pts.map((p) => {
    const i = dayInfo(s, p.d, refRmr(s));
    return { d: p.d, v: i.status === 'complete' || i.status === 'fasted' ? i.kcal : null };
  });
  const wAvg = mean(watch.slice(-28).map((x) => x.v).filter((v) => v != null));
  const eAvg = mean(pts.slice(-28).map((p) => p.tdee));
  const act = activityState(s);
  const hidden = hideKcal(s);
  const tone = { insufficient: 'warn', developing: 'info', established: 'good' }[c.state];
  return html`<div class="screen">
    <${Header} backTo="/dash" title="Expenditure" />
    ${hidden ? html`<div class="notice small">Calorie numbers are hidden (Settings → Strategy). Forge still estimates your expenditure in the background.</div>` : html`
    <div class="exp-hero card">
      <div class="tiny muted">Current estimate</div>
      <div class="big-num mt4">${fmt(c.display)}<span class="unit">cal/day</span></div>
      <div class="small muted mt4">Likely between ${fmt(c.displayLo)} and ${fmt(c.displayHi)}</div>
      <span class=${cls('conf-pill', tone)}>${CONFIDENCE[c.state].label}</span>
      <p class="small muted mt8" style="margin-bottom:0">${CONFIDENCE[c.state].hint}</p>
    </div>
    <div class="stat-row">
      <${Stat} label="Average" value=${avg == null ? '—' : fmt(avg, 0)} sub=${LABEL[range]} />
      <${Stat} label="Change" value=${diff == null ? '—' : signed(diff, 0)} sub="over the range" />
    </div>
    <div class="card">
      <${TimeChart} unit=" cal" height=${220} series=${[
        { key: 'r', label: 'Likely range', color: 'var(--series-1)', type: 'band', points: pts.map((p) => ({ d: p.d, lo: p.lo, hi: p.hi })) },
        { key: 'e', label: 'Expenditure', color: 'var(--series-1)', points: pts.map((p) => ({ d: p.d, v: p.tdee })) },
        ...(hasWatch ? [{ key: 'w', label: 'Apple Watch', color: 'var(--info)', dashed: true, points: watch }] : []),
        { key: 'i', label: 'Intake', color: 'var(--text-3)', type: 'dots', points: intake },
      ]} />
      <${RangePicker} value=${range} onChange=${setRange} all />
    </div>`}
    <h2 class="dsec-title">Data behind it (last 28 days)</h2>
    <div class="card list-card">
      <${InfoRow} label="Complete food days" value=${`${q.logged} of ${q.days}`} sub=${q.partial || q.suspect ? `${q.partial} marked incomplete, ${q.suspect} look incomplete (left out)` : 'Unlogged days are left out, never counted as zero'} onClick=${() => go('/dash/habit?k=food')} />
      <${InfoRow} label="Weigh-ins" value=${`${q.weighed} of ${q.days}`} sub=${q.outliers ? `${q.outliers} unusual reading${q.outliers === 1 ? '' : 's'} counted lightly` : ''} onClick=${() => go('/dash/habit?k=weigh')} />
      ${q.disturbed > 0 && html`<${InfoRow} label="Tagged days" value=${String(q.disturbed)} sub="Travel, illness and similar days carry less weight" />`}
      ${c.activityAdj ? html`<${InfoRow} label="Activity this week" value=${`${signed(c.activityAdj, 0)} cal`} sub=${`Your ${c.activitySource === 'watch' ? 'watch calories are' : 'steps are'} ${c.activityAdj > 0 ? 'above' : 'below'} your usual, so today's estimate is nudged a little`} />` : null}
    </div>
    ${on(s, 'watchKcal') && html`<h2 class="dsec-title">Apple Watch comparison</h2>
      <div class="card">
        ${wAvg != null && eAvg != null ? html`<div class="stat-row" style="margin:0">
            <${Stat} label="Watch average" value=${fmt(wAvg, 0)} sub="active + resting" />
            <${Stat} label="Forge estimate" value=${fmt(eAvg, 0)} sub=${`${signed(((wAvg - eAvg) / eAvg) * 100, 0)}% difference`} />
          </div>
          ${act.watch.dev != null && html`<p class="small muted mt12" style="margin-bottom:0">This week your watch total is ${fmt(Math.abs(act.watch.dev), 0)} cal ${act.watch.dev >= 0 ? 'above' : 'below'} your 4-week normal.</p>`}`
          : html`<p class="small muted" style="margin:0">Add yesterday's Active and Resting Energy in the Morning Check-In to compare. </p>`}
        <p class="tiny muted mt12" style="margin-bottom:0">Wrist estimates are often 20–30% off and usually high, so Forge never adds them to your targets. It only uses changes from your own normal, for example a week with far more activity, as a small, capped nudge. Your food log and weight trend stay in charge.</p>
      </div>`}
    <${Explainer} title="How Forge estimates expenditure">
      It starts from a rough estimate based on your size, age and activity. Then every day it compares what you ate with how your trend weight changed: if you ate 2,300 a day and held steady, you burned about 2,300. The energy in a pound of change depends on your body fat, so Forge doesn't assume 3,500 calories per pound. The more complete days and weigh-ins it sees, the more it trusts your data over the starting guess, and the narrower the range gets.
    </${Explainer}>
  </div>`;
}

// ---------- Goal progress ----------
export function GoalProgress() {
  const s = useStore();
  const [basis, setBasis] = useState('trend');
  const g = s.goal;
  const tr = trendModel(s);
  const cur = tr[tr.length - 1];
  const start = g.startWeight || tr[0]?.trend;
  const from = g.startDate || tr[0]?.date || today();
  const sign = GOALS[g.type]?.sign || 0;
  const weeks = [];
  for (let d = weekStart(from); d <= today(); d = addDays(d, 7)) {
    const end = addDays(d, 6);
    const inWk = tr.filter((x) => x.date >= d && x.date <= end);
    if (!inWk.length) continue;
    const a = basis === 'trend' ? inWk[0].trend : inWk.find((x) => x.weight != null)?.weight;
    const b = basis === 'trend' ? inWk[inWk.length - 1].trend : [...inWk].reverse().find((x) => x.weight != null)?.weight;
    if (a == null || b == null) continue;
    weeks.push({ d, change: b - a });
  }
  const max = Math.max(0.5, ...weeks.map((w) => Math.abs(w.change)));
  const nowW = basis === 'trend' ? cur?.trend : s.weights[Object.keys(s.weights).sort().pop()];
  const eta = goalEta(s);
  return html`<div class="screen">
    <${Header} backTo="/dash" title="Goal progress" />
    <${Seg} options=${[['trend', 'Trend weight'], ['scale', 'Scale weight']]} value=${basis} onChange=${setBasis} />
    <div class="card mt16 goal-hero">
      <div class="gh-row">
        <div><div class="tiny muted">Start</div><div class="mid-num">${fmt(start, 1)}</div><div class="tiny muted">${fmtShort(from)}</div></div>
        <${Icon} name="arrow" />
        <div><div class="tiny muted">Now</div><div class="mid-num">${fmt(nowW, 1)}</div></div>
        <${Icon} name="arrow" />
        <div><div class="tiny muted">Goal</div><div class="mid-num">${g.goalWeight ? fmt(g.goalWeight, 0) : '—'}</div></div>
      </div>
      ${g.goalWeight && nowW && html`<p class="small muted mt12" style="margin-bottom:0">${fmt(Math.abs(nowW - start), 1)} lb ${nowW < start ? 'down' : 'up'} so far, ${fmt(Math.abs(g.goalWeight - nowW), 1)} lb to go.
        ${eta && !eta.reached ? ` At your planned rate, likely between ${fmtDate(eta.date, { noRelative: true })} and ${fmtDate(eta.dateLate, { noRelative: true })}.` : ''}${eta?.reached ? ' You\u2019ve reached your goal. Time to choose what\u2019s next in Strategy.' : ''}</p>`}
    </div>
    <h2 class="dsec-title">Week by week</h2>
    <div class="card">
      ${weeks.length ? html`<div class="wf" role="img" aria-label="Weekly weight change">
        ${weeks.map((w) => {
          const toward = sign === 0 ? Math.abs(w.change) < 0.3 : Math.sign(w.change) === sign;
          return html`<div class="wf-row"><span class="wf-d">${fmtShort(w.d)}</span>
            <div class="wf-bar"><i class=${toward ? 'to' : 'away'} style=${`width:${(Math.abs(w.change) / max) * 50}%;${w.change < 0 ? 'right:50%' : 'left:50%'}`}></i></div>
            <span class="wf-v num">${signed(w.change)}</span></div>`;
        })}
      </div>
      <div class="legend mt12"><span><i class="swatch" style="background:var(--good)"></i>Toward goal</span><span><i class="swatch" style="background:var(--text-3)"></i>Away from goal</span></div>`
        : html`<div class="empty small">Weekly changes appear after your first full week.</div>`}
    </div>
    <p class="footnote">Weeks that go the wrong way are normal, especially around travel, hard training and the menstrual cycle. What matters is the direction over a month or more.</p>
  </div>`;
}

// ---------- Habits ----------
export function Habit() {
  const s = useStore();
  const { params } = parseRoute();
  const kind = params.k === 'weigh' ? 'weigh' : 'food';
  const [ym, setYm] = useState(monthKey(today()));
  const t = today();
  const rr = refRmr(s);
  const state = (d) => {
    if (kind === 'weigh') return s.weights[d] != null ? 'on' : '';
    const st = dayInfo(s, d, rr).status;
    if (st === 'complete') return 'on';
    if (st === 'fasted') return 'fast';
    if (st === 'partial' || st === 'suspect' || (st === 'open' && (s.foodLog[d] || []).length)) return 'half';
    return '';
  };
  const first = parseYmd(`${ym}-01`);
  const lead = (first.getDay() + 6) % 7;
  const nDays = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: nDays }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
  const done = days.filter((d) => d <= t && ['on', 'fast'].includes(state(d))).length;
  const elapsed = days.filter((d) => d <= t).length;
  let run = 0;
  for (let d = state(t) ? t : addDays(t, -1); ['on', 'fast'].includes(state(d)); d = addDays(d, -1)) run += 1;
  const next = (() => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; })();
  const today7 = dateRange(addDays(t, -6), t).filter((d) => ['on', 'fast'].includes(state(d))).length;
  return html`<div class="screen">
    <${Header} backTo="/dash" title=${kind === 'weigh' ? 'Weigh-Ins' : 'Food Logging'} />
    <div class="stat-row">
      <${Stat} label="Last 7 days" value=${`${today7}/7`} />
      <${Stat} label="In a row" value=${String(run)} sub=${run === 1 ? 'day' : 'days'} />
    </div>
    <div class="card">
      <div class="row between mb8">
        <button class="icon-btn" aria-label="Previous month" onClick=${() => setYm(prevMonth(ym))}><${Icon} name="left" /></button>
        <b>${first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b>
        <button class="icon-btn" aria-label="Next month" disabled=${next > monthKey(t)} onClick=${() => setYm(next)}><${Icon} name="right" /></button>
      </div>
      <div class="cal">
        ${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l) => html`<span class="cal-h">${l}</span>`)}
        ${Array.from({ length: lead }, () => html`<span></span>`)}
        ${days.map((d) => html`<button class=${cls('cal-d', state(d), d === t && 'now', d > t && 'future')} disabled=${d > t}
          onClick=${() => (kind === 'weigh' ? openSheet('weight', { date: d }) : go(`/food?date=${d}`))}>${Number(d.slice(8))}</button>`)}
      </div>
      <div class="legend mt12">
        <span><i class="swatch" style="background:var(--good)"></i>${kind === 'weigh' ? 'Weighed in' : 'Complete'}</span>
        ${kind === 'food' && html`<span><i class="swatch" style="background:var(--warn)"></i>Partial</span><span><i class="swatch" style="background:var(--info)"></i>Fasted</span>`}
        <span><i class="swatch" style="background:var(--surface-3)"></i>Not logged</span>
      </div>
      <p class="small muted mt12" style="margin:12px 0 0">${done} of ${elapsed} days this month.</p>
    </div>
    <p class="footnote">${kind === 'weigh'
      ? 'Daily weigh-ins give the clearest trend, but any 3–4 a week works. Missing a day just means a slightly wider range.'
      : 'Days you didn\u2019t log are skipped, not counted as zero. If you know a day is missing something, mark it incomplete on the Food Log so it\u2019s left out.'}</p>
  </div>`;
}

// ---------- Daily metrics: steps, watch calories, sleep, water, heart ----------
const METRIC_CFG = {
  steps: { title: 'Steps', get: (r) => r.steps, unit: '', color: 'var(--series-1)', bars: true, note: 'Steps count for the day they happened, so the Morning Check-In saves them on yesterday.' },
  watchKcal: { title: 'Watch Calories', get: (r) => watchKcal(r), unit: ' cal', color: 'var(--series-1)', bars: true, note: 'Active plus resting energy from Apple Health, saved on the day they happened. Forge compares them with your own normal and never adds them to your targets.' },
  water: { title: 'Water', get: (r) => r.water, unit: ' oz', color: 'var(--series-1)', bars: true },
  sleep: { title: 'Sleep', get: (r) => r.sleep, unit: ' h', color: 'var(--series-1)', bars: true, f: (v) => fmt(v, 1) },
  rhr: { title: 'Resting Heart Rate', get: (r) => r.rhr, unit: ' bpm', color: 'var(--series-1)' },
  hrv: { title: 'HRV', get: (r) => r.hrv, unit: ' ms', color: 'var(--series-1)' },
};
export function Metric() {
  const s = useStore();
  const { params } = parseRoute();
  const k = METRIC_CFG[params.k] ? params.k : 'steps';
  const cfg = METRIC_CFG[k];
  const [range, setRange] = useState('30');
  const t = today();
  const from = range === 'all' ? Object.keys(s.health?.days || {}).sort()[0] || t : addDays(t, -Number(range));
  const days = dateRange(from, t);
  const pts = days.map((d) => ({ d, v: cfg.get(healthDay(s, d)) ?? null }));
  const vals = pts.filter((p) => p.v != null);
  const avg = vals.length ? mean(vals.map((p) => p.v)) : null;
  const f = cfg.f || ((v) => fmt(v));
  const target = { steps: tracking(s).steps, water: tracking(s).water, sleep: tracking(s).sleep }[k];
  return html`<div class="screen">
    <${Header} backTo="/dash" title=${cfg.title} right=${html`<button class="icon-btn" aria-label="Add" onClick=${() => openSheet(k === 'water' ? 'water' : 'checkin')}><${Icon} name="plus" /></button>`} />
    <div class="stat-row">
      <${Stat} label="Average" value=${avg == null ? '—' : `${f(avg)}${cfg.unit}`} sub=${`${vals.length} day${vals.length === 1 ? '' : 's'} with data`} />
      ${target ? html`<${Stat} label="Target" value=${`${f(target)}${cfg.unit}`} sub=${`${vals.filter((p) => p.v >= target).length} days reached`} />`
        : html`<${Stat} label="Latest" value=${vals.length ? `${f(vals[vals.length - 1].v)}${cfg.unit}` : '—'} sub=${vals.length ? fmtShort(vals[vals.length - 1].d) : ''} />`}
    </div>
    <div class="card">
      <${TimeChart} unit=${cfg.unit} yFmt=${f} height=${200} zero=${cfg.bars} series=${[
        { key: k, label: cfg.title, color: cfg.color, type: cfg.bars ? 'bars' : undefined, points: pts },
      ]} />
      <${RangePicker} value=${range} onChange=${setRange} all />
    </div>
    ${k === 'watchKcal' && html`<div class="card list-card">${[...days].reverse().filter((d) => healthDay(s, d).activeKcal != null || healthDay(s, d).totalKcal != null).slice(0, 14).map((d) => {
      const r = healthDay(s, d);
      return html`<div class="entry-row"><div class="grow"><div class="el">${fmtDate(d, { noRelative: true })}</div>
        <div class="es">${r.activeKcal != null ? `${fmt(r.activeKcal)} active + ${fmt(r.restingKcal || 0)} resting` : 'Total only'}</div></div>
        <div class="ev num">${fmt(watchKcal(r))} cal</div></div>`;
    })}</div>`}
    ${cfg.note && html`<p class="footnote">${cfg.note}</p>`}
  </div>`;
}

// ---------- Body fat ----------
export function BodyFat() {
  const s = useStore();
  const [range, setRange] = useState('365');
  const [adding, setAdding] = useState(false);
  const [v, setV] = useState(null);
  const [date, setDate] = useState(today());
  const xs = datedSeries(s, 'bodyFat');
  const pts = inRange(xs.map((x) => ({ d: x.date, v: x.v })), range, today());
  const bf = latestBodyFat(s);
  const save = () => {
    if (v == null || v < 3 || v > 70) { toast('Enter body fat as a percent'); return; }
    update((st) => { setDated(st, 'bodyFat', date, v); });
    setAdding(false);
    toast('Body fat saved');
  };
  return html`<div class="screen">
    <${Header} backTo="/dash" title="Body fat" right=${html`<button class="icon-btn" aria-label="Add" onClick=${() => setAdding(true)}><${Icon} name="plus" /></button>`} />
    <div class="stat-row">
      <${Stat} label="Latest" value=${bf ? `${fmt(bf.pct, 1)}%` : '—'} sub=${bf ? (bf.measured ? 'Measured' : 'Your onboarding estimate') : ''} />
      <${Stat} label="Lean mass" value=${bf && trendModel(s).length ? `${fmt(trendModel(s).slice(-1)[0].trend * (1 - bf.pct / 100), 0)} lb` : '—'} sub="Estimated" />
    </div>
    ${pts.length > 0 && html`<div class="card"><${TimeChart} unit="%" yFmt=${(x) => fmt(x, 1)} height=${190} series=${[{ key: 'bf', label: 'Body fat', color: 'var(--series-1)', points: pts }]} />
      <${RangePicker} value=${range} onChange=${setRange} all /></div>`}
    <p class="footnote">Smart scales and watches can be several points off, but they're useful for direction if you measure the same way each time. Forge uses body fat to estimate how much energy is in each pound you gain or lose, and for lean-mass protein targets.</p>
    ${adding && html`<${Sheet} open onClose=${() => setAdding(false)} title="Add body fat">
      <${Field} label="Date"><input class="input" type="date" value=${date} max=${today()} onChange=${(e) => setDate(e.target.value || today())} /></${Field}>
      <${Field} label="Body fat"><${NumInput} value=${v} onChange=${setV} suffix="%" autoFocus /></${Field}>
      <button class="btn primary block" onClick=${save}>Save</button>
    </${Sheet}>`}
  </div>`;
}

// ---------- Nutrition overview (macros + micronutrients over a period) ----------
export function NutritionOverview() {
  const s = useStore();
  const { params } = parseRoute();
  const [range, setRange] = useState(params.range === 'week' ? '7' : '1');
  const t = today();
  const days = range === '1' ? [t] : dateRange(addDays(t, -(Number(range) - 1)), t);
  const logged = days.filter((d) => (s.foodLog[d] || []).length);
  const per = logged.map((d) => addNutrients((s.foodLog[d] || []).map((e) => e.n)));
  const avg = (k) => (per.length ? mean(per.map((x) => x[k] || 0)) : 0);
  const tgt = targetsOn(s, t);
  const cover = (k) => {
    const all = logged.flatMap((d) => s.foodLog[d] || []);
    return all.length ? all.filter((e) => e.n?.[k] != null).length / all.length : 0;
  };
  const rows = [['kcal', 'Calories', '', 'var(--accent-2)'], ['protein', 'Protein', 'g', 'var(--protein)'], ['fat', 'Fat', 'g', 'var(--fat)'], ['carbs', 'Carbs', 'g', 'var(--carbs)']]
    .filter(([k]) => k !== 'kcal' || !hideKcal(s));
  return html`<div class="screen">
    <${Header} backTo="/dash" title="Nutrition" />
    <div class="range-row" role="tablist">${[['1', 'Today'], ['7', '1W'], ['30', '1M'], ['90', '3M'], ['365', '1Y']].map(([v, l]) => html`<button role="tab" aria-selected=${v === range} class=${v === range ? 'on' : ''} onClick=${() => setRange(v)}>${l}</button>`)}</div>
    <p class="small muted center">${range === '1' ? 'So far today' : `Daily average over ${logged.length} logged day${logged.length === 1 ? '' : 's'}`}</p>
    <div class="card list-card">${rows.map(([k, l, u, c]) => {
      const v = avg(k);
      const g = tgt?.[k];
      return html`<div class="nut-row"><div class="row between"><span><i class="dot" style=${`background:${c}`}></i> ${l}</span><b class="num">${fmt(v)}${u}<small class="muted"> / ${fmt(g)}${u}</small></b></div>
        <div class="hbar mt8"><i style=${`width:${g ? Math.min(100, (v / g / 1.25) * 100) : 0}%;background:${c}`}></i><b style="left:80%"></b></div></div>`;
    })}</div>
    <h2 class="dsec-title">Micronutrients</h2>
    <div class="card list-card">${MICROS.map((m) => {
      const v = avg(m.k);
      const goal = m.goal?.(tgt, s.profile.sex);
      const pct = goal ? v / goal : 0;
      const tone = m.kind === 'max' ? (pct > 1 ? 'over' : 'ok') : pct >= 1 ? 'good' : 'ok';
      const cv = cover(m.k);
      return html`<div class="nut-row"><div class="row between"><span>${m.label}</span>
        <b class="num">${fmt(v, m.unit === 'g' ? 1 : 0)} ${m.unit}<small class="muted"> ${m.kind === 'max' ? '≤' : '≥'} ${fmt(goal)}</small></b></div>
        <div class=${cls('hbar mt8', tone)}><i style=${`width:${Math.min(100, (pct / 1.25) * 100)}%`}></i><b style="left:80%"></b></div>
        ${cv < 0.8 && logged.length > 0 && html`<div class="tiny muted mt4">${Math.round(cv * 100)}% of foods report this, so the total may be low.</div>`}</div>`;
    })}</div>
    <p class="footnote">Suggested amounts are general adult reference values, not personal medical advice. Branded foods often leave micronutrients out.</p>
  </div>`;
}

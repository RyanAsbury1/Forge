import { html, useState, today, fmt, fmtDate, addDays, diffDays } from '../lib.js';
import { update, useStore } from '../store.js';
import {
  entryTotals, expenditureSeries, trendSeries, dataQuality, nextCheckInDate, goalEta,
} from '../nutrition/algo.js';
import { nextSession, rirFor, deloadWeek, totalWeeks } from '../training/engine.js';
import {
  Header, Sheet, NumInput, Bar, Field, go, toast,
} from './components.js';

export function WeightSheet({ open, onClose, date: initialDate }) {
  const s = useStore();
  const [date, setDate] = useState(initialDate || today());
  const [w, setW] = useState(s.weights[initialDate || today()] ?? null);
  const save = () => {
    if (!w || w < 50 || w > 700) { toast('Enter a weight in lb'); return; }
    update((st) => { st.weights[date] = w; });
    toast('Weight saved');
    onClose();
  };
  return html`<${Sheet} open=${open} onClose=${onClose} title="Log weight">
    <${Field} label="Date"><input class="input" type="date" value=${date} max=${today()}
      onChange=${(e) => { setDate(e.target.value); setW(s.weights[e.target.value] ?? null); }} /></${Field}>
    <${Field} label="Weight" hint="Best: first thing in the morning, after the bathroom, before food.">
      <${NumInput} value=${w} onChange=${setW} suffix="lb" autoFocus />
    </${Field}>
    <div class="row">
      ${s.weights[date] != null && html`<button class="btn danger" onClick=${() => { update((st) => { delete st.weights[date]; }); onClose(); }}>Delete</button>`}
      <button class="btn primary grow" onClick=${save}>Save</button>
    </div>
  </${Sheet}>`;
}

export function MacroBars({ eaten, targets }) {
  const rows = [['Protein', 'protein', 'var(--protein)'], ['Carbs', 'carbs', 'var(--carbs)'], ['Fat', 'fat', 'var(--fat)']];
  return html`<div class="macro-row">
    ${rows.map(([label, k, color]) => {
      const t = targets?.[k] || 0;
      const e = eaten[k] || 0;
      return html`<div class="macro">
        <div class="label"><i class="dot" style=${`background:${color}`}></i>${label}</div>
        <${Bar} value=${e} max=${t} color=${color} />
        <div class="small num"><b>${fmt(e)}</b><span class="muted"> / ${fmt(t)} g</span></div>
      </div>`;
    })}
  </div>`;
}

function CheckInCard({ ci }) {
  const dE = ci.expenditure - (ci.prevExpenditure ?? ci.expenditure);
  const dK = ci.targets.kcal - (ci.prevKcal ?? ci.targets.kcal);
  const dismiss = () => update((s) => { const c = s.checkIns.find((x) => x.date === ci.date && !x.seen); if (c) c.seen = true; });
  return html`<div class="card" style="border-color:rgba(51,140,237,.5)">
    <div class="card-title"><h3>Weekly check-in</h3><span class="tag accent">Targets updated</span></div>
    <div class="grid2">
      <div><div class="small muted">Expenditure</div><div class="mid-num num">${fmt(ci.expenditure)}</div>
        <div class="small ${dE >= 0 ? '' : ''} muted num">${dE >= 0 ? '+' : ''}${fmt(dE)} vs last week</div></div>
      <div><div class="small muted">New calorie target</div><div class="mid-num num">${fmt(ci.targets.kcal)}</div>
        <div class="small muted num">${dK >= 0 ? '+' : ''}${fmt(dK)} kcal</div></div>
    </div>
    <div class="small muted mt12">
      ${ci.weeklyChange != null ? html`Trend weight ${ci.weeklyChange >= 0 ? '+' : ''}${fmt(ci.weeklyChange, 1)} lb this week. ` : ''}
      ${ci.avgIntake != null ? html`Average intake ${fmt(ci.avgIntake)} kcal over ${ci.daysLogged} logged days.` : 'No complete food logs last week, so expenditure leaned on prior data.'}
    </div>
    <div class="small mt8">Protein ${ci.targets.protein} g · Carbs ${ci.targets.carbs} g · Fat ${ci.targets.fat} g</div>
    <button class="btn small mt12" onClick=${dismiss}>Got it</button>
  </div>`;
}

export function Today() {
  const s = useStore();
  const [weightOpen, setWeightOpen] = useState(false);
  const t = today();
  const eaten = entryTotals(s.foodLog[t]);
  const targets = s.targets;
  const left = targets ? targets.kcal - eaten.kcal : null;
  const trend = trendSeries(s.weights);
  const tNow = trend.length ? trend[trend.length - 1].trend : null;
  const tWeek = trend.length > 7 ? trend[trend.length - 8].trend : null;
  const exp = expenditureSeries(s);
  const expWeekAgo = exp.series.length > 7 ? exp.series[exp.series.length - 8].tdee : null;
  const q = dataQuality(s);
  const calibrating = q.logged < 10 || q.weighed < 6;
  const unseen = s.checkIns.filter((c) => !c.seen && c.type !== 'start').slice(-1)[0];
  const meso = s.training.mesocycles.find((m) => m.id === s.training.activeMesoId);
  const ns = meso ? nextSession(meso) : null;
  const eta = goalEta(s);
  const needsBackup = !s.settings.lastBackup || diffDays(s.settings.lastBackup, t) > 14;
  const daysSinceStart = diffDays(s.createdAt, t);

  return html`<div class="screen">
    <${Header} title="Today" sub=${fmtDate(t, { noRelative: true })} />
    ${unseen && html`<${CheckInCard} ci=${unseen} />`}

    <div class="card">
      <div class="row between">
        <div>
          <div class="small muted">${left != null && left < 0 ? 'Over by' : 'Calories left'}</div>
          <div class="big-num num">${left == null ? '–' : fmt(Math.abs(left))}</div>
        </div>
        <div class="small muted" style="text-align:right">
          <div>Eaten <b class="num" style="color:var(--text)">${fmt(eaten.kcal)}</b></div>
          <div>Target <b class="num" style="color:var(--text)">${fmt(targets?.kcal)}</b></div>
        </div>
      </div>
      <div class="mt12"><${Bar} thick value=${eaten.kcal} max=${targets?.kcal || 0} /></div>
      <div class="mt16"><${MacroBars} eaten=${eaten} targets=${targets} /></div>
      <div class="row mt16">
        <button class="btn primary grow" onClick=${() => go(`/food/add?date=${t}&meal=${defaultMeal()}`)}>+ Log food</button>
        <button class="btn grow" onClick=${() => go('/food')}>Diary</button>
      </div>
    </div>

    <div class="grid2">
      <button class="card" style="text-align:left;margin:0" onClick=${() => setWeightOpen(true)}>
        <div class="small muted">Weight today</div>
        <div class="mid-num num">${s.weights[t] != null ? fmt(s.weights[t], 1) : '+ Log'}</div>
        <div class="small muted num">Trend ${fmt(tNow, 1)}${tWeek != null ? html` · ${tNow - tWeek >= 0 ? '+' : ''}${fmt(tNow - tWeek, 1)}/wk` : ''}</div>
      </button>
      <button class="card" style="text-align:left;margin:0" onClick=${() => go('/progress?tab=nutrition')}>
        <div class="small muted">Expenditure</div>
        <div class="mid-num num">${fmt(exp.current, 0)}</div>
        <div class="small muted num">${calibrating ? 'Calibrating…' : expWeekAgo != null ? `${exp.current - expWeekAgo >= 0 ? '+' : ''}${fmt(exp.current - expWeekAgo)} this week` : 'kcal/day'}</div>
      </button>
    </div>
    <div class="small muted" style="margin:8px 4px 12px">
      ${calibrating
        ? `Still learning your metabolism: ${q.logged}/21 days fully logged and ${q.weighed}/21 weigh-ins in the last 3 weeks. Keep logging.`
        : `Based on ${q.logged} logged days and ${q.weighed} weigh-ins in the last 3 weeks.`}
      ${' '}Next check-in: ${fmtDate(nextCheckInDate(s))}.
      ${eta && !eta.reached ? ` At this rate you'd reach ${s.goal.goalWeight} lb around ${fmtDate(eta.date, { noRelative: true })}.` : ''}
      ${eta?.reached ? ' You have reached your goal weight. Consider switching to maintenance in More → Goal.' : ''}
    </div>

    <div class="card">
      <div class="card-title"><h3>Training</h3>${meso && html`<span class="tag">${meso.status === 'complete' ? 'Complete' : `Week ${Math.min(ns?.week || 1, totalWeeks(meso))} of ${totalWeeks(meso)}`}</span>`}</div>
      ${!meso && html`<p class="muted small">Build a mesocycle around the muscles you want to grow.</p>
        <button class="btn primary block" onClick=${() => go('/train/build')}>Build a routine</button>`}
      ${meso && ns && html`<div class="row between">
          <div><div class="mid-num">${meso.days[ns.day].name}</div>
          <div class="small muted">${ns.week >= deloadWeek(meso) ? 'Deload week' : `Target: ${rirFor(meso, ns.week)} reps in reserve`} · ${meso.days[ns.day].slots.length} exercises</div></div>
          <button class="btn primary" onClick=${() => go('/train/workout')}>${ns.active ? 'Resume' : 'Start'}</button>
        </div>`}
      ${meso && !ns && html`<p class="muted small">Mesocycle finished. Plan the next one from the Train tab.</p>`}
    </div>

    ${needsBackup && daysSinceStart >= 3 && html`<div class="notice warn small">
      Your data lives only on this phone. <a href="#/more/backup">Make a backup</a> to Files or iCloud Drive every week or two.
    </div>`}
    <${WeightSheet} open=${weightOpen} onClose=${() => setWeightOpen(false)} key=${weightOpen} />
  </div>`;
}

export function defaultMeal() {
  const h = new Date().getHours();
  if (h < 10) return 0;
  if (h < 15) return 1;
  if (h < 21) return 2;
  return 3;
}

export const yesterday = () => addDays(today(), -1);

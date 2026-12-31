import {
  html, useState, today, fmt, fmtDate, addDays, diffDays, parseYmd, cls, isAndroid, isIOS, isStandalone,
} from '../lib.js';
import { update, useStore } from '../store.js';
import {
  entryTotals, expenditureSeries, trendSeries, dataQuality, goalEta, targetsOn, trendModel,
} from '../nutrition/algo.js';
import {
  nextSession, rirFor, deloadWeek, sessionKey, allSessions,
} from '../training/engine.js';
import {
  motivation, ghost, currentNote, weekStart, activeMesoOf,
} from '../motivation.js';
import {
  healthDay, tracking, recoveryFor, fmtH, addWater, on,
} from '../health.js';
import {
  TopBar, Sheet, NumInput, Bar, Field, Icon, Glyph, Rings, Sparkline, SecTitle, go, toast,
} from './components.js';
import { CoachArt, GhostArt, BodyMap } from './art.js';
import { openSheet } from './checkin.js';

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
  return html`<${Sheet} open=${open} onClose=${onClose} title="Weigh in">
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

// Macro legend: identity by label and dot, numbers in text ink.
export function MacroBars({ eaten, targets, bars = true }) {
  const rows = [['Protein', 'protein', 'var(--protein)'], ['Carbs', 'carbs', 'var(--carbs)'], ['Fat', 'fat', 'var(--fat)']];
  return html`<div class="macro-row">
    ${rows.map(([label, k, color]) => {
      const t = targets?.[k] || 0;
      const e = eaten[k] || 0;
      return html`<div class="macro">
        <div class="label"><i class="dot" style=${`background:${color}`}></i>${label}</div>
        ${bars && html`<${Bar} value=${e} max=${t} color=${color} />`}
        <div class="val">${fmt(e)}<small> / ${fmt(t)} g</small></div>
      </div>`;
    })}
  </div>`;
}

// The weekly nutrition check-in result, shown once.
function CheckInResult({ ci }) {
  const dE = ci.expenditure - (ci.prevExpenditure ?? ci.expenditure);
  const dK = ci.targets.kcal - (ci.prevKcal ?? ci.targets.kcal);
  const dismiss = () => update((s) => { const c = s.checkIns.find((x) => x.date === ci.date && !x.seen); if (c) c.seen = true; });
  return html`<div class="card outline rise">
    <div class="card-title"><h3>New weekly targets</h3><span class="tag accent"><${Icon} name="sparkle" />Check-in</span></div>
    <div class="grid2">
      <div><div class="tiny muted">Expenditure</div><div class="mid-num mt4">${fmt(ci.expenditure)}</div>
        <div class="tiny muted num mt4">${dE >= 0 ? '+' : ''}${fmt(dE)} vs last week</div></div>
      <div><div class="tiny muted">Calorie target</div><div class="mid-num mt4">${fmt(ci.targets.kcal)}</div>
        <div class="tiny muted num mt4">${dK >= 0 ? '+' : ''}${fmt(dK)} cal</div></div>
    </div>
    <div class="small muted mt12">
      ${ci.weeklyChange != null ? html`Trend weight ${ci.weeklyChange >= 0 ? '+' : ''}${fmt(ci.weeklyChange, 1)} lb this week. ` : ''}
      ${ci.avgIntake != null ? html`Average intake ${fmt(ci.avgIntake)} cal over ${ci.daysLogged} logged days.` : 'No complete food logs last week, so expenditure leaned on prior data.'}
    </div>
    <div class="row wrap mt12" style="gap:6px">
      <span class="tag"><i class="dot" style="background:var(--protein)"></i>${ci.targets.protein} g protein</span>
      <span class="tag"><i class="dot" style="background:var(--carbs)"></i>${ci.targets.carbs} g carbs</span>
      <span class="tag"><i class="dot" style="background:var(--fat)"></i>${ci.targets.fat} g fat</span>
    </div>
    <button class="btn small mt12" onClick=${dismiss}>Got it</button>
  </div>`;
}

const DAY3 = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const kcalColor = (kc, tg) => {
  if (!tg || !kc) return 'var(--accent-2)';
  if (Math.abs(kc - tg) <= tg * 0.1) return 'var(--good)';
  return kc > tg ? 'var(--over)' : '#7a8cff';
};
// Mon–Sun: a calorie ring per day (green = within 10% of target), a dot on training days.
export function WeekStrip({ s, selected, onPick }) {
  const t = today();
  const ws = weekStart(selected || t);
  const trained = new Set(allSessions(s).filter((x) => x.status === 'done').map((x) => x.date));
  return html`<div class="week-rings">
    ${Array.from({ length: 7 }, (_, i) => {
      const d = addDays(ws, i);
      const tg = s.targets?.kcal || 0;
      const kc = entryTotals(s.foodLog[d]).kcal;
      const future = d > t;
      return html`<button class=${cls('wr', d === selected && 'on', future && 'future')}
        onClick=${() => onPick(d)} aria-label=${fmtDate(d, { noRelative: true })} aria-pressed=${d === selected}>
        <span>${DAY3[i]}</span>
        <${Rings} size=${38} stroke=${4} rings=${[{ pct: tg ? kc / tg : 0, color: kcalColor(kc, tg), track: 'var(--fill-2)' }]} />
        ${trained.has(d) && html`<i class="pip"></i>`}
        <span class="dn">${parseYmd(d).getDate()}</span>
      </button>`;
    })}
  </div>`;
}

export function MorningCheckIn({ s, t }) {
  const row = healthDay(s, t);
  const w = s.weights[t];
  const tr = trendModel(s);
  const trend = tr[tr.length - 1]?.trend;
  const done = w != null || row.sleep != null || row.energy != null;
  // Up to three supporting numbers under the weight: sleep and energy, then whatever else is tracked.
  const strip = [
    ['Sleep', row.sleep != null ? fmtH(row.sleep) : null, ''],
    ['Energy', row.energy != null ? row.energy : null, ' / 5'],
    on(s, 'rhr') && ['Resting HR', row.rhr ?? null, ' bpm'],
    on(s, 'hrv') && ['HRV', row.hrv ?? null, ' ms'],
    tracking(s).steps && ['Steps', row.steps != null ? fmt(row.steps) : null, ''],
  ].filter(Boolean).slice(0, 3);
  return html`<button class=${cls('card checkin-card rise', !done && 'outline', done && 'done')} onClick=${() => openSheet('checkin')}
    aria-label=${done ? 'Morning check-in, done. Tap to edit.' : 'Morning check-in. Tap to log weight, sleep and energy.'}>
    <div class="ci-top">
      <span class="ci-ic" aria-hidden="true">${done ? html`<${Icon} name="check" />` : html`<${Icon} name="sun" />`}</span>
      <div class="grow">
        <div class="rt">Morning check-in</div>
        <div class="rs">${done ? 'Logged today' : 'Weight, sleep and energy'}</div>
      </div>
      <div class="ci-w">
        <span class="v">${w != null ? fmt(w, 1) : '–'}<small> lb</small></span>
        ${trend != null && html`<span class="t">Trend ${fmt(trend, 1)}</span>`}
      </div>
    </div>
    ${strip.length > 0 && html`<div class="ci-strip" style=${strip.length < 3 ? `grid-template-columns:repeat(${strip.length},minmax(0,1fr))` : ''}>
      ${strip.map(([k, v, u]) => html`<div><span class="k">${k}</span><span class="v">${v == null ? '–' : html`${v}<small>${u}</small>`}</span></div>`)}
    </div>`}
  </button>`;
}

export function CoachCard({ s }) {
  const n = currentNote(s);
  return html`<button class="card coach-card rise" onClick=${() => go('/today/coach')}>
    <span class="avatar"><${CoachArt} size=${40} /></span>
    <div class="grow"><div class="ttl">Coach note</div><div class="txt">${n.text}</div></div>
  </button>`;
}

function CaloriesCard({ s, t }) {
  const eaten = entryTotals(s.foodLog[t]);
  const tg = targetsOn(s, t);
  const left = tg ? tg.kcal - eaten.kcal : null;
  const pct = tg?.kcal ? eaten.kcal / tg.kcal : 0;
  const over = left != null && left < 0;
  const rows = [['P', 'protein', 'var(--protein)'], ['C', 'carbs', 'var(--carbs)'], ['F', 'fat', 'var(--fat)']];
  return html`<div class="card cal-card rise">
    <h2 class="sec-title">${over ? 'Calories Over' : 'Calories Left'}</h2>
    <div class="cal-row">
      <${Rings} size=${150} stroke=${12} label=${tg ? `${fmt(eaten.kcal)} of ${fmt(tg.kcal)} calories eaten` : 'No targets yet'}
        rings=${[{ pct, color: over ? 'var(--over)' : 'var(--good)', track: 'var(--fill-2)' }]}>
        <div class="big">${left == null ? '–' : fmt(Math.abs(left))}</div><div class="lbl">${over ? 'over' : 'left'}</div>
      <//>
      <div class="pcf" aria-label="Macros left today">
        ${rows.map(([k, key, color]) => {
          const l = Math.max(0, Math.round((tg?.[key] || 0) - (eaten[key] || 0)));
          return html`<div class="r"><span class="k" style=${`color:${color}`}>${k}</span>
            <span class="v">${fmt(l)}g<small> left</small></span></div>`;
        })}
      </div>
    </div>
    <div class="row mt16">
      <button class="btn primary grow" onClick=${() => go(`/log?date=${t}`)}>Log Food</button>
      <button class="btn grow" onClick=${() => go('/food')}>Diary</button>
    </div>
  </div>`;
}

export function WaterCard({ s, t }) {
  const tr = tracking(s);
  if (!tr.water) return null;
  const ws = weekStart(t);
  const had = healthDay(s, t).water || 0;
  const add = () => {
    update((st) => addWater(st, tr.glass || 8, t));
    toast(`+${tr.glass || 8} oz water`);
  };
  return html`<div class="card water-card rise">
    <${SecTitle} glyph="drop" color="var(--water)">Water<//>
    <div class="water-row">
      <button class="grow" style="background:none;border:0;padding:0;display:flex;justify-content:center;color:inherit" onClick=${() => openSheet('water')} aria-label="Water details">
        <${Rings} size=${150} stroke=${10} label=${`${fmt(had)} of ${fmt(tr.water)} ounces`}
          rings=${[{ pct: had / tr.water, color: 'var(--water)', track: 'var(--fill-2)' }]}>
          <div class="big">${fmt(had)}<small> /${fmt(tr.water)}</small></div><div class="lbl">${fmt(tr.water)} oz</div>
        <//>
      </button>
      <button class="water-add" onClick=${add} aria-label=${`Add ${tr.glass || 8} ounces`}><${Icon} name="plus" /></button>
    </div>
    <div class="mini-bars" aria-hidden="true">
      ${Array.from({ length: 7 }, (_, i) => {
        const d = addDays(ws, i);
        const v = healthDay(s, d).water || 0;
        return html`<div class=${cls('mb', d === t && 'on')}><i style="height:64px"><b style=${`height:${Math.min(100, (v / tr.water) * 100)}%`}></b></i><span>${'MTWTFSS'[i]}</span></div>`;
      })}
    </div>
  </div>`;
}

const QUEST_GLYPH = {
  dumbbell: 'dumbbell', protein: 'drumstick', scale: 'weigh', drop: 'drop', moon: 'moon', shoe: 'shoe', body: 'person',
  trendup: 'achievement', target: 'target', bolt: 'quick', sparkle: 'achievement', weight: 'dumbbell', trophy: 'trophy',
};
export const questGlyph = (icon) => QUEST_GLYPH[icon] || 'target';
// Where tapping a quest takes you.
export function questAction(q, s, t = today()) {
  const map = {
    workout: () => go('/train/workout'), protein: () => go(`/log?date=${t}`),
    weigh: () => openSheet('checkin'), water: () => openSheet('water'), sleep: () => openSheet('checkin'), steps: () => openSheet('checkin'),
  };
  return map[q.id] || (() => go('/today/quests'));
}

export function QuestsCard({ s, m }) {
  const list = m.daily;
  if (!list.length) return null;
  const done = list.filter((q) => q.done).length;
  return html`<div class="card rise" style="padding-bottom:4px">
    <div class="card-title"><h3>Today’s quests</h3><span class="small muted num">${done} of ${list.length}</span></div>
    <div class="qrows">
      ${list.map((q) => html`<button class=${cls('qrow', q.done && 'done')} onClick=${questAction(q, s)}>
        <span class=${cls('qcheck', q.done && 'on')} aria-hidden="true">${q.done && html`<${Icon} name="check" />`}</span>
        <span class="qt">${q.title}</span>
        <span class="qp">${q.done ? 'Done' : q.goal > 1 ? `${fmt(q.value)} / ${fmt(q.goal)}${q.unit ? ` ${q.unit}` : ''}` : ''}</span>
      </button>`)}
    </div>
    <button class="view-all" onClick=${() => go('/today/quests')}>All quests<${Icon} name="right" /></button>
  </div>`;
}

export function UpNext({ s }) {
  const meso = activeMesoOf(s);
  const ns = meso ? nextSession(meso) : null;
  if (!meso) {
    return html`<div class="card upnext stack rise">
      <div class="un-text">
        <span class="un-over">Training</span>
        <span class="un-name">Build your first training block</span>
        <span class="un-meta">Pick the muscles you want to grow most. Forge builds a mesocycle around them and progresses every set.</span>
      </div>
      <button class="btn primary" onClick=${() => go('/train/build')}>Build a routine</button>
    </div>`;
  }
  if (!ns) {
    return html`<div class="card upnext stack rise">
      <div class="un-text">
        <span class="un-over">Block complete</span>
        <span class="un-name">${meso.name} is complete</span>
        <span class="un-meta">Plan the next block from the Train tab. Your volume picks up where this one left off.</span>
      </div>
      <button class="btn" onClick=${() => go('/train')}>Plan the next mesocycle</button>
    </div>`;
  }
  const day = meso.days[ns.day];
  const deload = ns.week >= deloadWeek(meso);
  // When you last did this same day (e.g. Lower B), in any block.
  const nameOf = (x) => s.training.mesocycles.find((m) => m.id === x.mesoId)?.days[x.day]?.name;
  const last = allSessions(s).filter((x) => x.status === 'done' && nameOf(x) === day.name).map((x) => x.date).sort().pop();
  const ago = last ? diffDays(last, today()) : null;
  return html`<div class="card upnext rise">
    <div class="un-text">
      <span class="un-over">${ns.active ? 'In progress' : 'Up next'} · Week ${ns.week}, day ${ns.day + 1}</span>
      <span class="un-name">${day.name}</span>
      <span class="un-meta">${day.slots.length} exercises · ~${Math.round(day.slots.length * 9 + 5)} min · ${deload ? 'Deload' : `${rirFor(meso, ns.week)} RIR`}</span>
      <span class="un-meta" style="color:var(--text-3)">${ago == null ? `First ${day.name}` : `Last time ${ago === 0 ? 'today' : ago === 1 ? 'yesterday' : `${ago} days ago`}`}</span>
    </div>
    <button class="btn primary" onClick=${() => go('/train/workout')}>${ns.active ? 'Resume' : 'Start'}</button>
  </div>`;
}

export function RecoveryCard({ s, t }) {
  const r = recoveryFor(s, t);
  if (!r || r.status !== 'low') return null;
  return html`<button class="card amber recovery rise" onClick=${() => openSheet('checkin')}>
    <span class="ic"><${Glyph} name="warning" color="var(--warn)" /></span>
    <div class="grow"><div class="ttl">Recovery low</div><div class="txt">Consider a lighter session. ${r.flags[0]?.text || ''}</div></div>
  </button>`;
}

export function GhostCard({ s }) {
  const g = ghost(s, 30);
  const m = motivation(s);
  const lines = g.enough ? g.headline : [];
  return html`<div class="card ghost-card rise">
    <span class="art" aria-hidden="true"><${GhostArt} size=${120} /></span>
    <h2 class="sec-title" style="position:relative">Ghost Mode</h2>
    <div class="muted mt4" style="position:relative;font-size:16px">You vs. you, 30 days ago</div>
    ${lines.length
      ? lines.map((r) => html`<div class=${cls('gl', !r.win && r.diff !== 0 && 'loss', r.diff === 0 && 'even')}>
          <${Icon} name=${r.win ? 'up' : r.diff === 0 ? 'minus' : 'down'} /><span><b>${r.short}</b></span></div>`)
      : html`<div class="gl even" style="font-size:15px;max-width:66%"><span class="muted">${m.c.start > addDays(today(), -30)
        ? `Your ghost appears once you have 30 days of history. ${30 - diffDays(m.c.start, today())} days to go.`
        : 'Log food and train this month to race your past self.'}</span></div>`}
    <button class="btn soft block" onClick=${() => go('/today/ghost')}>View details<${Icon} name="right" /></button>
  </div>`;
}

export function StreaksCard({ m }) {
  const items = [
    [m.streaks.workouts.cur, 'Workouts', 'workouts in a row on schedule'],
    [m.streaks.protein.cur, 'Protein', 'days in a row hitting protein'],
    [m.streaks.logging.cur, 'Logging', 'days in a row logged'],
    [m.shields, 'Shields', 'streak shields saved'],
  ];
  return html`<div class="streak-grid rise" role="group" aria-label="Streaks">
    ${items.map(([v, k, aria]) => html`<button class="sg" onClick=${() => go('/today/quests?tab=streaks')} aria-label=${`${v} ${aria}`}>
      <span class="sv">${fmt(v)}</span><span class="sk">${k}</span></button>`)}
  </div>`;
}

function TrendCard({ label, value, unit, delta, deltaUnit, goodDown, values, color, onClick, note }) {
  const good = delta == null || delta === 0 ? null : goodDown ? delta < 0 : delta > 0;
  return html`<button class="card trend-card rise" onClick=${onClick}>
    <div class="grow">
      <div class="tk">${label}</div>
      <div class="tv">${value}<small>${unit}</small></div>
      ${delta != null ? html`<div class="td" style=${`color:${good == null ? 'var(--text-2)' : good ? 'var(--good-text)' : '#ff9b8a'}`}>
        <${Icon} name=${delta < 0 ? 'down' : 'up'} />${fmt(Math.abs(delta), deltaUnit === 'lb' ? 1 : 0)}${deltaUnit ? ` ${deltaUnit}` : ''}</div>`
        : html`<div class="td muted">${note || 'Not enough data yet'}</div>`}
    </div>
    <${Sparkline} values=${values} color=${color} height=${70} />
  </button>`;
}

// One reminder at a time: an overdue backup first, otherwise connecting Apple Health (iPhone).
export function Reminder({ s, t }) {
  const days = s.settings.lastBackup ? diffDays(s.settings.lastBackup, t) : null;
  const started = diffDays(s.createdAt, t);
  if ((days == null && started >= 3) || days > 14) {
    return html`<button class="card amber reminder rise" onClick=${() => go('/more/backup')}>
      <span class="ic"><${Glyph} name="backup" /></span>
      <div class="grow"><div class="ttl">Back up your data</div>
        <div class="txt">${days == null ? 'You haven\u2019t backed up yet.' : `Last backup ${days} days ago.`} Your data lives only on this phone.
          Tap here, choose Back Up Now, then save the file to ${isAndroid ? 'Google Drive or Files' : 'iCloud Drive in Files'}.</div></div>
    </button>`;
  }
  if (isIOS && !tracking(s).shortcut && !s.ui?.healthReminderDismissed) {
    return html`<div class="card amber reminder rise">
      <span class="ic"><${Glyph} name="apple" /></span>
      <div class="grow"><div class="ttl">Apple Health</div>
        <div class="txt">Link your Apple Health. A one-time Shortcut copies steps, sleep and heart data so your morning check-in fills itself in.</div>
        <div class="row" style="gap:8px">
          <button class="btn small" onClick=${() => go('/more/help?topic=health')}>Show me how</button>
          <button class="btn small" onClick=${() => update((st) => { st.ui = { ...st.ui, healthReminderDismissed: true }; })}>Not now</button>
        </div></div>
    </div>`;
  }
  return null;
}

export function InstallBanner({ s }) {
  if (isStandalone() || s.ui?.installDismissed) return null;
  const how = isIOS
    ? (/CriOS/.test(navigator.userAgent) ? 'In Chrome, tap Share, then Add to Home Screen.' : 'In Safari, tap Share, then Add to Home Screen.')
    : 'In Chrome, tap ⋮, then Add to Home screen or Install app.';
  return html`<div class="card outline banner-install rise">
    <span class="fi"><${Glyph} name="install" /></span>
    <div class="grow"><div class="ttl" style="font-weight:600">Install Forge</div><div class="small muted">${how} It opens full screen and works offline.</div>
      <div class="row mt8" style="gap:8px"><button class="btn small" onClick=${() => go('/more/help?topic=install')}>Step by step</button>
        <button class="btn small" onClick=${() => update((st) => { st.ui = { ...st.ui, installDismissed: true }; })}>Dismiss</button></div></div>
  </div>`;
}

export function Today() {
  const s = useStore();
  const t = today();
  const m = motivation(s);
  const trend = trendSeries(s.weights);
  const tNow = trend.length ? trend[trend.length - 1].trend : null;
  const tWeek = trend.length > 7 ? trend[trend.length - 8].trend : null;
  const exp = expenditureSeries(s);
  const expWeekAgo = exp.series.length > 7 ? exp.series[exp.series.length - 8].tdee : null;
  const q = dataQuality(s);
  const calibrating = q.logged < 10 || q.weighed < 6;
  const unseen = s.checkIns.filter((c) => !c.seen && c.type !== 'start').slice(-1)[0];
  const eta = goalEta(s);
  const dWeight = tNow != null && tWeek != null ? tNow - tWeek : null;
  const dExp = expWeekAgo != null ? exp.current - expWeekAgo : null;

  return html`<div class="screen">
    <${TopBar} title="Home" />
    <${WeekStrip} s=${s} selected=${t} onPick=${(d) => go(`/food?date=${d}`)} />
    <${InstallBanner} s=${s} />
    ${unseen && html`<${CheckInResult} ci=${unseen} />`}
    <${MorningCheckIn} s=${s} t=${t} />
    <${CoachCard} s=${s} />
    <${CaloriesCard} s=${s} t=${t} />
    <${WaterCard} s=${s} t=${t} />
    <${QuestsCard} s=${s} m=${m} />
    <${UpNext} s=${s} />
    <${RecoveryCard} s=${s} t=${t} />
    <${GhostCard} s=${s} />
    <${StreaksCard} m=${m} />

    <h2 class="home-section">Progress</h2>
    <${TrendCard} label="Weight" value=${tNow == null ? '–' : fmt(tNow, 1)} unit=" lb" delta=${dWeight} deltaUnit="lb"
      goodDown=${s.goal.type === 'lose'} values=${trend.slice(-30).map((x) => x.trend)} color="#3f9bff"
      onClick=${() => go('/progress?tab=weight')} note=${s.weights[t] == null ? 'Weigh in to start your trend' : null} />
    <${TrendCard} label="Expenditure" value=${fmt(exp.current, 0)} unit=" cal" delta=${calibrating ? null : dExp}
      values=${exp.series.slice(-30).map((x) => x.tdee)} color="#8b6cff" onClick=${() => go('/progress?tab=nutrition')}
      note=${calibrating ? `Calibrating: ${q.logged}/21 days logged` : null} />
    ${eta && !eta.reached && html`<div class="footnote">At this rate you'd reach ${s.goal.goalWeight} lb around ${fmtDate(eta.date, { noRelative: true })}.</div>`}
    ${eta?.reached && html`<div class="footnote">You've reached your goal weight. Consider switching to maintenance in Settings → Goal.</div>`}
    <${Reminder} s=${s} t=${t} />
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

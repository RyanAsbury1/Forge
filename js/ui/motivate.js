// Motivation screens: Quests (daily / weekly / monthly / streaks), Ghost Mode, Coach notes,
// your Journey timeline and Achievements (quest and challenge history).
import {
  html, useState, today, fmt, fmtDate, addDays, cls, diffDays,
} from '../lib.js';
import { useStore } from '../store.js';
import {
  motivation, ghost, coachNotes, journey, monthName, weekStart,
} from '../motivation.js';
import {
  Header, Icon, Glyph, Seg, Bar, Empty, PhotoImg, parseRoute, go,
} from './components.js';
import { GhostArt, CoachArt } from './art.js';
import { questGlyph, questAction } from './today.js';

const QCOLOR = {
  dumbbell: '#9a7bff', drumstick: '#f2c224', weigh: '#9c88ff', drop: 'var(--water)', moon: '#7d8cff', shoe: 'var(--good)',
  person: '#c9b8ff', achievement: '#f5c451', target: '#ff8a7a', quick: '#f2c224', trophy: '#f5c451',
};

function QuestRow({ q, s }) {
  const g = questGlyph(q.icon);
  const go1 = q.kind === 'daily' ? questAction(q, s) : null;
  const Tag = go1 && !q.done ? 'button' : 'div';
  return html`<${Tag} class=${cls('q-item', q.done && 'done')} onClick=${go1 && !q.done ? go1 : undefined}
    style=${Tag === 'button' ? 'width:100%;background:none;border:0;border-top:1px solid var(--line);color:inherit;text-align:left' : ''}>
    <span class="fi" style="width:30px;height:30px;margin-top:2px"><${Glyph} name=${g} color=${q.done ? 'var(--good)' : QCOLOR[g]} /></span>
    <div class="grow">
      <div class="qt">${q.title}${q.bonus && html`<span class="q-tag">Bonus</span>`}</div>
      ${q.sub && html`<div class="qs">${q.sub}</div>`}
      ${q.goal > 1 && html`<${Bar} value=${Math.min(q.value, q.goal)} max=${q.goal} color=${q.done ? 'var(--good)' : 'var(--text)'} />`}
      <div class="qp">${q.done ? 'Complete' : q.goal > 1 ? `${fmt(Math.min(q.value, q.goal))} / ${fmt(q.goal)}${q.unit ? ` ${q.unit}` : ''}` : 'Not yet'}</div>
    </div>
    ${q.done && html`<span class="qbox on" style="margin-top:2px"><${Icon} name="check" /></span>`}
  <//>`;
}

function StreakRows({ m }) {
  const rows = [
    ['dumbbell', '#9a7bff', 'Workouts', m.streaks.workouts, 'workouts', 'Every planned workout, week after week. Rest days never break it: only a week where you finish fewer than you planned does.'],
    ['drumstick', '#f2c224', 'Protein', m.streaks.protein, 'days', 'Days in a row hitting at least 95% of your protein target.'],
    ['logged', 'var(--good)', 'Logging', m.streaks.logging, 'days', 'Days in a row with food logged.'],
    ['target', '#ff8a7a', 'Weekly goals', m.streaks.weekly, 'weeks', 'Weeks in a row finishing every core weekly quest.'],
  ];
  return html`
    <div class="card q-card">${rows.map(([g, c, label, st, unit, why]) => html`<div class="q-item">
      <span class="fi" style="width:30px;height:30px"><${Glyph} name=${g} color=${c} /></span>
      <div class="grow"><div class="qt">${label}</div><div class="qs">${why}</div></div>
      <div class="right"><div style="font-size:22px;font-weight:750" class="num">${fmt(st.cur)}</div><div class="tiny muted">best ${fmt(st.best)} ${unit}</div></div>
    </div>`)}</div>
    <div class="card">
      <div class="row between"><h3>Streak Shields</h3>
        <div class="shield-row">${[0, 1, 2].map((i) => html`<span class=${cls('fi', i >= m.shields && 'none')}><${Glyph} name="shield" color="#4aa3ff" /></span>`)}</div></div>
      <p class="small muted mt8">Finish every core weekly quest to earn a shield (you can hold 3). A shield is used automatically to save a streak: one missed day of logging or protein, or one short week of workouts or weekly goals.</p>
      ${m.shieldLog.slice(-6).reverse().map((x) => html`<div class="row small" style="padding:6px 0;border-top:1px solid var(--line)">
        <span class="grow">${x.earned ? 'Earned a shield' : `Shield saved your ${x.what} streak`}</span><span class="faint">${fmtDate(x.date)}</span></div>`)}
    </div>`;
}

export function Quests() {
  const s = useStore();
  const m = motivation(s);
  const [tab, setTab] = useState(parseRoute().params.tab || 'daily');
  const coreLeft = m.weekly.core.filter((q) => !q.done).length;
  const yd = m.dailyDone[addDays(today(), -1)];
  return html`<div class="screen">
    <${Header} title="Quests" backTo="" sub="Built from your own data, so they get harder as you get better and easier when life gets in the way." />
    <div class="tabs" role="tablist">
      ${[['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['streaks', 'Streaks']].map(([k, l]) => html`<button role="tab" aria-selected=${tab === k} class=${cls(tab === k && 'on')} onClick=${() => setTab(k)}>${l}</button>`)}
    </div>
    ${tab === 'daily' && html`
      <div class="card q-card">${m.daily.length ? m.daily.map((q) => html`<${QuestRow} q=${q} s=${s} />`) : html`<${Empty}>Set your targets to get daily quests.</${Empty}>`}</div>
      ${yd?.total > 0 && html`<p class="footnote">Yesterday: ${yd.done} of ${yd.total} done. New quests every morning, picked from what you've been missing lately.</p>`}`}
    ${tab === 'weekly' && html`
      <div class="card q-card">${m.weekly.core.map((q) => html`<${QuestRow} q=${q} s=${s} />`)}${m.weekly.bonus.map((q) => html`<${QuestRow} q=${q} s=${s} />`)}</div>
      <div class="notice small">${coreLeft
        ? `Finish ${coreLeft === 1 ? 'the last core quest' : `all ${m.weekly.core.length} core quests`} by Sunday to earn a Streak Shield (${m.shields}/3). ${m.daysLeftInWeek} day${m.daysLeftInWeek === 1 ? '' : 's'} left.`
        : `Every core quest done this week${m.shields < 3 ? ': a Streak Shield arrives Sunday night' : ''}. Bonus quests are extra credit.`}</div>`}
    ${tab === 'monthly' && html`
      <div class="section-label" style="margin-top:0">${monthName(today().slice(0, 7))} challenges</div>
      <div class="card q-card">${m.monthly.map((q) => html`<${QuestRow} q=${q} s=${s} />`)}</div>
      <p class="footnote">Targets are set from last month, so each month asks a little more than the one before.</p>`}
    ${tab === 'streaks' && html`<${StreakRows} m=${m} />`}
  </div>`;
}

export function GhostMode() {
  const s = useStore();
  const [ago, setAgo] = useState(30);
  const g = ghost(s, ago);
  const label = ago === 'start' ? 'your first 30 days' : `${ago} days ago`;
  return html`<div class="screen">
    <${Header} title="Ghost Mode" backTo="" large=${false} />
    <div class="card vs-hero">
      <span class="art"><${GhostArt} size=${110} /></span>
      <div class="over">You vs. you</div>
      <div class="small muted mt4">Your last 30 days against ${label}${g.enough ? ` (${fmtDate(g.from, { noRelative: true })} – ${fmtDate(g.to, { noRelative: true })})` : ''}</div>
      ${g.enough && g.rows.length > 0 && html`<div class="vs-score">
        <div class="you"><div class="sc">${g.wins}</div><div class="sl">You win</div></div><div class="dash">–</div>
        <div><div class="sc">${g.losses}</div><div class="sl">Ghost wins</div></div></div>`}
    </div>
    <${Seg} value=${ago} onChange=${setAgo} options=${[[30, '30 days'], [90, '90 days'], ['start', 'Start']]} />
    ${!g.enough || !g.rows.length
      ? html`<div class="card mt12"><${Empty} icon="ghost">${g.enough ? 'Not enough logs in both windows to compare yet. Keep logging food, weigh-ins and workouts.' : `Your ghost needs history from ${label}. Keep going and it'll appear.`}</${Empty}></div>`
      : html`<div class="card mt12" style="padding:2px 16px">
        ${g.rows.map((r) => html`<div class="ghost-row">
          <div class="gl">${r.label}</div><div class="gt">${r.then}</div><div class="gn">${r.now}</div>
          <div class=${cls('gw', r.win === true && 'win', r.win === false && 'loss', r.win == null && 'even')}>
            <${Icon} name=${r.win === true ? 'up' : r.win === false ? 'down' : 'minus'} />${r.win == null ? 'About the same' : r.short}</div>
        </div>`)}
        <div class="row tiny faint" style="padding:8px 0 12px;justify-content:flex-end;gap:18px"><span>Then</span><span style="min-width:74px;text-align:right">Now</span></div>
      </div>`}
    <p class="footnote">Ghost Mode compares averages from your own logs. Weight counts as a win when it moves toward your goal; resting heart rate and body fat win when they go down.</p>
  </div>`;
}

export function CoachNotes() {
  const s = useStore();
  const notes = coachNotes(s);
  return html`<div class="screen">
    <${Header} title="Coach" backTo="" sub="Notes written from your logs. If the data doesn't show progress, the coach won't claim it." />
    <div class="card" style="padding:4px 16px">
      ${notes.length ? notes.slice(0, 40).map((n) => html`<div class="coach-note">
        <span style="flex:none"><${CoachArt} size=${40} /></span>
        <div class="grow"><div class="row between"><span class="cn-t">${n.title}</span><span class="cn-d">${fmtDate(n.date)}</span></div>
          <div class="cn-x">${n.text}</div></div>
      </div>`) : html`<${Empty}>Your first note arrives after your first workout or a full week of logging.</${Empty}>`}
    </div>
  </div>`;
}

const JGLYPH = {
  flag: 'journey', scale: 'weigh', dumbbell: 'dumbbell', trophy: 'trophy', medal: 'achievement', ruler: 'ruler', camera: 'camera',
  apple: 'apple', flame: 'flame', vo2: 'vo2', bodyfat: 'bodyfat',
};
export function Journey() {
  const s = useStore();
  const ev = journey(s);
  const m = motivation(s);
  const days = diffDays(m.c.start, today()) + 1;
  let lastMonth = null;
  return html`<div class="screen">
    <${Header} title="Journey" backTo="" />
    <div class="card journey-hero">
      <div><div class="sv">${fmt(days)}</div><div class="sk">Days</div></div>
      <div><div class="sv">${fmt(m.totals.workouts)}</div><div class="sk">Workouts</div></div>
      <div><div class="sv">${fmt(m.totals.prs)}</div><div class="sk">Records</div></div>
    </div>
    <div class="tl">
      ${ev.map((e) => {
        const mk = e.date.slice(0, 7);
        const head = mk !== lastMonth;
        lastMonth = mk;
        return html`${head && html`<div class="tl-month">${monthName(mk)} ${mk.slice(0, 4)}</div>`}
          <div class="tl-item">
            <span class="dot2"><${Glyph} name=${JGLYPH[e.icon] || 'target'} /></span>
            <div class="tt">${e.title}</div>${e.text && html`<div class="ts">${e.text}</div>`}
            ${e.photoId && html`<${PhotoImg} id=${e.photoId} style="width:88px;height:112px;object-fit:cover;border-radius:12px;margin-top:8px;display:block" />`}
            <div class="td">${fmtDate(e.date, { noRelative: true })}</div>
          </div>`;
      })}
    </div>
  </div>`;
}

export function Achievements() {
  const s = useStore();
  const m = motivation(s);
  const weeks = [...m.weeks].reverse().filter((w) => w.core.length);
  const months = [...m.months].reverse();
  const best = [
    ['dumbbell', '#9a7bff', 'Workout streak', m.streaks.workouts.best, 'workouts'],
    ['drumstick', '#f2c224', 'Protein streak', m.streaks.protein.best, 'days'],
    ['logged', 'var(--good)', 'Logging streak', m.streaks.logging.best, 'days'],
    ['target', '#ff8a7a', 'Weekly goal streak', m.streaks.weekly.best, 'weeks'],
  ];
  return html`<div class="screen">
    <${Header} title="Achievements" backTo="" />
    <div class="grid2">
      <div class="card center"><div class="mid-num">${fmt(m.totals.questsDone)}</div><div class="small muted">Quests completed</div></div>
      <div class="card center"><div class="mid-num">${fmt(m.totals.challengesDone)}</div><div class="small muted">Challenges won</div></div>
    </div>
    <div class="section-label">Best streaks</div>
    <div class="card q-card">${best.map(([g, c, l, v, u]) => html`<div class="q-item">
      <span class="fi" style="width:28px;height:28px"><${Glyph} name=${g} color=${c} /></span><div class="grow qt">${l}</div>
      <div class="num" style="font-weight:700">${fmt(v)} <span class="muted small">${u}</span></div></div>`)}</div>
    <div class="section-label">Monthly challenges</div>
    ${months.map((mo) => html`<div class="card">
      <div class="ach-month"><h3 class="grow">${monthName(mo.ym)} ${mo.ym.slice(0, 4)}</h3>
        <span class="small muted">${mo.list.filter((q) => q.done).length} / ${mo.list.length}</span></div>
      ${mo.list.map((q) => html`<span class=${cls('ach-chip', q.done && 'done')}>${q.done && html`<${Icon} name="check" />`}${q.title}</span>`)}
    </div>`)}
    <div class="section-label">Weekly quests</div>
    <div class="card" style="padding:4px 16px">
      ${weeks.slice(0, 16).map((w) => html`<div class="q-item" style="align-items:center">
        <div class="grow"><div class="qt" style="font-size:15px">Week of ${fmtDate(w.ws, { noRelative: true })}</div>
          <div class="qs">${[...w.core, ...w.bonus].filter((q) => q.done).length} of ${w.core.length + w.bonus.length} done${w.bonus.some((q) => q.done) ? ' · bonus cleared' : ''}</div></div>
        ${w.allCore ? html`<span class="tag good"><${Icon} name="check" />All core</span>` : w.ws === weekStart(today()) ? html`<span class="tag">In progress</span>` : html`<span class="tag">${w.core.filter((q) => q.done).length}/${w.core.length}</span>`}
      </div>`)}
    </div>
    <button class="btn block mt12" onClick=${() => go('/today/quests')}>Current Quests</button>
  </div>`;
}

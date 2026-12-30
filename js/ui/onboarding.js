import {
  html, useState, today, fmt, cls, isIOS, addDays,
} from '../lib.js';
import { update } from '../store.js';
import {
  ACTIVITY, SESSIONS, prior, defaultProgram, startingPlan, commitProgram, recommendedRate, safety, SAFETY_TEXT,
} from '../nutrition/algo.js';
import { suggestedWater, defaultTracking } from '../health.js';
import { ensurePinned } from '../motivation.js';
import {
  Field, NumInput, Icon, Glyph, Toggle, Sheet,
} from './components.js';
import { LogoMark, Mountains } from './art.js';
import { HealthGuide } from './help.js';
import {
  Flow, Choice, WeightDial, GoalSteps, goalStepCount, goalStepAt, ProgramSteps, ProgramReady,
} from './strategy.js';

// Option card used by Settings screens.
export function OptionCard({ on, onClick, glyph, color, title, sub }) {
  return html`<button class=${cls('option', on && 'on')} aria-pressed=${!!on} onClick=${onClick}>
    <span class="opt-ic"><${Glyph} name=${glyph} color=${color} /></span>
    <div class="grow"><div class="ot">${title}</div>${sub && html`<div class="os">${sub}</div>`}</div>
    ${on && html`<span class="checkmark"><${Icon} name="check" /></span>`}
  </button>`;
}

// A row that opens a native picker: "Water Target / ~90 oz  ›".
export function TrackRow({ glyph, color, title, value, options, onChange }) {
  const cur = options.find(([v]) => String(v) === String(value));
  return html`<label class="row-card" style="position:relative">
    <span class="rc-ic"><${Glyph} name=${glyph} color=${color} /></span>
    <div class="grow"><div class="rt">${title}</div><div class="rs">${cur ? cur[1] : 'Off'}</div></div>
    <span class="chev"><${Icon} name="right" /></span>
    <select aria-label=${title} value=${value} style="position:absolute;inset:0;opacity:0;width:100%;font-size:16px"
      onChange=${(e) => { const hit = options.find(([v]) => String(v) === e.target.value); onChange(hit ? hit[0] : Number(e.target.value)); }}>
      ${options.map(([v, l]) => html`<option value=${v}>${l}</option>`)}
    </select>
  </label>`;
}
const range = (a, b, step, f) => { const out = []; for (let v = a; v <= b + 1e-9; v += step) out.push([Math.round(v * 100) / 100, f(Math.round(v * 100) / 100)]); return out; };
export const WATER_OPTIONS = [[0, 'Off'], ...range(40, 200, 5, (v) => `~${v} oz`)];
export const SLEEP_OPTIONS = [[0, 'Off'], ...range(5, 10, 0.5, (v) => `${fmt(v, v % 1 ? 1 : 0)} hours`)];
export const STEP_OPTIONS = [[0, 'Off'], ...range(2000, 20000, 500, (v) => fmt(v))];
export const TOGGLES = [
  ['rhr', 'Resting Heart Rate', 'heart', '#34c68e'], ['hrv', 'HRV', 'hrv', '#34c68e'], ['bodyFat', 'Body Fat %', 'bodyfat', '#c9b8ff'],
  ['cardio', 'Cardio', 'cardio', '#34c68e'], ['vo2', 'VO2 Max', 'vo2', '#34c68e'],
  ['watchKcal', 'Apple Watch Calories', 'watch', '#ff8a4c'],
];

export function TrackFields({ tr, set }) {
  return html`
    <${TrackRow} glyph="drop" color="var(--water)" title="Water Target" value=${tr.water} options=${WATER_OPTIONS} onChange=${(v) => set({ water: v })} />
    <${TrackRow} glyph="moon" color="#9a7bff" title="Sleep Target" value=${tr.sleep} options=${SLEEP_OPTIONS} onChange=${(v) => set({ sleep: v })} />
    <${TrackRow} glyph="shoe" color="#7f95ff" title="Daily Steps" value=${tr.steps} options=${STEP_OPTIONS} onChange=${(v) => set({ steps: v })} />
    <div style="padding:4px 2px">
      ${TOGGLES.map(([k, label, g, c]) => html`<div class="toggle-row">
        <span class="rc-ic"><${Glyph} name=${g} color=${c} /></span><span class="rt">${label}</span>
        <${Toggle} checked=${tr.metrics[k]} label=${label} onChange=${(v) => set({ metrics: { ...tr.metrics, [k]: v } })} />
      </div>`)}
    </div>`;
}


// Body-fat ranges for a rough visual estimate. Optional; a measurement later replaces it.
const BF = {
  male: [[10, '8–12%', 'Visible abs, clear muscle lines'], [15, '13–17%', 'Some ab outline, lean'], [20, '18–22%', 'Soft midsection, no abs'], [26, '23–29%', 'Rounder waist'], [33, '30%+', 'Most fat around the middle']],
  female: [[18, '15–20%', 'Very lean, visible muscle'], [23, '21–25%', 'Lean and fit'], [28, '26–30%', 'Healthy average'], [33, '31–35%', 'Softer shape'], [40, '36%+', 'Higher body fat']],
};
const LIFT = [['none', 'Never lifted', 'Or not in a long time'], ['beginner', 'Beginner', 'Under a year of consistent lifting'], ['intermediate', 'Intermediate', '1–3 years'], ['advanced', 'Advanced', '3+ years of serious training']];
const CARDIO = [['none', 'Rarely', 'Little or no cardio'], ['some', 'Some', 'A few sessions a week'], ['lots', 'A lot', 'Endurance training or sport most days']];
const YESNO = [['no', 'No'], ['yes', 'Yes'], ['skip', 'Prefer not to say']];

function Ask({ q, why, value, onChange }) {
  return html`<div class="card ask">
    <div class="b">${q}</div>${why && html`<div class="tiny muted mt4">${why}</div>`}
    <div class="ask-opts mt12">${YESNO.map(([v, l]) => html`<button class=${cls(value === v && 'on')} aria-pressed=${value === v} onClick=${() => onChange(v)}>${l}</button>`)}</div>
  </div>`;
}

export function Onboarding() {
  const [i, setI] = useState(0);
  const [p, setP] = useState({
    sex: null, birthDate: '1995-06-15', heightIn: 70, weight: 180, activity: 'moderate', sessions: 2, liftExp: 'intermediate', cardioExp: 'some',
    bodyFatPct: null, safety: {}, startExpenditure: null, units: 'lb',
  });
  const [tr, setTr] = useState(defaultTracking());
  const [goal, setGoal] = useState({ type: 'maintain', ratePct: 0, goalWeight: null, checkInDay: 1 });
  const [prog, setProg] = useState({ ...defaultProgram(), proteinPerLb: 0.8 });
  const [guide, setGuide] = useState(false);
  const [editExp, setEditExp] = useState(false);
  const [metric, setMetric] = useState(false);
  const set = (x) => setP((cur) => ({ ...cur, ...x }));
  // A draft state so the engine can preview numbers before anything is saved.
  const draft = {
    _rev: `ob${JSON.stringify([p, goal])}`, profile: { ...p, units: 'lb', startWeight: p.weight }, weights: { [today()]: p.weight }, foodLog: {}, dayStatus: {}, context: {}, health: { days: {}, bodyFat: {} },
    goal: { ...goal, startWeight: p.weight, startDate: today() }, program: prog, programHistory: [], checkIns: [], settings: {}, training: { mesocycles: [] }, createdAt: today(),
  };
  const sf = safety(draft);
  const pr = prior(draft, p.weight);
  const goalN = goalStepCount(goal.type);
  // Steps: 0 welcome · 1 overview · basics 2–10 · tracking 11 · estimate 12 · goal · program (diet, training, protein, split, ready)
  const BASICS = 11;
  const G0 = 13;
  const P0 = G0 + goalN;
  const N = P0 + 5;
  const next = () => {
    if (i === 5) setTr((t) => ({ ...t, water: suggestedWater(p.weight) }));
    if (i === BASICS + 1 && sf.maintainOnly) setGoal({ type: 'maintain', ratePct: 0, goalWeight: null, checkInDay: 1 });
    if (i === P0 + 3) {
      const plan = startingPlan({ ...draft, goal }, goal, prog);
      setProg((x) => ({ ...x, avgKcal: plan.kcal }));
    }
    setI(i + 1);
  };
  const finish = () => {
    update((s) => {
      s.profile = { ...s.profile, ...p, birthYear: Number(p.birthDate.slice(0, 4)), startWeight: p.weight };
      s.weights[today()] = p.weight;
      s.training.experience = p.liftExp === 'none' ? 'beginner' : p.liftExp;
      s.tracking = { ...s.tracking, ...tr };
      s.createdAt = today();
      s.goal = { ...s.goal, ...goal, startDate: today(), startWeight: p.weight };
      const plan = startingPlan(s, s.goal, prog);
      commitProgram(s, { ...prog, mode: 'coached', avgKcal: plan.kcal, start: today() });
      s.checkIns = [{ id: `${today()}-start`, date: today(), type: 'start', seen: true, newKcal: plan.kcal }];
      s.onboarded = true;
      ensurePinned(s);
    });
    location.hash = '/dash';
  };
  const back = () => setI(Math.max(0, i - 1));

  if (i === 0) {
    return html`<div class="ob"><div class="ob-body"><div class="ob-welcome">
      <div class="mountains"><${Mountains} /></div>
      <span class="logo-mark"><${LogoMark} size=${104} /></span>
      <h1 class="wordmark">FORGE</h1>
      <div class="tagline">Eat with a plan.<br /><span>Train with a purpose.</span></div>
      <p class="muted center" style="max-width:320px;margin:18px auto 0">Nutrition that adapts to your real data, and training built around the muscles you care about. Everything stays on your phone.</p>
    </div></div>
    <div class="ob-foot"><button class="btn primary xl" onClick=${() => setI(1)}>Get Started <${Icon} name="arrow" /></button></div></div>`;
  }

  let title = '';
  let body = null;
  let cta = 'Next';
  let disabled = false;
  if (i === 1) {
    title = 'Three quick parts';
    cta = 'Start with the basics';
    const row = (n, t, sub) => html`<div class="ov-row"><span class="ov-n">${n}</span><div><div class="b">${t}</div><div class="small muted">${sub}</div></div></div>`;
    body = html`<div class="card">${row(1, 'About you', 'Size, age and activity give Forge a starting estimate of what you burn.')}${row(2, 'Your goal', 'Lose, maintain, gain or recomposition, and how fast.')}${row(3, 'Your program', 'Calories and macros for each day of the week.')}</div>
      <p class="small muted">About three minutes. You can change any of it later.</p>`;
  } else if (i === 2) {
    title = 'Sex';
    body = html`<p class="muted">Used only for the starting calorie estimate (men and women burn slightly different amounts at the same size).</p>
      <div class="col">${[['male', 'Male'], ['female', 'Female'], ['unspecified', 'Prefer not to say']].map(([v, l]) => html`<${Choice} on=${p.sex === v} title=${l} sub=${v === 'unspecified' ? 'Forge uses an average and a wider range' : null} onClick=${() => set({ sex: v })} />`)}</div>`;
    disabled = !p.sex;
  } else if (i === 3) {
    title = 'Birthday';
    const age = Math.floor((new Date() - new Date(`${p.birthDate}T12:00`)) / 3.15576e10);
    body = html`<input class="input big-date" type="date" value=${p.birthDate} max=${addDays(today(), -365 * 13)} min="1920-01-01" onChange=${(e) => e.target.value && set({ birthDate: e.target.value })} />
      <p class="center muted mt12">${age} years old</p>
      ${age < 18 && html`<div class="notice small mt8">${SAFETY_TEXT.under18}</div>`}`;
  } else if (i === 4) {
    title = 'Height';
    const ft = Math.floor(p.heightIn / 12);
    const inch = Math.round(p.heightIn % 12);
    body = html`<div class="seg mb16">${[[false, 'ft / in'], [true, 'cm']].map(([v, l]) => html`<button class=${metric === v ? 'on' : ''} onClick=${() => setMetric(v)}>${l}</button>`)}</div>
      ${metric ? html`<div class="dial"><div class="dial-v num">${fmt(p.heightIn * 2.54)}<span>cm</span></div>
          <input class="ruler" type="range" min="120" max="220" step="1" value=${Math.round(p.heightIn * 2.54)} aria-label="Height in centimeters" onInput=${(e) => set({ heightIn: Number(e.target.value) / 2.54 })} /></div>`
        : html`<div class="dial"><div class="dial-v num">${ft}′ ${inch}″</div>
          <input class="ruler" type="range" min="48" max="90" step="1" value=${Math.round(p.heightIn)} aria-label="Height in inches" onInput=${(e) => set({ heightIn: Number(e.target.value) })} /></div>`}`;
  } else if (i === 5) {
    title = 'Current weight';
    body = html`<p class="muted">A recent morning weigh-in is best. Forge builds your trend from here.</p>
      <${WeightDial} value=${p.weight} onChange=${(v) => set({ weight: v })} min=${80} max=${450} />`;
  } else if (i === 6) {
    title = 'Daily activity';
    body = html`<p class="muted">Outside of workouts, how much do you move on a typical day?</p>
      <div class="col">${Object.entries(ACTIVITY).filter(([, a]) => !a.hidden).map(([k, a]) => html`<${Choice} on=${p.activity === k} title=${a.label} sub=${a.hint} onClick=${() => set({ activity: k })} />`)}</div>`;
  } else if (i === 7) {
    title = 'Workouts per week';
    body = html`<p class="muted">Lifting, cardio and sports all count.</p>
      <div class="col">${SESSIONS.map((x) => html`<${Choice} on=${p.sessions === x.v} title=${x.label} onClick=${() => set({ sessions: x.v })} />`)}</div>`;
  } else if (i === 8) {
    title = 'Training experience';
    body = html`<div class="section-label" style="margin-top:0">Lifting</div>
      <div class="col">${LIFT.map(([v, l, sub]) => html`<${Choice} on=${p.liftExp === v} title=${l} sub=${sub} onClick=${() => set({ liftExp: v })} />`)}</div>
      <div class="section-label">Cardio</div>
      <div class="col">${CARDIO.map(([v, l, sub]) => html`<${Choice} on=${p.cardioExp === v} title=${l} sub=${sub} onClick=${() => set({ cardioExp: v })} />`)}</div>
      <p class="small muted mt12">This sets how fast Forge suggests you gain or lose, and your starting training volume.</p>`;
  } else if (i === 9) {
    title = 'Body fat, roughly';
    const opts = BF[p.sex === 'female' ? 'female' : 'male'];
    body = html`<p class="muted">Optional. A rough guess helps Forge estimate how much energy each pound of change holds. A smart-scale or DEXA reading later replaces it.</p>
      <div class="col">${opts.map(([v, l, sub]) => html`<${Choice} on=${p.bodyFatPct === v} title=${l} sub=${sub} onClick=${() => set({ bodyFatPct: v })} />`)}
        <${Choice} on=${p.bodyFatPct == null} title="Not sure" sub="Forge uses a typical value with a wider range" onClick=${() => set({ bodyFatPct: null })} /></div>`;
  } else if (i === 10) {
    title = 'A few health questions';
    const sfa = p.safety || {};
    const setS = (k) => (v) => set({ safety: { ...sfa, [k]: v } });
    body = html`<p class="muted">Calorie targets aren't right for everyone. Your answers stay on this phone and only change what Forge suggests.</p>
      ${p.sex !== 'male' && html`<${Ask} q="Are you pregnant or breastfeeding?" why="Energy needs change quickly, so Forge won't set a deficit." value=${sfa.pregnant} onChange=${setS('pregnant')} />`}
      <${Ask} q="Have you had an eating disorder?" why="If so, Forge only shows maintenance and suggests working with a clinician." value=${sfa.ed} onChange=${setS('ed')} />
      <${Ask} q="Do you have a medical condition or take medication that affects your weight or appetite?" why="For example diabetes medication, thyroid conditions or GLP-1 drugs. Forge keeps changes smaller." value=${sfa.medical} onChange=${setS('medical')} />
      ${sf.maintainOnly && html`<div class="notice small">${SAFETY_TEXT[sf.reasons[0]]}</div>`}`;
  } else if (i === BASICS) {
    title = 'What you track';
    body = html`<p class="muted">Turn on what you want on your Dashboard. Everything is optional and can change later.</p>
      <${TrackFields} tr=${tr} set=${(x) => setTr({ ...tr, ...x })} />
      <button class="row-card mt8" onClick=${() => setGuide(true)}>
        <span class="rc-ic"><${Glyph} name="apple" color="#ff5fb4" /></span>
        <div class="grow"><div class="rt">Set up Apple Health</div><div class="rs">${isIOS ? 'A one-time Shortcut fills in steps, sleep, heart and watch calories' : 'iPhone only'}</div></div>
        <span class="chev"><${Icon} name="right" /></span>
      </button>
      <${Sheet} open=${guide} onClose=${() => setGuide(false)} title="Apple Health"><${HealthGuide} compact /></${Sheet}>`;
  } else if (i === BASICS + 1) {
    title = 'Your starting estimate';
    const lo = Math.round((pr.mean - 1.28 * pr.sd) / 25) * 25;
    const hi = Math.round((pr.mean + 1.28 * pr.sd) / 25) * 25;
    cta = 'Got it';
    body = html`<div class="card center est-card">
        <div class="tiny muted">You probably burn about</div>
        <div class="big-num mt8">${fmt(Math.round(pr.mean / 25) * 25)}<span class="unit">cal/day</span></div>
        <div class="small muted mt8">Likely ${fmt(lo)}–${fmt(hi)}</div>
      </div>
      <p class="muted">That's only a starting point from your size, age and activity. Within 2–3 weeks of logging food and weighing in, Forge replaces it with an estimate from your own data.</p>
      ${editExp ? html`<${Field} label="Your expenditure, if you know it" hint="From another app that has been tracking you for a while. Leave empty to use the estimate.">
          <${NumInput} decimal=${false} value=${p.startExpenditure} onChange=${(v) => set({ startExpenditure: v })} suffix="cal/day" /></${Field}>`
        : html`<button class="link-btn" onClick=${() => setEditExp(true)}>I already know my expenditure</button>`}
      <details class="card mt12"><summary class="b">How is this calculated?</summary>
        <p class="small muted mt8" style="margin-bottom:0">Forge estimates your resting burn with the Mifflin–St Jeor equation, then multiplies it by a range for your daily activity and workouts. ${p.sex === 'unspecified' ? 'Without sex, it uses the average of the two equations and a wider range. ' : ''}Formulas like this are often off by 10% or more for a given person, which is why Forge learns from your logs instead of trusting it.</p></details>`;
  } else if (i < P0) {
    const gi = i - G0;
    const real = gi === 0 ? 0 : goalStepAt(goal.type, gi);
    title = ['What’s your goal?', 'Goal weight', 'How fast?'][real];
    body = html`<${GoalSteps} draft=${goal} set=${(x) => setGoal((g) => ({ ...g, ...x }))} step=${real} weight=${p.weight} st=${draft} />`;
    if (real === 1) disabled = (goal.type === 'lose' && goal.goalWeight >= p.weight) || (goal.type === 'gain' && goal.goalWeight <= p.weight);
  } else if (i < N - 1) {
    const pi = i - P0 + 1;
    title = ['', 'Diet style', 'How do you train?', 'Protein', 'Spread across the week'][pi];
    body = html`<${ProgramSteps} draft=${prog} set=${(x) => setProg((d) => ({ ...d, ...x }))} step=${pi} st=${draft} />`;
    if (pi === 4) disabled = prog.distribution === 'shift' && !(prog.highDays || []).length;
  } else {
    title = 'Your plan is ready';
    cta = 'Start Using Forge';
    body = html`<${ProgramReady} draft=${prog} st=${draft} />
      <div class="card tip"><b>The first two weeks</b><p class="small muted mt4" style="margin-bottom:0">Log everything you eat, even rough guesses, and weigh in most mornings. Your first check-in is in about a week; Forge only changes targets once it has enough data.</p></div>`;
  }
  return html`<${Flow} step=${i - 1} steps=${N - 1} onBack=${back} title=${title} cta=${cta} ctaDisabled=${disabled} onNext=${() => (i === N - 1 ? finish() : next())}>
    ${body}
  </${Flow}>`;
}

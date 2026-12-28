import {
  html, useState, today, fmt, cls, DAY_NAMES, isIOS,
} from '../lib.js';
import { update } from '../store.js';
import {
  ACTIVITY, DIET_STYLES, computeTargets, formulaExpenditure, runCheckInIfDue,
} from '../nutrition/algo.js';
import { EXPERIENCE } from '../training/library.js';
import { suggestedWater, defaultTracking } from '../health.js';
import { ensurePinned } from '../motivation.js';
import {
  Seg, Field, NumInput, Icon, Glyph, Picker, StepField, Toggle, Rings, Sheet,
} from './components.js';
import { LogoMark, Mountains } from './art.js';
import { HealthGuide } from './help.js';

export const RATE_OPTIONS = {
  lose: [[0.25, 'Gentle'], [0.5, 'Moderate'], [0.75, 'Fast'], [1.0, 'Aggressive']],
  gain: [[0.1, 'Lean'], [0.25, 'Moderate'], [0.5, 'Fast']],
};
const GOALS = [
  ['lose', 'Lose Fat', 'Drop body fat', 'stand', 'var(--good)'],
  ['maintain', 'Maintain', 'Keep your weight', 'walk', '#7f95ff'],
  ['gain', 'Build Muscle', 'Gain lean mass', 'muscle', '#c9a6ff'],
];
const ACT_ICON = { sedentary: ['stand', 'var(--good)'], light: ['walk', '#9a7bff'], moderate: ['run', '#f2c224'], very: ['burst', '#f2c224'] };

// Option card: colored icon in a dark circle, title + subtitle, purple border and check when chosen.
export function OptionCard({ on, onClick, glyph, color, title, sub }) {
  return html`<button class=${cls('option', on && 'on')} aria-pressed=${!!on} onClick=${onClick}>
    <span class="opt-ic"><${Glyph} name=${glyph} color=${color} /></span>
    <div class="grow"><div class="ot">${title}</div>${sub && html`<div class="os">${sub}</div>`}</div>
    ${on && html`<span class="checkmark"><${Icon} name="check" /></span>`}
  </button>`;
}

const rateLabel = (v, w, label) => (w ? `~${fmt((v / 100) * w, (v / 100) * w < 1 ? 2 : 1)} lb/week` : `${v}% per week`) + (label ? ` · ${label}` : '');

export function GoalFields({ goal, weight, set }) {
  return html`
    <div class="col mb16" style="gap:10px">
      ${GOALS.map(([k, t, sub, g, c]) => html`<${OptionCard} on=${goal.type === k} glyph=${g} color=${c} title=${t} sub=${sub}
        onClick=${() => set({ type: k, ratePct: k === 'lose' ? 0.5 : k === 'gain' ? 0.25 : goal.ratePct })} />`)}
    </div>
    ${goal.type !== 'maintain' && html`<${Field} label="Weekly Rate"
      hint=${goal.type === 'gain' ? 'Slower gains keep fat gain low. Moderate suits most intermediates.' : 'Faster cuts cost more muscle and training performance. Moderate to fast is a good middle.'}>
      <${Picker} icon="target" value=${goal.ratePct} ariaLabel="Weekly rate" onChange=${(v) => set({ ratePct: Number(v) })}
        options=${(RATE_OPTIONS[goal.type] || []).map(([v, l]) => [v, rateLabel(v, weight, l)])}
        display=${rateLabel(goal.ratePct, weight)} />
    </${Field}>`}
    ${goal.type !== 'maintain' && html`<${Field} label="Goal Weight" opt="Optional">
      <${NumInput} value=${goal.goalWeight} onChange=${(v) => set({ goalWeight: v })} suffix="lb" placeholder="e.g. 155" />
    </${Field}>`}`;
}

export function DietFields({ goal, set, exp, setExp, checkInDay = true }) {
  return html`
    <${Field} label="Diet Style" hint=${DIET_STYLES[goal.dietStyle]?.hint}>
      <${Picker} value=${goal.dietStyle} ariaLabel="Diet style" onChange=${(v) => set({ dietStyle: v })}
        options=${Object.entries(DIET_STYLES).map(([k, v]) => [k, v.label])} />
    </${Field}>
    <${Field} label="Protein per Lb" hint="Grams per pound of body weight. 1.0 is the RP-style default; go higher on hard cuts.">
      <${StepField} value=${goal.proteinPerLb} step=${0.1} min=${0.6} max=${1.5} ariaLabel="Protein per pound"
        format=${(v) => `${fmt(v, 2).replace(/0$/, '')} g/lb`} onChange=${(v) => set({ proteinPerLb: v })} />
    </${Field}>
    ${setExp && html`<${Field} label="Lifting Experience" hint="Sets your starting volume per muscle.">
      <${Picker} value=${exp} ariaLabel="Lifting experience" onChange=${setExp} options=${Object.entries(EXPERIENCE).map(([k, v]) => [k, v.label])} />
    </${Field}>`}
    ${checkInDay && html`<${Field} label="Weekly Check-In Day" hint="Each week on this day Forge updates your expenditure and targets.">
      <${Picker} value=${goal.checkInDay} ariaLabel="Check-in day" onChange=${(v) => set({ checkInDay: Number(v) })} options=${DAY_NAMES.map((d, i) => [i, d])} />
    </${Field}>`}`;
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

const YEAR = new Date().getFullYear();
const YEARS = Array.from({ length: YEAR - 13 - 1930 + 1 }, (_, i) => YEAR - 13 - i).map((y) => [y, String(y)]);
const HEIGHTS = range(48, 90, 1, (v) => `${v} in (${Math.floor(v / 12)}′${v % 12}″)`);
const WEIGHTS = range(80, 450, 1, (v) => `${v} lb`);

export function Onboarding() {
  const [step, setStep] = useState(0);
  const [p, setP] = useState({ sex: 'male', birthYear: 1995, heightIn: 70, weight: null, activity: 'light', startExpenditure: null });
  const [goal, setGoal] = useState({ type: 'maintain', ratePct: 0.5, dietStyle: 'balanced', proteinPerLb: 1.0, checkInDay: 1, goalWeight: null });
  const [exp, setExp] = useState('intermediate');
  const [tr, setTr] = useState(defaultTracking());
  const [trTouched, setTrTouched] = useState(false);
  const [guide, setGuide] = useState(false);
  const setGoalPart = (x) => setGoal({ ...goal, ...x });
  const profile = {
    sex: p.sex, birthYear: p.birthYear, heightIn: p.heightIn, activity: p.activity, units: 'lb', startExpenditure: p.startExpenditure || null,
  };
  const last = 6;
  const canNext = step !== 1 || (p.weight > 50 && p.birthYear > 1900 && p.heightIn > 36);
  const next = () => {
    if (step === 1 && !trTouched) setTr({ ...tr, water: suggestedWater(p.weight) });
    setStep(step + 1);
    window.scrollTo(0, 0);
  };

  const finish = () => {
    update((s) => {
      s.profile = { ...s.profile, ...profile };
      s.goal = { ...s.goal, ...goal };
      s.weights[today()] = p.weight;
      s.training.experience = exp;
      s.tracking = { ...s.tracking, ...tr };
      s.onboarded = true;
      s.createdAt = today();
      runCheckInIfDue(s);
      ensurePinned(s);
    });
    location.hash = '/today';
  };

  const est = p.weight ? (p.startExpenditure || formulaExpenditure(profile, p.weight)) : null;
  const preview = est ? computeTargets({ goal, profile }, est, p.weight) : null;
  const setTrack = (x) => { setTrTouched(true); setTr({ ...tr, ...x }); };

  let body;
  let cta = 'Continue';
  if (step === 0) {
    const tile = (g, title, sub) => html`<div class="feat"><span class="fi"><${Glyph} name=${g} /></span><div><b>${title}</b>${sub && html`<div class="fs">${sub}</div>`}</div></div>`;
    cta = 'Get Started';
    body = html`<div class="ob-welcome">
      <div class="mountains"><${Mountains} /></div>
      <span class="logo-mark"><${LogoMark} size=${104} /></span>
      <h1 class="wordmark">FORGE</h1>
      <div class="tagline">Train Smarter.<br /><span>Live Stronger.</span></div>
      <div class="feat-grid">
        ${tile('quick', 'Adaptive Nutrition')}${tile('dumbbell', 'RP-Style Training')}
        ${tile('trophy', 'Ghost Mode', 'You vs. You')}${tile('lock', 'Private by Design')}
      </div>
    </div>`;
  } else if (step === 1) {
    body = html`<h1>About You</h1>
      <p class="lead">Let's get the basics. This is only used for your calorie estimate.</p>
      <${Field} label="Sex"><${Seg} options=${[['male', 'Male'], ['female', 'Female']]} value=${p.sex} onChange=${(v) => setP({ ...p, sex: v })} /></${Field}>
      <${Field} label="Birth Year"><${Picker} right value=${p.birthYear} options=${YEARS} ariaLabel="Birth year" onChange=${(v) => setP({ ...p, birthYear: v })} /></${Field}>
      <${Field} label="Height"><${Picker} right value=${p.heightIn} options=${HEIGHTS} ariaLabel="Height in inches" display=${html`${p.heightIn}<small>in</small>`} onChange=${(v) => setP({ ...p, heightIn: v })} /></${Field}>
      <${Field} label="Current Weight"><${Picker} right value=${p.weight} options=${WEIGHTS} ariaLabel="Current weight in pounds"
        display=${p.weight ? html`${p.weight}<small>lb</small>` : html`<span class="muted">Choose</span>`} onChange=${(v) => setP({ ...p, weight: v })} /></${Field}>`;
  } else if (step === 2) {
    body = html`<h1>Activity</h1>
      <p class="lead">How active are you?</p>
      <div class="col mb16" style="gap:10px">
        ${Object.entries(ACTIVITY).filter(([, a]) => !a.hidden || p.activity === 'extreme').map(([k, a]) => html`<${OptionCard} on=${p.activity === k}
          glyph=${ACT_ICON[k]?.[0] || 'burst'} color=${ACT_ICON[k]?.[1] || '#f2c224'} title=${a.label} sub=${a.hint}
          onClick=${() => setP({ ...p, activity: k })} />`)}
      </div>
      <${Field} label="Current Expenditure" opt="Optional"
        hint="If MacroFactor or another app has been estimating your TDEE, enter its latest number. It's a better starting point than any formula.">
        <div class="input-wrap has-prefix"><span class="prefix"><${Icon} name="left" /></span>
          <${NumInput} decimal=${false} value=${p.startExpenditure} onChange=${(v) => setP({ ...p, startExpenditure: v })} suffix="cal/day"
            placeholder=${p.weight ? fmt(formulaExpenditure(profile, p.weight)) : '2,600'} /></div>
      </${Field}>`;
  } else if (step === 3) {
    body = html`<h1>Your Goal</h1><p class="lead">What's your goal?</p><${GoalFields} goal=${goal} weight=${p.weight} set=${setGoalPart} />`;
  } else if (step === 4) {
    body = html`<h1>Macros</h1><p class="lead">Set your diet style & protein goal.</p>
      <${DietFields} goal=${goal} set=${setGoalPart} exp=${exp} setExp=${setExp} checkInDay=${false} />`;
  } else if (step === 5) {
    body = html`<h1>What You Track</h1><p class="lead">Track what matters.</p>
      <${TrackFields} tr=${tr} set=${setTrack} />
      <button class="row-card mt8" onClick=${() => setGuide(true)}>
        <span class="rc-ic"><${Glyph} name="heart" color="#ff5fb4" /></span>
        <div class="grow"><div class="rt">Set up Apple Health</div><div class="rs">(Optional${isIOS ? '' : ', iPhone only'})</div></div>
        <span class="chev"><${Icon} name="right" /></span>
      </button>
      <p class="tiny muted mt8">You can change all of this later in Settings → Health Tracking.</p>
      <${Sheet} open=${guide} onClose=${() => setGuide(false)} title="Apple Health"><${HealthGuide} compact /></${Sheet}>`;
  } else {
    cta = 'Let\u2019s Go';
    const share = (k, kc) => (preview ? (preview[k] * kc) / preview.kcal : 0);
    const arc = (k, kc, color, glyph, label) => html`<div class="ma">
      <${Rings} size=${92} stroke=${9} rings=${[{ pct: Math.max(0.18, Math.min(1, share(k, kc) * 2.2)), color, track: 'rgba(255,255,255,.08)' }]}
        label=${`${preview?.[k]} grams ${label}`}><span class="fi" style="width:30px;height:30px"><${Glyph} name=${glyph} color=${color} /></span><//>
      <div class="mv">${preview?.[k]}g</div><div class="mk">${label}</div></div>`;
    body = html`<div class="allset">
      <div class="ok"><${Icon} name="check" /></div>
      <h1>You're All Set!</h1>
      <p class="lead" style="margin-bottom:22px">Here are your personalized targets based on your inputs.</p>
      ${preview && html`<div style="display:flex;justify-content:center">
        <${Rings} size=${220} stroke=${14} rings=${[{ pct: 0.78, color: 'var(--good)', track: 'rgba(24,180,173,.35)' }]} label=${`${fmt(preview.kcal)} calories per day`}>
          <div class="big">${fmt(preview.kcal)}</div><div class="lbl">cal/day</div>
        <//></div>
      <div class="macro-arcs">
        ${arc('protein', 4, 'var(--protein)', 'drumstick', 'Protein')}${arc('carbs', 4, 'var(--carbs)', 'grain', 'Carbs')}${arc('fat', 9, 'var(--fat)', 'avocado', 'Fats')}
      </div>`}
      <div class="tip-card">
        <span class="fi"><${Glyph} name="bulb" /></span>
        <div><b>Pro Tips:</b><p>Track consistently, hit your protein goal, and prioritize whole foods. Weigh in most mornings: your targets adapt to your real data within 2–3 weeks.</p></div>
      </div>
      <p class="tiny muted mt12">Starting expenditure estimate: ${fmt(est)} cal/day${p.startExpenditure ? ' (yours)' : ' (formula)'}.</p>
    </div>`;
  }

  return html`<div class="ob">
    ${step > 0 && html`<div><button class="nav-back" onClick=${() => { setStep(step - 1); window.scrollTo(0, 0); }} aria-label="Back"><${Icon} name="left" /></button></div>`}
    <div class="ob-body">${body}</div>
    <div class="ob-foot">
      <button class="btn primary xl" disabled=${!canNext} onClick=${() => (step < last ? next() : finish())}>${cta} <${Icon} name="arrow" /></button>
    </div>
  </div>`;
}

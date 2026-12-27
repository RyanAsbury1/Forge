import { html, useState, today, fmt } from '../lib.js';
import { update } from '../store.js';
import {
  ACTIVITY, DIET_STYLES, PROTEIN_LEVELS, computeTargets, formulaExpenditure, runCheckInIfDue,
} from '../nutrition/algo.js';
import { EXPERIENCE } from '../training/library.js';
import { Seg, Chips, Field, NumInput } from './components.js';
import { DAY_NAMES } from '../lib.js';

export const RATE_OPTIONS = {
  lose: [[0.25, 'Gentle'], [0.5, 'Moderate'], [0.75, 'Fast'], [1.0, 'Aggressive']],
  gain: [[0.1, 'Lean'], [0.25, 'Moderate'], [0.5, 'Fast']],
};

export function GoalFields({ goal, weight, set }) {
  return html`
    <${Field} label="Goal">
      <${Seg} options=${[['lose', 'Lose fat'], ['maintain', 'Maintain'], ['gain', 'Build muscle']]}
        value=${goal.type} onChange=${(v) => set({ type: v, ratePct: v === 'lose' ? 0.5 : v === 'gain' ? 0.25 : goal.ratePct })} />
    </${Field}>
    ${goal.type !== 'maintain' && html`<${Field} label="Rate (% of body weight per week)"
      hint=${goal.type === 'gain' ? 'Slower gains keep fat gain low. 0.25%/wk suits most intermediates.' : 'Faster cuts cost more muscle and training performance. 0.5–0.75%/wk is a good middle.'}>
      <div class="col">
        ${RATE_OPTIONS[goal.type].map(([v, label]) => html`<button class=${`option ${goal.ratePct === v ? 'on' : ''}`} aria-pressed=${goal.ratePct === v} onClick=${() => set({ ratePct: v })}>
          <div class="grow"><b>${label}</b> · ${v}%/wk</div>
          <div class="muted num">${weight ? `${fmt((v / 100) * weight, 2)} lb/wk` : ''}</div>
        </button>`)}
      </div>
    </${Field}>`}
    ${goal.type !== 'maintain' && html`<${Field} label="Goal weight (optional)">
      <${NumInput} value=${goal.goalWeight} onChange=${(v) => set({ goalWeight: v })} suffix="lb" placeholder="e.g. 175" />
    </${Field}>`}`;
}

export function DietFields({ goal, set }) {
  return html`
    <${Field} label="Diet style">
      <${Chips} options=${Object.entries(DIET_STYLES).map(([k, v]) => [k, v.label])} value=${goal.dietStyle}
        onChange=${(v) => v && set({ dietStyle: v })} />
      <div class="tiny muted mt8">${DIET_STYLES[goal.dietStyle]?.hint}</div>
    </${Field}>
    <${Field} label="Protein">
      <${Chips} options=${PROTEIN_LEVELS.map((p) => [p.v, p.label])} value=${goal.proteinPerLb}
        onChange=${(v) => v && set({ proteinPerLb: v })} />
      <div class="tiny muted mt8">${PROTEIN_LEVELS.find((p) => p.v === goal.proteinPerLb)?.hint}</div>
    </${Field}>
    <${Field} label="Weekly check-in day" hint="Each week on this day the app updates your expenditure and targets.">
      <select class="input" value=${goal.checkInDay} onChange=${(e) => set({ checkInDay: Number(e.target.value) })}>
        ${DAY_NAMES.map((d, i) => html`<option value=${i}>${d}</option>`)}
      </select>
    </${Field}>`;
}

export function Onboarding() {
  const [step, setStep] = useState(0);
  const [p, setP] = useState({ sex: 'male', birthYear: 1995, ft: 5, inch: 10, weight: null, activity: 'light', startExpenditure: null });
  const [goal, setGoal] = useState({ type: 'maintain', ratePct: 0.5, dietStyle: 'balanced', proteinPerLb: 1.0, checkInDay: 1, goalWeight: null });
  const [exp, setExp] = useState('intermediate');
  const setGoalPart = (x) => setGoal({ ...goal, ...x });
  const profile = {
    sex: p.sex, birthYear: p.birthYear, heightIn: (p.ft || 0) * 12 + (p.inch || 0), activity: p.activity,
    units: 'lb', startExpenditure: p.startExpenditure || null,
  };
  const steps = 6;
  const canNext = step !== 1 || (p.weight > 50 && p.birthYear > 1900 && profile.heightIn > 36);

  const finish = () => {
    update((s) => {
      s.profile = { ...s.profile, ...profile };
      s.goal = { ...s.goal, ...goal };
      s.weights[today()] = p.weight;
      s.training.experience = exp;
      s.onboarded = true;
      s.createdAt = today();
      runCheckInIfDue(s);
    });
    location.hash = '/today';
  };

  const est = p.weight ? (p.startExpenditure || formulaExpenditure(profile, p.weight)) : null;
  const preview = est ? computeTargets({ goal, profile }, est, p.weight) : null;

  let body;
  if (step === 0) {
    body = html`<div class="col" style="gap:14px">
      <h1>Forge</h1>
      <p class="muted">Nutrition coaching and hypertrophy training in one app, all stored on your phone.</p>
      <div class="card"><h3>Adaptive nutrition</h3><p class="small muted mt8">Log food and weigh in. Each week the app estimates your real energy expenditure from your intake and weight trend, then adjusts your calories and macros to keep you on your goal.</p></div>
      <div class="card"><h3>RP-style training</h3><p class="small muted mt8">Build mesocycles around the muscles (and parts of muscles) you want to grow. Reps-in-reserve climb weekly, volume adjusts from your feedback, and every set gets a weight and rep target.</p></div>
    </div>`;
  } else if (step === 1) {
    body = html`<h2 class="mb8">About you</h2>
      <p class="small muted mb8">Used for your starting estimate only. Your logged data takes over within a few weeks.</p>
      <${Field} label="Sex (for the metabolic formula)"><${Seg} options=${[['male', 'Male'], ['female', 'Female']]} value=${p.sex} onChange=${(v) => setP({ ...p, sex: v })} /></${Field}>
      <${Field} label="Birth year"><${NumInput} decimal=${false} value=${p.birthYear} onChange=${(v) => setP({ ...p, birthYear: v })} /></${Field}>
      <${Field} label="Height"><div class="grid2">
        <${NumInput} decimal=${false} value=${p.ft} onChange=${(v) => setP({ ...p, ft: v })} suffix="ft" />
        <${NumInput} value=${p.inch} onChange=${(v) => setP({ ...p, inch: v })} suffix="in" />
      </div></${Field}>
      <${Field} label="Current weight"><${NumInput} value=${p.weight} onChange=${(v) => setP({ ...p, weight: v })} suffix="lb" placeholder="e.g. 185" /></${Field}>`;
  } else if (step === 2) {
    body = html`<h2 class="mb8">Activity</h2>
      <div class="col mb8">
        ${Object.entries(ACTIVITY).map(([k, a]) => html`<button class=${`option ${p.activity === k ? 'on' : ''}`} aria-pressed=${p.activity === k} onClick=${() => setP({ ...p, activity: k })}>
          <div class="grow"><b>${a.label}</b><div class="small muted">${a.hint}</div></div>${p.activity === k ? '✓' : ''}
        </button>`)}
      </div>
      <${Field} label="Know your current expenditure? (optional)"
        hint="If MacroFactor (or another app) has been estimating your TDEE, enter its latest number. It's a far better starting point than any formula.">
        <${NumInput} decimal=${false} value=${p.startExpenditure} onChange=${(v) => setP({ ...p, startExpenditure: v })} suffix="kcal" placeholder=${est ? fmt(formulaExpenditure(profile, p.weight)) : ''} />
      </${Field}>`;
  } else if (step === 3) {
    body = html`<h2 class="mb8">Your goal</h2><${GoalFields} goal=${goal} weight=${p.weight} set=${setGoalPart} />`;
  } else if (step === 4) {
    body = html`<h2 class="mb8">Macros</h2><${DietFields} goal=${goal} set=${setGoalPart} />
      <${Field} label="Lifting experience" hint="Sets your starting volume per muscle.">
        <${Seg} options=${Object.entries(EXPERIENCE).map(([k, v]) => [k, v.label])} value=${exp} onChange=${setExp} />
      </${Field}>`;
  } else {
    body = html`<h2 class="mb8">Your starting targets</h2>
      ${preview && html`<div class="card">
        <div class="muted small">Daily calories</div>
        <div class="big-num num">${fmt(preview.kcal)}</div>
        <div class="grid3 mt12">
          <div><div class="small muted">Protein</div><b class="num">${preview.protein} g</b></div>
          <div><div class="small muted">Carbs</div><b class="num">${preview.carbs} g</b></div>
          <div><div class="small muted">Fat</div><b class="num">${preview.fat} g</b></div>
        </div>
        <div class="small muted mt12">Starting expenditure estimate: ${fmt(est)} kcal/day${p.startExpenditure ? ' (yours)' : ' (formula)'}.</div>
      </div>`}
      <div class="notice">
        <b>How to get accurate results</b>
        <ul class="plain small">
          <li>Weigh in most mornings, after the bathroom, before eating.</li>
          <li>Log everything you eat, even on bad days. If a day is incomplete, mark it so it's ignored.</li>
          <li>Expect the estimate to settle after about 2–3 weeks of data.</li>
        </ul>
      </div>
      <div class="notice warn small">
        <b>Install it:</b> in Safari tap Share → <b>Add to Home Screen</b>. Your data stays in this app on this phone, so make a backup from More → Backup now and then.
      </div>`;
  }

  return html`<div class="screen bare" style="padding-bottom:40px">
    <div class="steps-dots">${Array.from({ length: steps }, (_, i) => html`<i class=${i === step ? 'on' : ''}></i>`)}</div>
    ${body}
    <div class="row mt16">
      ${step > 0 && html`<button class="btn" onClick=${() => setStep(step - 1)}>Back</button>`}
      <button class="btn primary grow" disabled=${!canNext}
        onClick=${() => (step < steps - 1 ? setStep(step + 1) : finish())}>
        ${step === 0 ? 'Get started' : step < steps - 1 ? 'Next' : 'Start'}
      </button>
    </div>
  </div>`;
}

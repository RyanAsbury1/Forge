// Strategy: your goal, your nutrition program, and the weekly check-in that adjusts it.
import {
  html, useState, useEffect, today, addDays, fmt, fmtDate, fmtShort, cls, weekday, DAY_NAMES, haptic, round,
} from '../lib.js';
import { update, useStore, getState } from '../store.js';
import {
  GOALS, RATE_LIMITS, RATE_PRESETS, recommendedRate, rateLabel, weeklyLb, safety, SAFETY_TEXT, startingPlan, weekPlan,
  commitProgram, defaultProgram, DIET_STYLES, PROTEIN_LEVELS, TRAINING, expenditureModel, latestTrend, goalEta,
  reviewCheckIn, commitCheckIn, explain, REASONS, CONFIDENCE, nextCheckIn, checkInDue, allocateMacros, calorieFloor,
  proteinBaseWeight, latestBodyFat,
} from '../nutrition/algo.js';
import {
  PageHead, ProfileButton, Header, Icon, Glyph, Seg, Field, NumInput, Toggle, go, back, toast, parseRoute, stateColor,
} from './components.js';
import { hideKcal } from './dashboard.js';

const MON = [1, 2, 3, 4, 5, 6, 0];
const signed = (v, dp = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${fmt(Math.abs(v), dp)}`;

// A week of targets as stacked bars: protein, fat and carbs as shares of each day's calories.
export function WeekBars({ plan, hide }) {
  if (!plan) return null;
  const max = Math.max(...plan.map((d) => d.kcal));
  return html`<div class="pbars">
    ${MON.map((wd) => {
      const d = plan[wd];
      const tot = d.protein * 4 + d.fat * 9 + d.carbs * 4 || 1;
      const h = (d.kcal / max) * 100;
      return html`<div class=${cls('pb', wd === weekday(today()) && 'now')}>
        ${!hide && html`<span class="pb-k num">${fmt(d.kcal)}</span>`}
        <div class="pb-col" style=${`height:${Math.max(30, h)}%`}>
          <i style=${`flex:${(d.carbs * 4) / tot};background:var(--carbs)`}></i>
          <i style=${`flex:${(d.fat * 9) / tot};background:var(--fat)`}></i>
          <i style=${`flex:${(d.protein * 4) / tot};background:var(--protein)`}></i>
        </div>
        <span class="pb-d">${DAY_NAMES[wd].slice(0, 1)}</span>
      </div>`;
    })}
  </div>
  <div class="legend mt8">
    <span><i class="swatch" style="background:var(--protein)"></i>Protein ${fmt(plan[weekday(today())].protein)} g</span>
    <span><i class="swatch" style="background:var(--fat)"></i>Fat ${fmt(plan[weekday(today())].fat)} g</span>
    <span><i class="swatch" style="background:var(--carbs)"></i>Carbs ${fmt(plan[weekday(today())].carbs)} g</span>
  </div>`;
}

// ---------- The tab ----------
export function Strategy() {
  const s = useStore();
  const g = s.goal;
  const p = s.program;
  const plan = p ? weekPlan(s) : null;
  const w = latestTrend(s) || s.profile.startWeight || 170;
  const exp = expenditureModel(s).current;
  const eta = goalEta(s);
  const due = checkInDue(s);
  const hist = [...(s.checkIns || [])].filter((c) => c.type === 'weekly').reverse();
  const sf = safety(s);
  const hidden = hideKcal(s);
  return html`<div class="screen">
    <${PageHead} title="Strategy" right=${html`<${ProfileButton} />`} />
    ${due && html`<button class="card due-card" onClick=${() => go('/strategy/checkin')}>
      <span class="due-ic" aria-hidden="true"></span>
      <div class="grow"><div class="due-t">Weekly check-in ready</div><div class="due-s">See how last week went and whether your targets should change.</div></div>
      <${Icon} name="right" /></button>`}
    ${sf.maintainOnly && html`<div class="notice small">${SAFETY_TEXT[sf.reasons[0]]}</div>`}

    <h2 class="dsec-title">Program</h2>
    <div class="card prog-card">
      <div class="row between">
        <div><div class="pc-t">${p?.mode === 'manual' ? 'Manual program' : 'Coached program'}</div>
          <div class="pc-s">${p ? (p.mode === 'manual' ? 'Your numbers. Forge won’t change them.' : `${DIET_STYLES[p.diet]?.label} · ${PROTEIN_LEVELS.find((x) => x.v === p.proteinPerLb)?.label || fmt(p.proteinPerLb, 2)} protein${p.distribution === 'shift' ? ' · higher on training days' : ''}`) : 'No program yet'}</div></div>
        ${p && !hidden && html`<div class="right"><div class="mid-num num">${fmt(round(plan.reduce((a, d) => a + d.kcal, 0) / 7, 5))}</div><div class="tiny muted">avg cal/day</div></div>`}
      </div>
      ${plan && html`<div class="mt16"><${WeekBars} plan=${plan} hide=${hidden} /></div>`}
      <div class="row mt16">
        <button class="btn grow" onClick=${() => go('/strategy/program?new=1')}>New program</button>
        <button class="btn grow" disabled=${!p} onClick=${() => go(p?.mode === 'manual' ? '/strategy/manual' : '/strategy/program')}>Edit program</button>
      </div>
    </div>

    <h2 class="dsec-title">Goal</h2>
    <div class="card goal-card">
      <div class="row between">
        <div><div class="pc-t">${GOALS[g.type]?.title || 'Goal'}</div>
          <div class="pc-s">${['lose', 'gain'].includes(g.type) && g.goalWeight ? `To ${fmt(g.goalWeight, 0)} lb` : g.type === 'recomp' ? 'Hold weight while building muscle' : 'Hold your weight steady'}</div></div>
      </div>
      ${g.type !== 'maintain' && html`<div class="grid3 mt16">
        <div><div class="tiny muted">Rate</div><div class="b num">${signed(weeklyLb(g.type, g.ratePct, w), 2)} lb/wk</div></div>
        <div><div class="tiny muted">Of body weight</div><div class="b num">${fmt(g.ratePct, 2)}%/wk</div></div>
        <div><div class="tiny muted">Started</div><div class="b">${g.startDate ? fmtShort(g.startDate) : '—'}</div></div>
      </div>`}
      ${eta && !eta.reached && html`<p class="small muted mt12" style="margin-bottom:0">Likely finish: ${fmtDate(eta.date, { noRelative: true })} to ${fmtDate(eta.dateLate, { noRelative: true })}. Real progress is rarely a straight line.</p>`}
      ${eta?.reached && html`<p class="small mt12" style="margin-bottom:0">You've reached your goal weight. Set a new goal, or switch to maintenance to hold it.</p>`}
      <div class="row mt16">
        <button class="btn grow" onClick=${() => go('/strategy/goal?new=1')}>New goal</button>
        <button class="btn grow" onClick=${() => go('/strategy/goal')}>Edit goal</button>
      </div>
    </div>

    <h2 class="dsec-title">Coaching</h2>
    <div class="card list-card">
      ${!hidden && html`<button class="info-row" onClick=${() => go('/dash/expenditure')}>
        <div class="grow"><div class="il">Expenditure</div><div class="is">${CONFIDENCE[exp.state].label}: ${fmt(exp.displayLo)}–${fmt(exp.displayHi)}</div></div>
        <div class="iv num">${fmt(exp.display)}</div><${Icon} name="right" /></button>`}
      <div class="info-row"><div class="grow"><div class="il">Next check-in</div><div class="is">${s.settings.pauseCoaching ? 'Coaching is paused' : p?.mode === 'manual' ? 'Check-ins show your data; manual programs aren’t changed' : 'Targets change at most every two weeks, in small steps'}</div></div>
        <div class="iv">${s.settings.pauseCoaching ? 'Paused' : due ? 'Now' : fmtDate(nextCheckIn(s))}</div></div>
      <label class="info-row"><div class="grow"><div class="il">Check-in day</div></div>
        <select class="input inline" value=${g.checkInDay} onChange=${(e) => update((st) => { st.goal.checkInDay = Number(e.target.value); })}>
          ${MON.map((d) => html`<option value=${d}>${DAY_NAMES[d]}</option>`)}</select></label>
      <label class="info-row"><div class="grow"><div class="il">Pause coaching</div><div class="is">Keep logging; targets stay as they are</div></div>
        <${Toggle} checked=${s.settings.pauseCoaching} onChange=${(v) => update((st) => { st.settings.pauseCoaching = v; })} label="Pause coaching" /></label>
    </div>

    ${hist.length > 0 && html`<h2 class="dsec-title">Check-in history</h2>
      <div class="card list-card">${hist.slice(0, 12).map((c) => html`<button class="info-row" onClick=${() => go(`/strategy/checkin?id=${c.id}`)}>
        <div class="grow"><div class="il">${fmtDate(c.date, { noRelative: true })}</div><div class="is">${c.declined ? 'Kept your targets' : REASONS[c.reason]}</div></div>
        <div class=${cls('iv num', c.delta < 0 && 'down', c.delta > 0 && 'up')}>${c.delta ? `${signed(c.delta)} cal` : '–'}</div><${Icon} name="right" /></button>`)}</div>`}
    ${(s.goalHistory || []).length > 0 && html`<h2 class="dsec-title">Past goals</h2>
      <div class="card list-card">${[...s.goalHistory].reverse().slice(0, 8).map((h) => html`<div class="info-row">
        <div class="grow"><div class="il">${GOALS[h.type]?.title}</div><div class="is">${h.startDate ? fmtShort(h.startDate) : ''} – ${fmtShort(h.endDate)}</div></div>
        <div class="iv num">${h.startWeight ? `${fmt(h.startWeight, 0)} → ${fmt(h.endWeight ?? h.goalWeight, 0)} lb` : ''}</div></div>`)}</div>`}
  </div>`;
}

// ---------- Shared flow shell ----------
export function Flow({ step, steps, title, onBack, children, cta, ctaDisabled, onNext, secondary }) {
  useEffect(() => { window.scrollTo(0, 0); }, [step]);
  return html`<div class="screen flow">
    <header class="flow-head">
      <button class="nav-back" aria-label="Back" onClick=${onBack}><${Icon} name="left" /></button>
      <div class="flow-prog" role="progressbar" aria-valuenow=${step + 1} aria-valuemax=${steps}><i style=${`width:${((step + 1) / steps) * 100}%`}></i></div>
      <span class="tiny muted num">${step + 1} of ${steps}</span>
    </header>
    ${title && html`<h1 class="flow-title">${title}</h1>`}
    <div class="flow-body">${children}</div>
    <div class="flow-foot">
      ${secondary}
      ${cta && html`<button class="btn primary block xl" disabled=${ctaDisabled} onClick=${() => { haptic(); onNext(); }}>${cta}</button>`}
    </div>
  </div>`;
}
export function Choice({ on, onClick, title, sub, glyph, color, badge }) {
  return html`<button class=${cls('choice', on && 'on')} aria-pressed=${!!on} onClick=${() => { haptic(); onClick(); }}>
    ${glyph && html`<span class="ch-ic" style=${stateColor(color) ? `color:${color}` : ''}><${Glyph} name=${glyph} /></span>`}
    <div class="grow"><div class="ch-t">${title}${badge && html` <span class="tag accent">${badge}</span>`}</div>${sub && html`<div class="ch-s">${sub}</div>`}</div>
    <span class="ch-radio"></span>
  </button>`;
}

// Weight picker: a large number with a ruler-style slider and ± buttons.
export function WeightDial({ value, onChange, min = 80, max = 450, step = 0.5, unit = 'lb' }) {
  return html`<div class="dial">
    <div class="dial-v num">${fmt(value, step < 1 ? 1 : 0)}<span>${unit}</span></div>
    <div class="row" style="gap:10px">
      <button class="icon-btn" aria-label="Less" onClick=${() => onChange(Math.max(min, Math.round((value - step) * 10) / 10))}><${Icon} name="minus" /></button>
      <input class="ruler" type="range" min=${min} max=${max} step=${step} value=${value} aria-label="Weight"
        onInput=${(e) => onChange(Number(e.target.value))} />
      <button class="icon-btn" aria-label="More" onClick=${() => onChange(Math.min(max, Math.round((value + step) * 10) / 10))}><${Icon} name="plus" /></button>
    </div>
  </div>`;
}

// ---------- Goal flow (also used by onboarding) ----------
export function GoalSteps({ draft, set, step, weight, st }) {
  const s = st || getState();
  const sf = safety(s);
  const type = draft.type;
  const lim = RATE_LIMITS[type] || [0, 0];
  const rec = recommendedRate(s, type);
  if (step === 0) {
    return html`<div class="col">
      ${sf.maintainOnly && html`<div class="notice small">${SAFETY_TEXT[sf.reasons[0]]}</div>`}
      ${[['lose', 'scale', 'Lose fat while keeping muscle'], ['maintain', 'target', 'Stay at about your current weight'], ['gain', 'muscle', 'Add muscle with a small surplus'], ['recomp', 'dumbbell', 'Hold weight, trade fat for muscle over time']]
        .filter(([k]) => !sf.maintainOnly || k === 'maintain')
        .map(([k, glyph, sub]) => html`<${Choice} on=${type === k} glyph=${glyph} title=${GOALS[k].label} sub=${sub}
          onClick=${() => set({ type: k, ratePct: k === 'maintain' ? 0 : recommendedRate(s, k), goalWeight: k === 'lose' ? Math.round(weight * 0.92) : k === 'gain' ? Math.round(weight * 1.05) : null })} />`)}
    </div>`;
  }
  if (step === 1) {
    const gw = draft.goalWeight ?? Math.round(weight);
    const diff = gw - weight;
    const wrongWay = (type === 'lose' && diff >= 0) || (type === 'gain' && diff <= 0);
    return html`<div>
      <p class="muted">You're at about ${fmt(weight, 1)} lb. Where do you want to end up?</p>
      <${WeightDial} value=${gw} onChange=${(v) => set({ goalWeight: v })} min=${Math.round(weight * 0.6)} max=${Math.round(weight * 1.4)} />
      <p class=${cls('center small mt12', wrongWay ? 'warn-text' : 'muted')}>${wrongWay ? `That's ${type === 'lose' ? 'above' : 'below'} where you are now.` : `${signed(diff, 1)} lb (${signed((diff / weight) * 100, 1)}%)`}</p>
    </div>`;
  }
  // step 2: rate
  const pct = draft.ratePct;
  const lbwk = weeklyLb(type, pct, weight);
  const maxRate = sf.maxRate != null ? Math.min(lim[1], sf.maxRate) : lim[1];
  return html`<div>
    <div class="rate-hero">
      <div class="rate-v num">${signed(lbwk, 2)}<span>lb / week</span></div>
      <div class="rate-l">${rateLabel(type, pct, rec)}</div>
    </div>
    <input class="ruler" type="range" min=${lim[0]} max=${maxRate} step="0.05" value=${pct} aria-label="Rate, percent of body weight per week"
      onInput=${(e) => set({ ratePct: Number(e.target.value) })} />
    <div class="row between tiny muted mt4"><span>Slower</span><span>Faster</span></div>
    <div class="grid3 mt16">
      <div class="mini-stat"><div class="tiny muted">Per week</div><b class="num">${fmt(pct, 2)}% BW</b></div>
      <div class="mini-stat"><div class="tiny muted">Per month</div><b class="num">${signed(lbwk * 4.35, 1)} lb</b></div>
      <div class="mini-stat"><div class="tiny muted">Suggested</div><b class="num">${fmt(rec, 2)}%</b></div>
    </div>
    <div class="chips mt16">${(RATE_PRESETS[type] || []).filter(([v]) => v <= maxRate + 1e-9).map(([v, l]) => html`<button class=${cls('chip', Math.abs(v - pct) < 0.01 && 'on')} onClick=${() => set({ ratePct: v })}>${l} · ${fmt(v, 2)}%</button>`)}</div>
    <p class="small muted mt16">${type === 'lose' ? 'Slower loss keeps more muscle and makes hunger and training easier. Leaner people and experienced lifters do better toward the slow end.'
      : type === 'gain' ? 'A small surplus adds muscle with less fat. Newer lifters can gain a little faster.'
        : 'Recomposition works best for newer lifters or after a break. Expect the scale to move slowly.'}</p>
    ${sf.medical && html`<div class="notice small mt8">${SAFETY_TEXT.medical}</div>`}
  </div>`;
}

export function goalStepCount(type) { return type === 'maintain' ? 1 : type === 'recomp' ? 2 : 3; }
// Step indexes skip the goal-weight step for recomposition.
export const goalStepAt = (type, i) => (type === 'recomp' && i === 1 ? 2 : i);

export function saveGoal(st, draft) {
  const w = latestTrend(st) || st.profile.startWeight;
  if (st.goal?.startDate && st.onboarded) {
    st.goalHistory = [...(st.goalHistory || []), { ...st.goal, endDate: today(), endWeight: w }];
  }
  st.goal = {
    ...st.goal, type: draft.type, ratePct: draft.type === 'maintain' ? 0 : draft.ratePct,
    goalWeight: ['lose', 'gain'].includes(draft.type) ? draft.goalWeight : null, startDate: today(), startWeight: w,
  };
}

export function GoalFlow() {
  const s = useStore();
  const { params } = parseRoute();
  const w = latestTrend(s) || s.profile.startWeight || 170;
  const [draft, setDraft] = useState(() => (params.new ? { type: s.goal.type, ratePct: s.goal.ratePct || recommendedRate(s, s.goal.type), goalWeight: s.goal.goalWeight } : { ...s.goal }));
  const [i, setI] = useState(0);
  const n = goalStepCount(draft.type) + 1;
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const isSummary = i === n - 1;
  const preview = (() => {
    const st = { ...s, goal: { ...s.goal, ...draft } };
    return startingPlan(st, st.goal, s.program || defaultProgram());
  })();
  const eta = goalEta(s, draft, w);
  const finish = () => {
    update((st) => {
      saveGoal(st, draft);
      if (st.program?.mode !== 'manual') {
        const plan = startingPlan(st, st.goal, st.program || defaultProgram());
        commitProgram(st, { ...(st.program || defaultProgram()), mode: 'coached', avgKcal: plan.kcal, start: today() });
      }
    });
    toast('Goal saved');
    go('/strategy');
  };
  const titles = ['What’s your goal?', 'Goal weight', 'How fast?'];
  return html`<${Flow} step=${i} steps=${n} onBack=${() => (i ? setI(i - 1) : back('/strategy'))}
    title=${isSummary ? 'Your new goal' : titles[goalStepAt(draft.type, i)]}
    cta=${isSummary ? 'Save Goal' : 'Next'} onNext=${() => (isSummary ? finish() : setI(i + 1))}
    ctaDisabled=${!isSummary && goalStepAt(draft.type, i) === 1 && ((draft.type === 'lose' && draft.goalWeight >= w) || (draft.type === 'gain' && draft.goalWeight <= w))}>
    ${!isSummary && html`<${GoalSteps} draft=${draft} set=${set} step=${goalStepAt(draft.type, i)} weight=${w} />`}
    ${isSummary && html`<div class="col">
      <div class="card sum-card"><div class="tiny muted">Starting daily budget</div>
        <div class="big-num mt4">${hideKcal(s) ? '—' : fmt(preview.kcal)}<span class="unit">cal</span></div>
        <div class="small muted mt4">${preview.state === 'insufficient' ? 'Based on your profile for now. Forge will adjust it as it learns your real expenditure.' : `From your current expenditure estimate of about ${fmt(round(preview.tdee, 25))} cal.`}</div>
        ${preview.notes.includes('floor') && html`<div class="notice small mt8">Held at your minimum of ${fmt(preview.floor)} cal. Going lower isn't recommended without medical supervision.</div>`}
        ${preview.notes.includes('capped') && html`<div class="notice small mt8">This rate would need a very large deficit, so the target is capped at 25% below expenditure. Expect slower progress than the rate suggests.</div>`}
        ${preview.notes.includes('large') && html`<div class="tiny muted mt8">That's a fairly large deficit. Watch your energy, sleep and training, and slow down if they suffer.</div>`}
      </div>
      <div class="card sum-card"><div class="tiny muted">${GOALS[draft.type].title}</div>
        <div class="b mt4">${draft.type === 'maintain' ? 'Hold around your current weight' : `${signed(weeklyLb(draft.type, draft.ratePct, w), 2)} lb a week (${fmt(draft.ratePct, 2)}% of body weight)`}</div>
        ${eta && !eta.reached && html`<div class="small muted mt4">Likely reaching ${fmt(draft.goalWeight, 0)} lb between ${fmtDate(eta.date, { noRelative: true })} and ${fmtDate(eta.dateLate, { noRelative: true })}</div>`}
      </div>
      <p class="small muted">${s.program?.mode === 'manual' ? 'You’re on a manual program, so your targets stay as you set them. Switch to a coached program to have Forge set and adjust them.' : 'Your coached program updates to this goal. After that, weekly check-ins adjust it in small steps when your data says it’s needed.'}</p>
    </div>`}
  </${Flow}>`;
}

// ---------- Program flow ----------
export function ProgramSteps({ draft, set, step, st }) {
  const s = st || getState();
  const bf = latestBodyFat(s);
  if (step === 0) {
    return html`<div class="col">
      <${Choice} on=${draft.mode === 'coached'} glyph="strategy" color="#9c88ff" title="Coached" badge="Adaptive" sub="Forge sets your targets from your goal and adjusts them at weekly check-ins." onClick=${() => set({ mode: 'coached' })} />
      <${Choice} on=${draft.mode === 'manual'} glyph="gear" title="Manual" sub="Enter your own calories and macros. Forge tracks your data but won't change them." onClick=${() => set({ mode: 'manual' })} />
    </div>`;
  }
  if (step === 1) {
    return html`<div class="col">${Object.entries(DIET_STYLES).map(([k, d]) => html`<${Choice} on=${draft.diet === k} title=${d.label} sub=${d.hint} onClick=${() => set({ diet: k })} />`)}</div>`;
  }
  if (step === 2) {
    return html`<div class="col">
      <p class="muted" style="margin:0 2px 4px">This shifts the carb and fat split a little toward what your training uses.</p>
      ${Object.entries(TRAINING).map(([k, d]) => html`<${Choice} on=${draft.training === k} title=${d.label} onClick=${() => set({ training: k })} />`)}
    </div>`;
  }
  if (step === 3) {
    return html`<div class="col">
      ${PROTEIN_LEVELS.map((x) => html`<${Choice} on=${draft.proteinPerLb === x.v} title=${x.label} sub=${x.hint} onClick=${() => set({ proteinPerLb: x.v })} />`)}
      ${bf && html`<label class="toggle-row card"><span class="grow"><b>Base it on lean mass</b><div class="tiny muted">Uses the weight you'd be at 15% body fat. Helpful if you have a lot to lose.</div></span>
        <${Toggle} checked=${draft.proteinBase === 'lean'} onChange=${(v) => set({ proteinBase: v ? 'lean' : 'weight' })} label="Lean mass protein" /></label>`}
    </div>`;
  }
  // step 4: distribution
  return html`<div class="col">
    <${Choice} on=${draft.distribution === 'even'} title="Same every day" sub="The simplest option. Works for most people." onClick=${() => set({ distribution: 'even' })} />
    <${Choice} on=${draft.distribution === 'shift'} title="More on some days" sub="Move calories (as carbs) to the days you choose, with the same weekly total." onClick=${() => set({ distribution: 'shift', highDays: draft.highDays?.length ? draft.highDays : [1, 3, 5] })} />
    ${draft.distribution === 'shift' && html`<div class="card">
      <div class="small muted mb8">Higher days</div>
      <div class="day-pick">${MON.map((d) => html`<button class=${cls((draft.highDays || []).includes(d) && 'on')} aria-pressed=${(draft.highDays || []).includes(d)}
        onClick=${() => { const hd = new Set(draft.highDays || []); if (hd.has(d)) hd.delete(d); else hd.add(d); set({ highDays: [...hd] }); }}>${DAY_NAMES[d].slice(0, 3)}</button>`)}</div>
      <div class="small muted mt12 mb8">How much more</div>
      <${Seg} small value=${draft.shiftPct} onChange=${(v) => set({ shiftPct: v })} options=${[[0.1, '+10%'], [0.15, '+15%'], [0.25, '+25%']]} />
    </div>`}
  </div>`;
}

export function ProgramReady({ draft, st }) {
  const s = st || getState();
  const w = latestTrend(s) || s.profile.startWeight || 170;
  const plan = weekPlan(s, draft, w);
  const day = plan[weekday(today())];
  const pb = proteinBaseWeight(s, w, draft.proteinBase);
  const hidden = hideKcal(s);
  return html`<div class="col">
    <div class="card"><${WeekBars} plan=${plan} hide=${hidden} /></div>
    <div class="card list-card">
      ${!hidden && html`<div class="info-row"><div class="grow"><div class="il">Calories</div><div class="is">From your goal and current expenditure estimate</div></div><div class="iv num">${fmt(draft.avgKcal)} avg</div></div>`}
      <div class="info-row"><div class="grow"><div class="il">Protein first</div><div class="is">${fmt(draft.proteinPerLb, 1)} g per lb of ${draft.proteinBase === 'lean' ? `lean-adjusted weight (${fmt(pb, 0)} lb)` : 'body weight'}</div></div><div class="iv num">${fmt(day.protein)} g</div></div>
      <div class="info-row"><div class="grow"><div class="il">Fat</div><div class="is">${draft.diet === 'lowfat' ? 'Kept near 20% of calories' : draft.diet === 'lowcarb' || draft.diet === 'keto' ? 'Fills most of what carbs leave' : 'About 25–30% of calories'}, never below a healthy minimum</div></div><div class="iv num">${fmt(day.fat)} g</div></div>
      <div class="info-row"><div class="grow"><div class="il">Carbs</div><div class="is">${draft.diet === 'keto' ? 'Held at about 30 g' : 'Whatever calories remain'}</div></div><div class="iv num">${fmt(day.carbs)} g</div></div>
    </div>
    <p class="small muted">Numbers are rounded to the nearest 5 g, so the macros can differ from the calorie target by a few calories.</p>
  </div>`;
}

export function ProgramFlow() {
  const s = useStore();
  const { params } = parseRoute();
  const base = s.program || defaultProgram();
  const [draft, setDraft] = useState(() => ({ ...base, mode: params.new ? 'coached' : base.mode }));
  const [i, setI] = useState(0);
  const [building, setBuilding] = useState(false);
  const set = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const N = 6; // mode, diet, training, protein, distribution, ready
  const next = () => {
    if (i === 0 && draft.mode === 'manual') { go('/strategy/manual?from=program'); return; }
    if (i === 4) {
      const plan = startingPlan(getState(), s.goal, draft);
      const avgKcal = params.new || !s.program || s.program.mode === 'manual' ? plan.kcal : (s.program.avgKcal || plan.kcal);
      set({ avgKcal });
      setBuilding(true);
      setTimeout(() => { setBuilding(false); setI(5); }, 1400);
      return;
    }
    if (i === 5) {
      update((st) => { commitProgram(st, { ...draft, start: params.new ? today() : (st.program?.start || today()) }); });
      toast('Program saved');
      go('/strategy');
      return;
    }
    setI(i + 1);
  };
  if (building) {
    return html`<div class="screen flow building"><div class="build-anim"><span></span><span></span><span></span></div>
      <h2 class="center mt16">Building your program</h2><p class="muted center">Protein first, then fat, then carbs.</p></div>`;
  }
  const titles = ['How should targets be set?', 'Diet style', 'How do you train?', 'Protein', 'Spread across the week', 'Your program is ready'];
  return html`<${Flow} step=${i} steps=${N} onBack=${() => (i ? setI(i - 1) : back('/strategy'))} title=${titles[i]}
    cta=${i === 5 ? 'Start Program' : i === 0 && draft.mode === 'manual' ? 'Set my numbers' : 'Next'} onNext=${next}
    ctaDisabled=${i === 4 && draft.distribution === 'shift' && !(draft.highDays || []).length}>
    ${i < 5 ? html`<${ProgramSteps} draft=${draft} set=${set} step=${i} />` : html`<${ProgramReady} draft=${draft} />`}
  </${Flow}>`;
}

// ---------- Manual program ----------
export function ManualProgram() {
  const s = useStore();
  const w = latestTrend(s) || s.profile.startWeight || 170;
  const cur = s.program?.mode === 'manual' && s.program.manual ? s.program.manual
    : (() => { const t = weekPlan(s)?.[weekday(today())] || allocateMacros({ kcal: 2000, weightLb: w }); return { all: { kcal: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs }, days: null }; })();
  const [m, setM] = useState(() => JSON.parse(JSON.stringify(cur)));
  const [perDay, setPerDay] = useState(!!cur.days);
  const [day, setDay] = useState(1);
  const row = perDay ? (m.days?.[day] || m.all) : m.all;
  const setRow = (k, v) => setM((x) => {
    const n = JSON.parse(JSON.stringify(x));
    if (perDay) { n.days = n.days || Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { ...n.all }])); n.days[day][k] = v; } else n.all[k] = v;
    return n;
  });
  const fromMacros = Math.round((row.protein || 0) * 4 + (row.fat || 0) * 9 + (row.carbs || 0) * 4);
  const floor = calorieFloor(s, w);
  const save = () => {
    const rows = perDay ? Object.values(m.days || {}) : [m.all];
    if (rows.some((r) => !r.kcal || r.protein == null || r.fat == null || r.carbs == null)) { toast('Fill in calories and all three macros'); return; }
    update((st) => { commitProgram(st, { ...(st.program || defaultProgram()), mode: 'manual', manual: perDay ? m : { all: m.all, days: null } }); });
    toast('Manual program saved');
    go('/strategy');
  };
  return html`<div class="screen">
    <${Header} backTo="" title="Manual program" sub="Set your own daily targets. Forge keeps estimating your expenditure but won't change these." />
    <label class="toggle-row card"><span class="grow"><b>Different targets by day</b></span><${Toggle} checked=${perDay} onChange=${setPerDay} label="Different by day" /></label>
    ${perDay && html`<div class="day-pick mb16">${MON.map((d) => html`<button class=${cls(d === day && 'on')} onClick=${() => setDay(d)}>${DAY_NAMES[d].slice(0, 3)}</button>`)}</div>`}
    <div class="card">
      <${Field} label="Calories"><${NumInput} value=${row.kcal} onChange=${(v) => setRow('kcal', v)} decimal=${false} suffix="cal" /></${Field}>
      <div class="grid3">
        <${Field} label="Protein"><${NumInput} value=${row.protein} onChange=${(v) => setRow('protein', v)} decimal=${false} suffix="g" /></${Field}>
        <${Field} label="Fat"><${NumInput} value=${row.fat} onChange=${(v) => setRow('fat', v)} decimal=${false} suffix="g" /></${Field}>
        <${Field} label="Carbs"><${NumInput} value=${row.carbs} onChange=${(v) => setRow('carbs', v)} decimal=${false} suffix="g" /></${Field}>
      </div>
      <div class=${cls('small', Math.abs(fromMacros - (row.kcal || 0)) > 50 ? 'warn-text' : 'muted')}>Macros add up to ${fmt(fromMacros)} cal${row.kcal ? ` (${signed(fromMacros - row.kcal)} vs. your calorie target)` : ''}.</div>
      ${row.kcal && row.kcal < floor && html`<div class="notice small mt8">That's below ${fmt(floor)} cal, the lowest Forge recommends for you without medical supervision.</div>`}
      <button class="link-btn small mt8" onClick=${() => setRow('carbs', Math.max(0, Math.round(((row.kcal || 0) - (row.protein || 0) * 4 - (row.fat || 0) * 9) / 4 / 5) * 5))}>Fill carbs from calories</button>
    </div>
    <button class="btn primary block xl" onClick=${save}>Done</button>
  </div>`;
}

// ---------- Weekly check-in ----------
export function CheckIn() {
  const s = useStore();
  const { params } = parseRoute();
  const past = params.id ? s.checkIns.find((c) => c.id === params.id) : null;
  const [ci] = useState(() => past || reviewCheckIn(getState()));
  const changes = ci.delta && !ci.declined && !past;
  const w = ci.trendWeight;
  const after = changes ? weekPlan(s, { ...s.program, avgKcal: ci.newKcal }, w) : null;
  const hidden = hideKcal(s);
  const done = (accept) => {
    update((st) => {
      commitCheckIn(st, accept ? ci : { ...ci, declined: true, newKcal: ci.oldKcal, delta: 0 });
    });
    toast(accept && ci.delta ? 'New targets start today' : 'Check-in saved');
    go('/strategy');
  };
  const row = (label, value, sub) => html`<div class="info-row"><div class="grow"><div class="il">${label}</div>${sub && html`<div class="is">${sub}</div>`}</div><div class="iv num">${value}</div></div>`;
  return html`<div class="screen">
    <${Header} backTo="/strategy" title=${past ? `Check-in · ${fmtShort(past.date)}` : 'Weekly Check-In'} />
    <div class=${cls('card ci-hero', ci.delta < 0 && 'down', ci.delta > 0 && 'up')}>
      <div class="tiny muted">${REASONS[ci.reason]}${ci.declined ? ' · you kept your targets' : ''}</div>
      ${!hidden && html`<div class="ci-k">${ci.delta ? html`<span class="num">${fmt(ci.oldKcal)}</span><${Icon} name="arrow" /><span class="num">${fmt(ci.newKcal)}</span>` : html`<span class="num">${fmt(ci.oldKcal)}</span>`}<small>cal / day</small></div>`}
      <p class="mt8" style="margin-bottom:0">${explain(ci)}</p>
    </div>
    ${after && html`<div class="card"><div class="small muted mb8">Your week with the new target</div><${WeekBars} plan=${after} hide=${hidden} /></div>`}
    <h2 class="dsec-title">What Forge looked at</h2>
    <div class="card list-card">
      ${row('Weight trend', ci.observedRate == null ? '—' : `${signed(ci.observedRate, 2)} lb/wk`, ci.observedSe != null ? `±${fmt(ci.observedSe * 1.28, 2)} lb/wk over ${ci.evidenceDays} days` : 'Needs at least 2 weeks of weigh-ins')}
      ${row('Goal', ci.goalType === 'maintain' ? 'Hold steady' : `${signed(ci.targetRate, 2)} lb/wk`, ci.band ? `On track between ${signed(ci.band[0], 2)} and ${signed(ci.band[1], 2)}` : '')}
      ${!hidden && row('Average intake', ci.avgIntake == null ? '—' : `${fmt(ci.avgIntake)} cal`, ci.avgTarget ? `Plan: ${fmt(ci.avgTarget)} cal` : '')}
      ${!hidden && row('Expenditure', `${fmt(ci.tdee)} cal`, `${CONFIDENCE[ci.confidence]?.label}: ${fmt(ci.tdeeLo)}–${fmt(ci.tdeeHi)}`)}
      ${row('Complete food days', `${ci.logged}/${ci.windowDays}`, ci.partial || ci.suspect ? `${ci.partial + ci.suspect} left out as incomplete` : '')}
      ${row('Weigh-ins', `${ci.weighIns}/${ci.windowDays}`)}
    </div>
    ${(ci.notes || []).includes('watch') && html`<p class="small muted">Your Apple Watch shows a big change in activity this week. Forge noted it but didn't change your targets because of it.</p>`}
    ${(ci.notes || []).includes('activity') && html`<p class="small muted">Your steps are well off your usual this week. If that continues, expenditure will follow.</p>`}
    ${(ci.notes || []).includes('rapid') && html`<div class="notice small">You're losing weight faster than 1.25% of your body weight a week. If that isn't intended, or you feel unwell, please talk to a doctor.</div>`}
    ${!past && html`<div class="col mt16">
      ${changes ? html`<button class="btn primary block xl" onClick=${() => done(true)}>Use New Targets</button>
        <button class="btn block" onClick=${() => done(false)}>Keep Current Targets</button>`
        : html`<button class="btn primary block xl" onClick=${() => done(true)}>Got It</button>`}
    </div>`}
    <p class="footnote">Forge compares your weight trend with your goal, checks your logs and context first, and only then makes a small, capped change. It waits two weeks between changes so each one has time to show.</p>
  </div>`;
}

// A compact note on the Dashboard after a check-in was applied elsewhere (shown once).
export function CheckInNotice({ ci }) {
  const dismiss = () => update((st) => { const c = st.checkIns.find((x) => x.id === ci.id); if (c) c.seen = true; });
  return html`<div class="card notice-card rise">
    <div class="row between"><b>${REASONS[ci.reason]}</b><button class="icon-btn sm" aria-label="Dismiss" onClick=${dismiss}><${Icon} name="close" /></button></div>
    <p class="small muted mt8" style="margin-bottom:0">${explain(ci)}</p>
  </div>`;
}

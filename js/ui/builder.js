import { html, useState, useEffect, useMemo, useRef, today, uid, haptic } from '../lib.js';
import { update, useStore } from '../store.js';
import {
  MUSCLES, MUSCLE_ORDER, landmarks, getExercise, EQUIPMENT, GROUPS, GROUP, GROUP_OF, groupLabel, groupMuscles, findArea,
} from '../training/library.js';
import {
  PRIORITIES, SPLITS, SPLITS_FOR_DAYS, startingSets, buildMesocycle, weekVolume, plannedSets, nextSession,
  planFromFocus, defaultFocusAreas, compareSplits,
} from '../training/engine.js';
import {
  Header, Seg, Chips, Field, NumInput, Stepper, Sheet, Icon, go, toast,
} from './components.js';
import { ExercisePicker, ExerciseInfoSheet, RegionTags } from './exercise.js';
import { refreshWeekIfUntouched } from '../motivation.js';

// Shoulders is shown as one group with its three delt heads underneath.
const groupHeader = (g) => g.areas.every((a) => !a.region);

export function VolumeSummary({ meso, week, only }) {
  const s = useStore();
  const vol = weekVolume(meso, week);
  const shown = (m) => (vol[m] || (meso.priorities?.[m] && meso.priorities[m] !== 'skip')) && (!only || GROUP_OF[m] === only);
  const row = (m, label) => {
    const lm = landmarks(s, m);
    const v = vol[m] || 0;
    const max = Math.max(lm.mrv + 4, v + 2);
    const pct = (x) => `${(x / max) * 100}%`;
    const zone = v >= lm.mrv ? ['At MRV', 'bad'] : v > lm.mavHi ? ['Above MAV', 'warn'] : v >= lm.mavLo ? ['In MAV', 'good'] : v >= lm.mev ? ['MEV+', ''] : v >= lm.mv ? ['Maintenance', ''] : ['Below MV', ''];
    return html`<div class="vol-row">
      <div class="row between small" style="margin-bottom:7px"><span>${label}${meso.priorities?.[m] === 'focus' && html`<span class="star" title="Priority">★</span>`}</span>
        <span class="num row" style="gap:8px"><span><b>${v}</b> <span class="muted">sets</span></span><span class=${`tag ${zone[1]}`}>${zone[0]}</span></span></div>
      <div class="vol" role="img" aria-label=${`${v} sets; MEV ${lm.mev}, MAV ${lm.mavLo} to ${lm.mavHi}, MRV ${lm.mrv}`}>
        <div class="mav" style=${`left:${pct(lm.mavLo)};width:${pct(lm.mavHi - lm.mavLo)}`}></div>
        <div class="fill" style=${`width:${pct(v)}`}></div>
        <div class="tick" style=${`left:${pct(lm.mev)}`} title="MEV"></div>
        <div class="tick mrv" style=${`left:${pct(lm.mrv)}`} title="MRV"></div>
      </div>
    </div>`;
  };
  return html`<div>
    ${GROUPS.map((g) => {
      const ms = groupMuscles(g.id).filter(shown);
      if (!ms.length) return null;
      if (groupHeader(g) && !only) {
        return html`<div class="vol-group">${g.label}</div>
          ${ms.map((m) => row(m, MUSCLES[m].label))}`;
      }
      return ms.map((m) => row(m, MUSCLES[m].label));
    })}
    <div class="legend mt8"><span><i class="swatch" style="background:var(--series-1)"></i>Planned sets</span>
      <span><i class="swatch" style="background:rgba(52,211,153,.4);height:8px"></i>MAV range</span>
      <span><i class="swatch" style="background:var(--text-2);width:2px;height:10px"></i>MEV</span>
      <span><i class="swatch" style="background:var(--bad);width:2px;height:10px"></i>MRV</span></div>
  </div>`;
}

function RepRangeSheet({ slot, onSave, onClose }) {
  const [lo, setLo] = useState(slot.repMin);
  const [hi, setHi] = useState(slot.repMax);
  return html`<${Sheet} open onClose=${onClose} title="Rep range">
    <p class="small muted">RP recommends mostly 5–30 reps, with most work in 8–15 for growth. Heavier compounds at the low end, isolations higher.</p>
    <div class="grid2">
      <${Field} label="Min"><${NumInput} decimal=${false} value=${lo} onChange=${setLo} /></${Field}>
      <${Field} label="Max"><${NumInput} decimal=${false} value=${hi} onChange=${setHi} /></${Field}>
    </div>
    <button class="btn primary block" onClick=${() => { if (lo > 0 && hi >= lo) onSave(lo, hi); else toast('Max must be at least min'); }}>Save</button>
  </${Sheet}>`;
}

// Edits the days of a mesocycle. mode 'draft' edits week-1 sets; 'active' edits the current week onward.
// The muscle-group bar at the top filters every day down to that group's exercises.
export function DayEditor({ meso, mutate, mode, week = 1 }) {
  const s = useStore();
  const [picker, setPicker] = useState(null); // { dayIdx, slotIdx?, muscle, add? }
  const [info, setInfo] = useState(null);
  const [reps, setReps] = useState(null);
  const [filter, setFilter] = useState(null);
  const rootRef = useRef(null);
  const setSets = (slot, v) => mutate((m) => {
    if (mode === 'draft') {
      m.days.forEach((d) => d.slots.forEach((x) => { if (x.id === slot.id) x.sets = v; }));
    } else {
      m.weekSets[week] = m.weekSets[week] || {};
      m.weekSets[week][slot.id] = v;
    }
  });
  const move = (di, si, dir) => mutate((m) => {
    const arr = m.days[di].slots;
    const j = si + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[si], arr[j]] = [arr[j], arr[si]];
  });
  const allSlots = meso.days.flatMap((d) => d.slots);
  const groupsHere = GROUPS.filter((g) => allSlots.some((sl) => GROUP_OF[sl.muscle] === g.id));
  const matches = (sl) => !filter || GROUP_OF[sl.muscle] === filter;
  const filteredCount = allSlots.filter(matches).length;
  const daysWith = meso.days.filter((d) => d.slots.some(matches)).length;

  return html`<div ref=${rootRef}>
    <div class="filter-bar">
      <${Chips} scroll options=${[['all', 'All', allSlots.length], ...groupsHere.map((g) => [g.id, g.label, allSlots.filter((sl) => GROUP_OF[sl.muscle] === g.id).length])]}
        value=${filter || 'all'} onChange=${(v) => {
          setFilter(v && v !== 'all' ? v : null);
          // Keep the bar where it is; if it was stuck under the nav, jump to the first matching day.
          const bar = rootRef.current;
          if (bar) {
            const navBottom = document.querySelector('.nav')?.getBoundingClientRect().bottom || 0;
            const top = bar.getBoundingClientRect().top;
            if (top < navBottom + 1) window.scrollTo({ top: window.scrollY + top - navBottom });
          }
        }} />
    </div>
    ${filter && html`<div class="card tight">
      <div class="row between"><b>${GROUP[filter].label}</b><span class="small muted">${filteredCount} exercise${filteredCount === 1 ? '' : 's'} · ${daysWith} day${daysWith === 1 ? '' : 's'}</span></div>
      <div class="mt12"><${VolumeSummary} meso=${meso} week=${week} only=${filter} /></div>
    </div>`}
    ${meso.days.map((d, di) => {
      const visible = d.slots.map((slot, si) => [slot, si]).filter(([slot]) => matches(slot));
      if (filter && !visible.length) return null;
      return html`<div class="card">
        <input class="input day-name" value=${d.name} aria-label="Day name"
          onChange=${(e) => mutate((m) => { m.days[di].name = e.target.value; })} />
        ${d.slots.length === 0 && html`<p class="small muted mt8">No exercises.</p>`}
        ${visible.map(([slot, si]) => {
          const ex = getExercise(s, slot.exerciseId);
          const n = mode === 'draft' ? slot.sets : plannedSets(meso, week, slot);
          return html`<div class="slot">
            <div class="row">
              <button class="grow" style="background:none;border:0;padding:0;text-align:left;color:inherit;min-width:0"
                onClick=${() => setPicker({ dayIdx: di, slotIdx: si, muscle: slot.muscle })}>
                <div class="tiny muted">${groupLabel(slot.muscle)}</div>
                <div class="sl-name">${ex?.name || 'Unknown exercise'} <span class="swap-hint"><${Icon} name="swap" /></span></div>
              </button>
              <button class="icon-btn" aria-label="Technique" onClick=${() => setInfo(slot.exerciseId)}><${Icon} name="info" /></button>
              <button class="icon-btn" aria-label="Remove exercise" onClick=${() => confirm(`Remove ${ex?.name}?`) && mutate((m) => { m.days[di].slots.splice(si, 1); })}><${Icon} name="close" /></button>
            </div>
            <div class="row wrap mt8" style="gap:6px">
              ${ex && html`<${RegionTags} ex=${ex} />`}
              ${ex && html`<span class="tag">${EQUIPMENT[ex.equip]}</span>`}
            </div>
            <div class="row between wrap mt8 slot-ctrl">
              <div class="row" style="gap:8px"><span class="small muted">Sets</span><${Stepper} value=${n} min=${1} max=${12} onChange=${(v) => setSets(slot, v)} /></div>
              <button class="btn small nowrap" aria-label="Rep range" onClick=${() => setReps({ dayIdx: di, slotIdx: si, slot })}>${slot.repMin}–${slot.repMax}<span class="muted"> reps</span></button>
              ${!filter && html`<div class="row" style="gap:6px">
                <button class="icon-btn" aria-label="Move up" disabled=${si === 0} onClick=${() => move(di, si, -1)}><${Icon} name="up" /></button>
                <button class="icon-btn" aria-label="Move down" disabled=${si === d.slots.length - 1} onClick=${() => move(di, si, 1)}><${Icon} name="down" /></button>
              </div>`}
            </div>
          </div>`;
        })}
        <button class="btn small block mt8" onClick=${() => setPicker({ dayIdx: di, muscle: filter ? groupMuscles(filter)[0] : (d.slots[0]?.muscle || 'chest'), add: true })}>
          + Add ${filter ? `${GROUP[filter].label.toLowerCase()} ` : ''}exercise</button>
      </div>`;
    })}
    ${picker && html`<${ExercisePicker} muscle=${picker.muscle} allowMuscleChange=${picker.add}
      title=${picker.add ? 'Add exercise' : 'Swap exercise'}
      currentId=${picker.add ? null : meso.days[picker.dayIdx].slots[picker.slotIdx]?.exerciseId}
      onClose=${() => setPicker(null)}
      onPick=${(ex) => {
        mutate((m) => {
          const day = m.days[picker.dayIdx];
          if (picker.add) {
            day.slots.push({ id: uid(), muscle: ex.muscle, exerciseId: ex.id, sets: 3, repMin: ex.repMin, repMax: ex.repMax });
            if (m.priorities && (!m.priorities[ex.muscle] || m.priorities[ex.muscle] === 'skip')) m.priorities[ex.muscle] = 'grow';
          } else {
            const sl = day.slots[picker.slotIdx];
            sl.exerciseId = ex.id; sl.muscle = ex.muscle; sl.repMin = ex.repMin; sl.repMax = ex.repMax;
          }
        });
        setPicker(null);
        toast(picker.add ? `Added ${ex.name}` : `Swapped to ${ex.name}`);
      }} />`}
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
    ${reps && html`<${RepRangeSheet} slot=${reps.slot} onClose=${() => setReps(null)} onSave=${(lo, hi) => {
      mutate((m) => { const sl = m.days[reps.dayIdx].slots[reps.slotIdx]; sl.repMin = lo; sl.repMax = hi; });
      setReps(null);
    }} />`}
  </div>`;
}

const defaultOpts = () => ({
  step: 0, daysPerWeek: 4, splitKey: 'ul4', weeks: 4, sessionMinutes: 60,
  focus: {}, others: 'grow', overrides: {}, emphasisOverrides: {},
});

// "Upper chest, Side delts" — the priorities in words.
function focusSummary(focus) {
  return Object.entries(focus).map(([gid, keys]) => {
    const g = GROUP[gid];
    const all = g.areas.map((a) => a.key);
    if (keys.length === all.length || (gid === 'back' && keys.length === 2 && keys.every((k) => k.startsWith('back.')))) return g.label;
    return keys.map((k) => findArea(k)?.label).filter(Boolean).join(', ');
  }).filter(Boolean).join(' · ');
}

function PriorityStep({ o, set }) {
  const s = useStore();
  const [fine, setFine] = useState(false);
  const plan = planFromFocus(o);
  const focusMuscles = MUSCLE_ORDER.filter((m) => plan.priorities[m] === 'focus');
  const clearGroupOverrides = (gid, patch) => {
    const ov = { ...o.overrides };
    const eo = { ...o.emphasisOverrides };
    groupMuscles(gid).forEach((m) => { delete ov[m]; delete eo[m]; });
    set({ ...patch, overrides: ov, emphasisOverrides: eo });
  };
  const toggleGroup = (gid) => {
    haptic();
    const focus = { ...o.focus };
    if (focus[gid]) delete focus[gid]; else focus[gid] = defaultFocusAreas(gid);
    clearGroupOverrides(gid, { focus });
  };
  const setAreas = (gid, keys) => {
    if (!keys.length) return; // keep at least one area; untick the group to remove it
    clearGroupOverrides(gid, { focus: { ...o.focus, [gid]: keys } });
  };
  const total = MUSCLE_ORDER.reduce((a, m) => a + startingSets(s, m, plan.priorities[m] || 'skip'), 0);

  return html`
    <p class="small muted" style="margin-top:-4px">Pick what you most want to grow. Your routine is built around it: more sets, trained more often, and done first in each workout while you're fresh.</p>
    ${GROUPS.map((g) => {
      const on = !!o.focus[g.id];
      return html`<div class=${`prio ${on ? 'on' : ''}`}>
        <button class=${`option ${on ? 'on' : ''}`} aria-pressed=${on} onClick=${() => toggleGroup(g.id)}>
          <span class="checkmark">${on && html`<${Icon} name="check" />`}</span>
          <div class="grow"><b>${g.label}</b><div class="tiny muted">${g.areas.map((a) => a.label).join(' · ')}</div></div>
        </button>
        ${on && html`<div class="areas">
          <div class="tiny muted mb8">Which part${g.areas.length > 1 ? 's' : ''}?</div>
          <${Chips} multi small options=${g.areas.map((a) => [a.key, a.label])} value=${o.focus[g.id]} onChange=${(v) => setAreas(g.id, v)} />
          ${o.focus[g.id].length === 1 && html`<p class="tiny muted mt8">${findArea(o.focus[g.id][0])?.hint}</p>`}
        </div>`}
      </div>`;
    })}
    ${focusMuscles.length > 3 && html`<div class="notice warn small">That's ${focusMuscles.length} focus muscles. RP suggests 2–3 at a time; more spreads your recovery thin, so each one grows slower. You can rotate the others in next mesocycle.</div>`}

    <div class="card mt16">
      <h3>Everything else</h3>
      <p class="tiny muted mt8">${o.others === 'maintain'
        ? 'Other muscles get just enough to hold onto their size, so more recovery goes to your priorities. Fastest progress on what you picked.'
        : 'Other muscles keep growing at a moderate pace. Balanced.'}</p>
      <div class="mt8"><${Seg} options=${[['grow', 'Keep growing'], ['maintain', 'Just maintain']]} value=${o.others} onChange=${(v) => set({ others: v })} /></div>
    </div>

    <div class="card">
      <button class="accordion-btn" onClick=${() => setFine(!fine)} aria-expanded=${fine}>
        <span class="row"><span class="li-icon" style="background:var(--surface-3);color:var(--accent-2)"><${Icon} name="sliders" /></span><h3>Fine-tune each muscle</h3></span>
        <${Icon} name="chevdown" /></button>
      ${!fine && html`<p class="tiny muted mt8">Optional. Set any muscle to Focus, Grow, Maintain or Skip, and pick areas to emphasize.</p>`}
      ${fine && GROUPS.map((g) => html`<div class="mt16">
        ${groupHeader(g) || groupMuscles(g.id).length > 1 ? html`<div class="tiny muted" style="text-transform:uppercase;letter-spacing:.04em">${g.label}</div>` : null}
        ${groupMuscles(g.id).map((m) => {
          const p = plan.priorities[m] || 'skip';
          const lm = landmarks(s, m);
          const regions = Object.entries(MUSCLES[m].regions);
          const emph = plan.emphasis[m] || [];
          return html`<div style="padding:8px 0">
            <div class="row between"><b>${MUSCLES[m].label}</b>
              <span class="tiny muted num">${startingSets(s, m, p)} sets/wk · MEV ${lm.mev} · MRV ${lm.mrv}</span></div>
            <div class="mt8"><${Seg} small options=${Object.entries(PRIORITIES).map(([k, v]) => [k, v.label])} value=${p}
              onChange=${(v) => set({ overrides: { ...o.overrides, [m]: v } })} /></div>
            ${p !== 'skip' && regions.length > 1 && html`<div class="mt8">
              <${Chips} multi small options=${regions.map(([k, [label]]) => [k, label])} value=${emph}
                onChange=${(v) => set({ emphasisOverrides: { ...o.emphasisOverrides, [m]: v } })} />
            </div>`}
          </div>`;
        })}
      </div>`)}
    </div>
    <div class="small muted center mb8">${total} direct sets a week to start</div>
    <button class="btn primary block xl" onClick=${() => set({ step: 1 })}>Next: schedule</button>`;
}

function ScheduleStep({ o, set, generate }) {
  const s = useStore();
  const plan = planFromFocus(o);
  const splits = SPLITS_FOR_DAYS[o.daysPerWeek] || [];
  const memoKey = JSON.stringify([o.daysPerWeek, o.sessionMinutes, plan, s.training.landmarks, s.customExercises?.length]);
  const cmp = useMemo(() => compareSplits(s, { daysPerWeek: o.daysPerWeek, sessionMinutes: o.sessionMinutes, ...plan }), [memoKey]);
  // The recommendation stays selected until you pick a split yourself.
  const splitKey = o.splitChosen && splits.includes(o.splitKey) ? o.splitKey : cmp.best;
  const focus = MUSCLE_ORDER.filter((m) => plan.priorities[m] === 'focus');
  return html`
    <${Field} label="Training days per week">
      <${Chips} options=${[2, 3, 4, 5, 6].map((d) => [d, `${d} days`])} value=${o.daysPerWeek}
        onChange=${(v) => v && set({ daysPerWeek: v, splitChosen: false })} />
    </${Field}>
    <${Field} label="Split" hint="Each muscle gets trained at least twice a week where possible, which RP recommends for growth.">
      <div class="col">${cmp.rows.map((r) => {
        const k = r.key;
        const isRec = k === cmp.best && splits.length > 1;
        return html`<button class=${`option ${splitKey === k ? 'on' : ''}`} aria-pressed=${splitKey === k}
          onClick=${() => set({ splitKey: k, splitChosen: true })}>
          <span class="checkmark">${splitKey === k && html`<${Icon} name="check" />`}</span>
          <div class="grow"><b>${SPLITS[k].label}</b> ${isRec && html`<span class="tag accent">Recommended</span>`}
            <div class="tiny muted">${SPLITS[k].days.map((d) => d[0]).join(' · ')}</div>
            ${focus.length > 0 && html`<div class="tiny mt8" style="color:var(--accent-2)">${focus.map((m) => `${MUSCLES[m].label} ${r.freq[m]}×`).join(' · ')} a week</div>`}
            <div class="tiny mt8" style=${r.over ? 'color:var(--warn)' : 'color:var(--text-2)'}>
              ${r.over ? `Longest day ${r.maxLoad} sets, too long for ${o.sessionMinutes} min` : `Longest day ${r.maxLoad} sets, fits ${o.sessionMinutes} min`}</div></div>
        </button>`;
      })}</div>
    </${Field}>
    <${Field} label="Session length">
      <${Chips} options=${[[45, '45 min'], [60, '60 min'], [75, '75 min'], [90, '90 min']]} value=${o.sessionMinutes} onChange=${(v) => v && set({ sessionMinutes: v })} />
    </${Field}>
    <${Field} label="Mesocycle length" hint="Effort ramps from 3 reps in reserve toward 0 over the hard weeks, then one deload week.">
      <${Chips} options=${[[4, '4 + deload'], [5, '5 + deload'], [6, '6 + deload']]} value=${o.weeks} onChange=${(v) => v && set({ weeks: v })} />
    </${Field}>
    <div class="row mt16"><button class="btn xl" onClick=${() => set({ step: 0 })}>Back</button>
      <button class="btn primary grow xl" onClick=${() => generate(splitKey)}><${Icon} name="sparkle" />Build my routine</button></div>`;
}

export function Builder() {
  const s = useStore();
  const o = { ...defaultOpts(), ...(s.training.builder || {}) };
  if (!o.focus || typeof o.focus !== 'object') o.focus = {};
  const set = (patch) => update((st) => { st.training.builder = { ...defaultOpts(), ...(st.training.builder || {}), ...patch }; });
  const draft = s.training.draft;
  const mutateDraft = (fn) => update((st) => fn(st.training.draft));
  const step = o.step || 0;
  useEffect(() => { window.scrollTo(0, 0); }, [step]);

  const generate = (splitKey) => {
    update((st) => {
      const b = { ...defaultOpts(), ...(st.training.builder || {}) };
      const plan = planFromFocus(b);
      const key = splitKey || b.splitKey;
      st.training.draft = buildMesocycle(st, {
        daysPerWeek: b.daysPerWeek, splitKey: key, weeks: b.weeks, sessionMinutes: b.sessionMinutes,
        priorities: plan.priorities, emphasis: plan.emphasis,
      });
      st.training.draft.focusSummary = focusSummary(b.focus);
      st.training.builder = { ...b, splitKey: key, step: 2 };
    });
  };
  const start = () => {
    const active = s.training.mesocycles.find((m) => m.id === s.training.activeMesoId);
    if (active && active.status !== 'complete' && nextSession(active)
      && !confirm('This replaces your current mesocycle (its history is kept). Continue?')) return;
    update((st) => {
      const m = st.training.draft;
      m.status = 'active';
      m.startDate = today();
      st.training.mesocycles.push(m);
      st.training.activeMesoId = m.id;
      st.training.draft = null;
      st.training.builder = { ...defaultOpts(), ...(st.training.builder || {}), step: 0 };
      refreshWeekIfUntouched(st);
    });
    haptic();
    toast('Mesocycle started');
    go('/train');
  };

  let body;
  if (step === 0) {
    body = html`<${PriorityStep} o=${o} set=${set} />`;
  } else if (step === 1) {
    body = html`<${ScheduleStep} o=${o} set=${set} generate=${generate} />`;
  } else if (draft) {
    body = html`
      ${draft.focusSummary && html`<div class="notice small">Built around <b>${draft.focusSummary}</b>: they get the most sets, are trained at least twice a week, and go first in their sessions.</div>`}
      ${draft.warnings?.map((w) => html`<div class="notice warn small">${w}</div>`)}
      <div class="card"><div class="card-title"><h3>Week 1 volume</h3></div><${VolumeSummary} meso=${draft} week=${1} /></div>
      <p class="small muted">Tap an exercise to swap it, or the info button for technique. Use the muscle bar below to see one group at a time. Sets here are week 1; the app adds sets from your feedback after each session.</p>
      <${DayEditor} meso=${draft} mutate=${mutateDraft} mode="draft" />
      <div class="row">
        <button class="btn" onClick=${() => set({ step: 1 })}>Back</button>
        <button class="btn grow" onClick=${() => confirm('Re-pick all exercises? Your edits will be lost.') && generate()}>Rebuild</button>
      </div>
      <button class="btn primary block xl mt12" onClick=${start}><${Icon} name="play" filled />Start mesocycle</button>`;
  } else {
    body = html`<button class="btn primary block" onClick=${() => generate()}>Build my routine</button>`;
  }

  const titles = ['What do you want to grow?', 'Your schedule', 'Review your routine'];
  const n = Math.min(step, 2);
  return html`<div class="screen">
    <${Header} backTo="/train" title=${titles[step] || titles[2]} />
    <div class="progress-steps" style="margin-top:-6px" aria-label=${`Step ${n + 1} of 3`}>${[0, 1, 2].map((i) => html`<i class=${i <= n ? 'on' : ''}></i>`)}</div>
    ${body}
  </div>`;
}

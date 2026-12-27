import { html, useState, today, fmt, fmtDate } from '../lib.js';
import {
  update, useStore, exportBackup, importBackup, resetAll, saveNow,
} from '../store.js';
import {
  ACTIVITY, retarget, runCheckInIfDue, latestTrend, expenditureSeries,
} from '../nutrition/algo.js';
import { recipeToFood, scale } from '../nutrition/foods.js';
import {
  MUSCLES, MUSCLE_ORDER, EXPERIENCE, EQUIPMENT, landmarks,
} from '../training/library.js';
import {
  Header, Seg, Field, NumInput, Empty, go, toast, parseRoute,
} from './components.js';
import { GoalFields, DietFields } from './onboarding.js';
import { TechniqueRules } from './exercise.js';

function Menu() {
  const s = useStore();
  const items = [
    ['/more/goal', 'Goal & targets', s.targets ? `${fmt(s.targets.kcal)} kcal · ${s.goal.type}` : ''],
    ['/more/profile', 'Profile', ''],
    ['/more/training', 'Training settings', EXPERIENCE[s.training.experience]?.label],
    ['/more/landmarks', 'Volume landmarks', 'MV · MEV · MAV · MRV'],
    ['/more/foods', 'My foods', `${Object.values(s.foods).filter((f) => f.custom).length}`],
    ['/more/recipes', 'Recipes', `${Object.keys(s.recipes).length}`],
    ['/more/data', 'Food databases & meals', s.settings.usdaKey ? 'USDA key set' : 'Using demo key'],
    ['/more/backup', 'Backup & restore', s.settings.lastBackup ? `Last ${fmtDate(s.settings.lastBackup)}` : 'Never backed up'],
    ['/more/about', 'How it works', ''],
  ];
  return html`<div class="screen">
    <${Header} title="More" />
    <div class="list">${items.map(([href, label, sub]) => html`<a class="list-item" href=${`#${href}`}>
      <div class="grow">${label}</div><span class="small muted">${sub}</span><span class="chev">›</span></a>`)}</div>
    <div class="list"><a class="list-item danger" href="#/more/reset"><div class="grow">Reset app</div><span class="chev">›</span></a></div>
    <p class="tiny muted center">Forge · data stored on this device only</p>
  </div>`;
}

function Goal() {
  const s = useStore();
  const setGoal = (patch) => update((st) => { Object.assign(st.goal, patch); retarget(st); });
  const t = s.targets;
  return html`<div class="screen">
    <${Header} backTo="/more" title="Goal & targets" />
    ${t && html`<div class="card">
      <div class="small muted">Current daily targets (set ${fmtDate(t.date)})</div>
      <div class="big-num num">${fmt(t.kcal)}</div>
      <div class="grid3 mt8 small"><div>Protein <b>${t.protein} g</b></div><div>Carbs <b>${t.carbs} g</b></div><div>Fat <b>${t.fat} g</b></div></div>
      <div class="small muted mt8">Expenditure ${fmt(t.expenditure)} · planned change ${t.weeklyLb >= 0 ? '+' : ''}${fmt(t.weeklyLb, 2)} lb/wk · fiber ≥ ${t.fiber} g</div>
      <button class="btn small mt12" onClick=${() => { update((st) => runCheckInIfDue(st, { force: true })); toast('Targets recalculated'); }}>Recalculate now</button>
    </div>`}
    <${GoalFields} goal=${s.goal} weight=${latestTrend(s)} set=${setGoal} />
    <${DietFields} goal=${s.goal} set=${setGoal} />
    <p class="tiny muted">Changes apply right away. Your weekly check-in keeps adjusting them to your measured expenditure.</p>
  </div>`;
}

function Profile() {
  const s = useStore();
  const p = s.profile;
  const set = (patch) => update((st) => { Object.assign(st.profile, patch); });
  return html`<div class="screen">
    <${Header} backTo="/more" title="Profile" />
    <${Field} label="Sex (for the metabolic formula)"><${Seg} options=${[['male', 'Male'], ['female', 'Female']]} value=${p.sex} onChange=${(v) => set({ sex: v })} /></${Field}>
    <${Field} label="Birth year"><${NumInput} decimal=${false} value=${p.birthYear} onChange=${(v) => v && set({ birthYear: v })} /></${Field}>
    <${Field} label="Height"><div class="grid2">
      <${NumInput} decimal=${false} value=${Math.floor(p.heightIn / 12)} onChange=${(v) => v != null && set({ heightIn: v * 12 + (p.heightIn % 12) })} suffix="ft" />
      <${NumInput} value=${Math.round((p.heightIn % 12) * 10) / 10} onChange=${(v) => v != null && set({ heightIn: Math.floor(p.heightIn / 12) * 12 + v })} suffix="in" />
    </div></${Field}>
    <${Field} label="Activity (starting estimate only)">
      <select class="input" value=${p.activity} onChange=${(e) => set({ activity: e.target.value })}>
        ${Object.entries(ACTIVITY).map(([k, a]) => html`<option value=${k}>${a.label}: ${a.hint}</option>`)}</select>
    </${Field}>
    <${Field} label="Starting expenditure override" hint="Seeds the algorithm (e.g. your last MacroFactor number). After a few weeks your own data dominates.">
      <${NumInput} decimal=${false} value=${p.startExpenditure} onChange=${(v) => set({ startExpenditure: v })} suffix="kcal" />
    </${Field}>
  </div>`;
}

function TrainingSettings() {
  const s = useStore();
  const st = s.training.settings;
  const set = (patch) => update((x) => { Object.assign(x.training.settings, patch); });
  return html`<div class="screen">
    <${Header} backTo="/more" title="Training settings" />
    <${Field} label="Experience" hint="Scales starting volume and landmarks.">
      <${Seg} options=${Object.entries(EXPERIENCE).map(([k, v]) => [k, v.label])} value=${s.training.experience}
        onChange=${(v) => update((x) => { x.training.experience = v; })} /></${Field}>
    <div class="grid2">
      <${Field} label="Rest: compounds"><${NumInput} decimal=${false} value=${st.restCompound} onChange=${(v) => v && set({ restCompound: v })} suffix="sec" /></${Field}>
      <${Field} label="Rest: isolations"><${NumInput} decimal=${false} value=${st.restIsolation} onChange=${(v) => v && set({ restIsolation: v })} suffix="sec" /></${Field}>
    </div>
    <${Field} label="Timer sound"><${Seg} options=${[[true, 'On'], [false, 'Off']]} value=${st.sound} onChange=${(v) => set({ sound: v })} /></${Field}>
    <p class="tiny muted">iPhone pauses web apps in the background, so the beep only plays while the app is open. The timer stays accurate either way.</p>
    <div class="section-label">Plates</div>
    <div class="grid2">
      <${Field} label="Barbell weight"><${NumInput} value=${st.barWeight} onChange=${(v) => v && set({ barWeight: v })} suffix="lb" /></${Field}>
      <${Field} label="Plates available (per pair)">
        <input class="input" value=${st.plates.join(', ')} onChange=${(e) => {
          const plates = e.target.value.split(/[ ,]+/).map(Number).filter((x) => x > 0);
          if (plates.length) set({ plates });
        }} /></${Field}>
    </div>
    <div class="section-label">Smallest weight jump</div>
    <div class="grid2">${Object.keys(EQUIPMENT).map((k) => html`<${Field} label=${EQUIPMENT[k]}>
      <${NumInput} value=${st.increments[k]} onChange=${(v) => v && update((x) => { x.training.settings.increments[k] = v; })} suffix="lb" /></${Field}>`)}</div>
    <p class="tiny muted">Used when the app decides to raise or lower the weight. If your gym has 2.5 lb plates or micro-loading, lower these.</p>
  </div>`;
}

function Landmarks() {
  const s = useStore();
  const [editing, setEditing] = useState(null);
  return html`<div class="screen">
    <${Header} backTo="/more" title="Volume landmarks" sub="Weekly direct sets per muscle" />
    <p class="small muted">Starting points from Renaissance Periodization's published ranges, scaled for your experience. If you learn your own (for example you always need a deload at 16 chest sets), set them here.</p>
    <div class="list">${MUSCLE_ORDER.map((m) => {
      const lm = landmarks(s, m);
      const custom = !!s.training.landmarkOverrides[m];
      return html`<div class="list-item" style="flex-wrap:wrap">
        <div class="grow"><b>${MUSCLES[m].label}</b>${custom ? html` <span class="tag accent">custom</span>` : ''}
          <div class="small muted num">MV ${lm.mv} · MEV ${lm.mev} · MAV ${lm.mavLo}–${lm.mavHi} · MRV ${lm.mrv}</div></div>
        <button class="btn small" onClick=${() => setEditing(editing === m ? null : m)}>${editing === m ? 'Done' : 'Edit'}</button>
        ${editing === m && html`<div style="width:100%" class="mt8">
          <div class="grid3">${[['mv', 'MV'], ['mev', 'MEV'], ['mavLo', 'MAV low'], ['mavHi', 'MAV high'], ['mrv', 'MRV']].map(([k, l]) => html`<${Field} label=${l}>
            <${NumInput} decimal=${false} value=${lm[k]} onChange=${(v) => v != null && update((x) => { x.training.landmarkOverrides[m] = { ...landmarks(x, m), [k]: v }; })} /></${Field}>`)}</div>
          ${custom && html`<button class="btn small" onClick=${() => update((x) => { delete x.training.landmarkOverrides[m]; })}>Reset to default</button>`}
        </div>`}
      </div>`;
    })}</div>
  </div>`;
}

function MyFoods() {
  const s = useStore();
  const foods = Object.values(s.foods).filter((f) => f.custom);
  return html`<div class="screen">
    <${Header} backTo="/more" title="My foods" right=${html`<button class="btn small" onClick=${() => go('/food/custom')}>+ New</button>`} />
    ${foods.length ? html`<div class="list">${foods.map((f) => {
      const n = scale(f.per100, f.servings[0]?.g || 100);
      return html`<a class="list-item" href=${`#/food/custom?id=${encodeURIComponent(f.id)}`} style="text-decoration:none">
        <div class="grow"><div>${f.name}</div><div class="small muted">${f.servings[0]?.label} · ${fmt(n.kcal)} kcal${f.barcode ? ' · barcode' : ''}</div></div><span class="chev">›</span></a>`;
    })}</div>` : html`<${Empty}>Custom foods you create appear here.</${Empty}>`}
  </div>`;
}

function Recipes() {
  const s = useStore();
  const list = Object.values(s.recipes);
  return html`<div class="screen">
    <${Header} backTo="/more" title="Recipes" right=${html`<button class="btn small" onClick=${() => {
      const id = Date.now().toString(36);
      update((st) => { st.recipes[id] = { id, name: 'New recipe', items: [], servings: 1, cookedWeight: null }; });
      go(`/food/recipe?id=${id}`);
    }}>+ New</button>`} />
    ${list.length ? html`<div class="list">${list.map((r) => {
      const f = recipeToFood(r);
      const n = scale(f.per100, f.servings[0].g);
      return html`<a class="list-item" href=${`#/food/recipe?id=${r.id}`} style="text-decoration:none">
        <div class="grow"><div>${r.name}</div><div class="small muted">${r.items.length} ingredients · ${fmt(n.kcal)} kcal/serving</div></div><span class="chev">›</span></a>`;
    })}</div>` : html`<${Empty}>Build a recipe once, then log it by the serving.</${Empty}>`}
  </div>`;
}

function DataSettings() {
  const s = useStore();
  const [key, setKey] = useState(s.settings.usdaKey);
  return html`<div class="screen">
    <${Header} backTo="/more" title="Food databases" />
    <div class="card">
      <h3>USDA FoodData Central</h3>
      <p class="small muted mt8">Generic foods (chicken breast, rice…) come from the USDA. Without your own key the app uses a shared demo key that allows only a handful of searches per hour. A personal key is free and allows 1,000 per hour.</p>
      <ol class="how small"><li>Open <a href="https://fdc.nal.usda.gov/api-key-signup" target="_blank" rel="noopener">fdc.nal.usda.gov/api-key-signup</a> and fill in the form.</li>
        <li>Copy the key from the email they send you.</li><li>Paste it below.</li></ol>
      <${Field} label="Your USDA API key"><input class="input" value=${key} autocomplete="off" autocapitalize="off" spellcheck="false"
        onInput=${(e) => setKey(e.target.value.trim())} placeholder="Paste key" /></${Field}>
      <button class="btn primary" onClick=${() => { update((st) => { st.settings.usdaKey = key; }); toast('Saved'); }}>Save key</button>
    </div>
    <div class="card"><h3>Open Food Facts</h3><p class="small muted mt8">Branded products and barcodes come from Open Food Facts, a free community database. No key needed. Community data can have errors: check the label for foods you eat often, and save a custom food if it's wrong.</p></div>
    <div class="section-label">Meal names</div>
    <div class="card">${s.settings.mealNames.map((m, i) => html`<${Field} label=${`Meal ${i + 1}`}>
      <input class="input" value=${m} onChange=${(e) => update((st) => { st.settings.mealNames[i] = e.target.value || `Meal ${i + 1}`; })} /></${Field}>`)}</div>
  </div>`;
}

function Backup() {
  const s = useStore();
  const [photos, setPhotos] = useState(false);
  const [busy, setBusy] = useState(false);
  const doExport = async () => {
    setBusy(true);
    try {
      await saveNow();
      const blob = await exportBackup(photos);
      const name = `forge-backup-${today()}.json`;
      const file = new File([blob], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Forge backup' });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
      update((st) => { st.settings.lastBackup = today(); });
      toast('Backup created');
    } catch (e) {
      if (e.name !== 'AbortError') toast(`Backup failed: ${e.message}`);
    }
    setBusy(false);
  };
  const doImport = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (!confirm('Replace ALL data in the app with this backup?')) return;
    try {
      await importBackup(await f.text());
      toast('Backup restored');
      go('/today');
    } catch (err) { toast(err.message); }
  };
  return html`<div class="screen">
    <${Header} backTo="/more" title="Backup & restore" />
    <div class="notice small">Everything is stored only inside this app on this phone. If you delete the Home Screen app or clear Safari data, it's gone, so back up regularly. On iPhone, choose <b>Save to Files</b> (iCloud Drive) in the share sheet.</div>
    <div class="card">
      <h3>Create backup</h3>
      <p class="small muted mt8">Last backup: ${s.settings.lastBackup ? fmtDate(s.settings.lastBackup) : 'never'}</p>
      <${Field} label="Include progress photos"><${Seg} options=${[[false, 'No (small file)'], [true, `Yes (${s.photos.length})`]]} value=${photos} onChange=${setPhotos} /></${Field}>
      <button class="btn primary block" disabled=${busy} onClick=${doExport}>${busy ? 'Preparing…' : 'Back up now'}</button>
    </div>
    <div class="card">
      <h3>Restore</h3>
      <p class="small muted mt8">Also how you move to a new phone: back up on the old one, restore on the new one.</p>
      <label class="btn block">Choose backup file<input type="file" accept="application/json,.json" style="display:none" onChange=${doImport} /></label>
    </div>
    <div class="card">
      <h3>Start over</h3>
      <p class="small muted mt8">Erase everything and go back to setup.</p>
      <button class="btn danger block mt8" onClick=${() => go('/more/reset')}>Reset app…</button>
    </div>
  </div>`;
}

function ResetApp() {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const mesos = s.training.mesocycles;
  const workouts = mesos.reduce((a, m) => a + Object.values(m.sessions).filter((x) => x.status === 'done').length, 0);
  const foodDays = Object.values(s.foodLog).filter((d) => d.length).length;
  const reset = async () => {
    if (!confirm('Erase everything in Forge and start over? This can\'t be undone.')) return;
    if (!confirm('Last check: every log, workout, photo and setting on this phone will be deleted.')) return;
    setBusy(true);
    await resetAll();
    location.hash = '#/today';
  };
  return html`<div class="screen">
    <${Header} backTo="/more" title="Reset app" />
    <div class="card">
      <h3>Start over from scratch</h3>
      <p class="small muted mt8">This permanently erases everything Forge has stored on this phone and takes you back to setup:</p>
      <ul class="plain small">
        <li>${foodDays} day${foodDays === 1 ? '' : 's'} of food logs, plus recipes, saved meals and custom foods</li>
        <li>${Object.keys(s.weights).length} weigh-ins, ${s.measurements.length} measurements and ${s.photos.length} progress photos</li>
        <li>${mesos.length} mesocycle${mesos.length === 1 ? '' : 's'} with ${workouts} logged workout${workouts === 1 ? '' : 's'}, and your exercise notes</li>
        <li>Goals, targets, check-ins and settings (including your USDA key)</li>
      </ul>
      <p class="small">It can't be undone. Export a backup first if you might want any of it back.</p>
      <button class="btn block mt12" onClick=${() => go('/more/backup')}>Back up first</button>
      <button class="btn danger block mt8" disabled=${busy} onClick=${reset}>${busy ? 'Erasing…' : 'Erase everything and start over'}</button>
    </div>
    <p class="tiny muted">To delete a single old mesocycle instead, use the trash button next to it under Past mesocycles on the Train tab.</p>
  </div>`;
}

function About() {
  const s = useStore();
  const exp = expenditureSeries(s);
  return html`<div class="screen">
    <${Header} backTo="/more" title="How it works" />
    <div class="card small">
      <h3>Expenditure (the MacroFactor-style part)</h3>
      <p class="mt8">Your body follows energy balance: if you eat more than you burn, weight trends up; less, it trends down. Each day the app looks at the last 3 weeks: your average intake on fully logged days, and the slope of your weigh-ins (a straight-line fit, which ignores day-to-day water swings). One pound of tissue is about 3,500 kcal, so:</p>
      <p class="center"><b>expenditure ≈ average intake − (weekly weight change × 3,500 ÷ 7)</b></p>
      <p>That raw number is blended with the previous estimate according to how much data you have (more logged days and weigh-ins = more trust) and is limited to small daily moves, so one salty dinner can't swing it. It starts from ${s.profile.startExpenditure ? 'the expenditure you entered' : 'a formula estimate (Mifflin-St Jeor × activity)'} of ${fmt(exp.prior)} kcal.</p>
      <h3 class="mt12">Weekly check-in</h3>
      <p class="mt8">On your check-in day the app sets calories to your current expenditure plus or minus the energy needed for your goal rate (rate × body weight × 3,500 ÷ 7). Protein is set per pound of trend weight; fat by diet style with a floor of 0.3 g/lb; carbs fill the rest. Calories never go below ${s.profile.sex === 'female' ? '1,200' : '1,500'}.</p>
      <h3 class="mt12">Tips</h3>
      <ul class="plain"><li>Incomplete logging day? Mark it Incomplete in the diary so it doesn't skew the estimate.</li>
        <li>Weigh daily if you can; the more weigh-ins, the faster it learns.</li>
        <li>Apple Watch calorie numbers aren't used: watch estimates are often off by 20% or more, and your scale already measures the result.</li></ul>
    </div>
    <div class="card small">
      <h3>Training (RP-style)</h3>
      <p class="mt8">Mesocycles of 4–6 hard weeks plus a deload. Effort climbs from 3 reps in reserve to about 0. Each muscle starts near its minimum effective volume, and sets are added when you recover well (low soreness, manageable workload, reps holding up) and removed when you don't, without exceeding its maximum recoverable volume. Weights go up when you beat your rep range at the target effort and down when you fall short.</p>
      <p>Exercise choices favor high stimulus-to-fatigue movements, deep stretches, and the regions of each muscle you asked to emphasize.</p>
      <h3 class="mt12">Technique rules</h3><${TechniqueRules} />
    </div>
    <p class="tiny muted">Inspired by principles taught by Dr. Mike Israetel and Renaissance Periodization, and by the energy-balance approach MacroFactor popularized. Not affiliated with either. Not medical advice: talk to a doctor before big diet changes, especially with a medical condition.</p>
  </div>`;
}

export function More() {
  const { path } = parseRoute();
  const page = path.split('/')[2];
  const pages = {
    goal: Goal, profile: Profile, training: TrainingSettings, landmarks: Landmarks, foods: MyFoods,
    recipes: Recipes, data: DataSettings, backup: Backup, about: About, reset: ResetApp,
  };
  const P = pages[page] || Menu;
  return html`<${P} />`;
}

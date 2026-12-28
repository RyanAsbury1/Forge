import {
  html, useState, today, fmt, fmtDate, fmtCompact, cls, isAndroid, DAY_NAMES,
} from '../lib.js';
import {
  update, useStore, exportBackup, importBackup, resetAll, saveNow, savePhoto, deletePhoto,
} from '../store.js';
import {
  ACTIVITY, retarget, runCheckInIfDue, latestTrend, expenditureSeries,
} from '../nutrition/algo.js';
import { recipeToFood, scale } from '../nutrition/foods.js';
import {
  MUSCLES, MUSCLE_ORDER, EXPERIENCE, EQUIPMENT, landmarks,
} from '../training/library.js';
import {
  Header, TopBar, Seg, Field, NumInput, Empty, Icon, Glyph, Picker, Toggle, PhotoImg, resizeImage,
  go, toast, parseRoute, useInstallPrompt,
} from './components.js';
import { motivation, trainDays, DEFAULT_TRAIN_DAYS, activeMesoOf } from '../motivation.js';
import { tracking } from '../health.js';
import { GoalFields, DietFields, TrackFields } from './onboarding.js';
import { TechniqueRules } from './exercise.js';
import { HelmetArt } from './art.js';
import { Help } from './help.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function Avatar({ s, size = 132 }) {
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const blob = await resizeImage(f, 600);
      const id = `avatar-${Date.now().toString(36)}`;
      await savePhoto(id, blob);
      const old = s.profile.avatar;
      update((st) => { st.profile.avatar = id; });
      if (old) deletePhoto(old);
    } catch { toast('Could not read that photo'); }
  };
  return html`<label class="you-avatar" style=${`width:${size}px;height:${size}px`} aria-label="Change profile picture">
    ${s.profile.avatar ? html`<${PhotoImg} id=${s.profile.avatar} alt="Profile picture" />` : html`<span><${HelmetArt} size=${size - 8} /></span>`}
    <span class="cam"><${Icon} name="camera" /></span>
    <input type="file" accept="image/*" style="display:none" onChange=${pick} />
  </label>`;
}

function You() {
  const s = useStore();
  const m = motivation(s);
  const since = s.createdAt ? `${MONTHS[Number(s.createdAt.slice(5, 7)) - 1]} ${s.createdAt.slice(0, 4)}` : '';
  const row = (href, glyph, label, sub) => html`<a class="list-row" href=${`#${href}`}>
    <span class="rc-ic"><${Glyph} name=${glyph} /></span><span class="grow">${label}</span>
    ${sub && html`<span class="small muted">${sub}</span>`}<span class="chev"><${Icon} name="right" /></span></a>`;
  return html`<div class="screen">
    <${TopBar} title="You" profile=${false}
      right=${html`<button class="gear-btn" onClick=${() => go('/more/settings')} aria-label="Settings"><${Glyph} name="gear" /></button>`} />
    <div class="you-head">
      <${Avatar} s=${s} />
      <a class="you-name" href="#/more/profile" style="display:block;color:inherit">${s.profile.name || 'Add your name'}</a>
      <div class="you-sub">Forge Member${since ? ` since ${since}` : ''}</div>
    </div>
    <div class="you-stats">
      <div><div class="sv">${fmt(m.totals.workouts)}</div><div class="sk">Workouts</div></div>
      <div><div class="sv">${fmtCompact(m.totals.volume)}</div><div class="sk">lb lifted</div></div>
      <div><div class="sv">${fmt(m.totals.daysLogged)}</div><div class="sk">Days</div></div>
    </div>
    <div class="list-rows">
      ${row('/more/journey', 'journey', 'Journey')}
      ${row('/more/achievements', 'achievement', 'Achievements', m.totals.questsDone ? `${fmt(m.totals.questsDone)} quests` : '')}
      ${row('/more/settings', 'gear', 'Settings')}
      ${row('/more/help', 'help', 'Help & Support')}
    </div>
    <p class="tiny faint center" style="margin-top:24px">Everything is stored on this phone only</p>
  </div>`;
}

function Settings() {
  const s = useStore();
  const install = useInstallPrompt();
  const tr = tracking(s);
  const items = [
    ['/more/profile', 'person', '#9c88ff', 'Profile', s.profile.name || ''],
    ['/more/goal', 'target', '#ff8a7a', 'Goal & Targets', s.targets ? `${fmt(s.targets.kcal)} cal` : ''],
    ['/more/health', 'heart', '#ff5fb4', 'Health Tracking', [tr.water && 'water', tr.sleep && 'sleep', tr.steps && 'steps'].filter(Boolean).join(', ')],
    ['/more/training', 'dumbbell', '#9a7bff', 'Training', EXPERIENCE[s.training.experience]?.label],
    ['/more/landmarks', 'bars', '#3fc4e8', 'Volume Landmarks', 'MEV · MAV · MRV'],
    ['/more/foods', 'food', '#34c68e', 'My Foods', `${Object.values(s.foods).filter((f) => f.custom).length}`],
    ['/more/recipes', 'recipe', '#f2c224', 'Recipes', `${Object.keys(s.recipes).length}`],
    ['/more/data', 'data', '#7f95ff', 'Food Databases & Meals', s.settings.usdaKey ? 'USDA key set' : ''],
    ['/more/backup', 'backup', '#3fc4e8', 'Backup & Restore', s.settings.lastBackup ? `Last ${fmtDate(s.settings.lastBackup)}` : 'Never'],
  ];
  return html`<div class="screen">
    <${Header} title="Settings" backTo="" />
    ${items.map(([href, g, c, label, sub]) => html`<a class="row-card" href=${`#${href}`} style="text-decoration:none">
      <span class="rc-ic"><${Glyph} name=${g} color=${c} /></span>
      <div class="grow"><div class="rt">${label}</div>${sub && html`<div class="rs">${sub}</div>`}</div>
      <span class="chev"><${Icon} name="right" /></span></a>`)}
    ${install && html`<button class="row-card" onClick=${install}><span class="rc-ic"><${Glyph} name="install" color="#9c88ff" /></span>
      <div class="grow"><div class="rt">Install Forge</div><div class="rs">Add to your home screen</div></div><span class="chev"><${Icon} name="right" /></span></button>`}
    <a class="row-card" href="#/more/reset" style="text-decoration:none;color:var(--bad)">
      <span class="rc-ic" style="color:var(--bad)"><${Icon} name="reset" /></span><div class="grow rt">Reset App</div><span class="chev"><${Icon} name="right" /></span></a>
  </div>`;
}

function HealthSettings() {
  const s = useStore();
  const tr = tracking(s);
  const set = (patch) => update((st) => { st.tracking = { ...tracking(st), ...patch }; });
  return html`<div class="screen">
    <${Header} title="Health Tracking" backTo="" sub="What shows up in Morning Check-In, your quests and Progress. Turn off anything you don't care about." />
    <${TrackFields} tr=${tr} set=${set} />
    <${Field} label="One tap on Home's water + adds">
      <${Picker} value=${tr.glass || 8} ariaLabel="Glass size" onChange=${(v) => set({ glass: Number(v) })}
        options=${[4, 6, 8, 10, 12, 16, 20, 24].map((n) => [n, `${n} oz`])} />
    </${Field}>
    <a class="row-card mt8" href="#/more/help?topic=health" style="text-decoration:none">
      <span class="rc-ic"><${Glyph} name="heart" color="#ff5fb4" /></span>
      <div class="grow"><div class="rt">Apple Health Shortcut</div><div class="rs">${tr.shortcut ? 'Set up' : 'Fill in your check-in with one paste'}</div></div>
      <span class="chev"><${Icon} name="right" /></span></a>
    <p class="footnote">Health numbers feed your recovery signal, quests and Ghost Mode. They never change your calorie target: Forge measures what you actually burn from your weight trend and food logs, which is more accurate than watch estimates.</p>
  </div>`;
}

function Goal() {
  const s = useStore();
  const setGoal = (patch) => update((st) => { Object.assign(st.goal, patch); retarget(st); });
  const t = s.targets;
  return html`<div class="screen">
    <${Header} backTo="" title="Goal & Targets" />
    ${t && html`<div class="card outline">
      <div class="overline">Daily targets · set ${fmtDate(t.date)}</div>
      <div class="big-num mt8">${fmt(t.kcal)}<span class="unit">cal</span></div>
      <div class="macro-row mt16">
        <div class="macro"><div class="label"><i class="dot" style="background:var(--protein)"></i>Protein</div><div class="val">${t.protein}<small> g</small></div></div>
        <div class="macro"><div class="label"><i class="dot" style="background:var(--carbs)"></i>Carbs</div><div class="val">${t.carbs}<small> g</small></div></div>
        <div class="macro"><div class="label"><i class="dot" style="background:var(--fat)"></i>Fat</div><div class="val">${t.fat}<small> g</small></div></div>
      </div>
      <div class="small muted mt16">Expenditure ${fmt(t.expenditure)} · planned change ${t.weeklyLb >= 0 ? '+' : ''}${fmt(t.weeklyLb, 2)} lb/wk · fiber ≥ ${t.fiber} g</div>
      <button class="btn small mt12" onClick=${() => { update((st) => runCheckInIfDue(st, { force: true })); toast('Targets recalculated'); }}>Recalculate now</button>
    </div>`}
    <${GoalFields} goal=${s.goal} weight=${latestTrend(s)} set=${setGoal} />
    <${DietFields} goal=${s.goal} set=${setGoal} />
    <p class="tiny muted">Changes apply right away. Your weekly check-in keeps adjusting them to your measured expenditure.</p>
  </div>`;
}

const YEAR = new Date().getFullYear();
function Profile() {
  const s = useStore();
  const p = s.profile;
  const set = (patch) => update((st) => { Object.assign(st.profile, patch); });
  const heights = Array.from({ length: 43 }, (_, i) => 48 + i).map((v) => [v, `${v} in (${Math.floor(v / 12)}′${v % 12}″)`]);
  if (!heights.some(([v]) => v === p.heightIn)) heights.push([p.heightIn, `${p.heightIn} in`]);
  return html`<div class="screen">
    <${Header} backTo="" title="Profile" />
    <div class="center mb16"><${Avatar} s=${s} size=${104} />
      ${p.avatar && html`<button class="link-btn mt8" onClick=${() => { const id = p.avatar; update((st) => { st.profile.avatar = null; }); deletePhoto(id); }}>Remove photo</button>`}</div>
    <${Field} label="Name" hint="Shown on your You page. Stays on this phone.">
      <input class="input" value=${p.name || ''} placeholder="Your name" autocomplete="given-name" enterkeyhint="done"
        onChange=${(e) => set({ name: e.target.value.trim().slice(0, 40) })} /></${Field}>
    <${Field} label="Sex" hint="Only used for the starting metabolic formula."><${Seg} options=${[['male', 'Male'], ['female', 'Female']]} value=${p.sex} onChange=${(v) => set({ sex: v })} /></${Field}>
    <${Field} label="Birth Year"><${Picker} right value=${p.birthYear} ariaLabel="Birth year" onChange=${(v) => set({ birthYear: Number(v) })}
      options=${Array.from({ length: YEAR - 13 - 1930 + 1 }, (_, i) => YEAR - 13 - i).map((y) => [y, String(y)])} /></${Field}>
    <${Field} label="Height"><${Picker} right value=${p.heightIn} ariaLabel="Height" display=${html`${p.heightIn}<small>in</small>`} onChange=${(v) => set({ heightIn: Number(v) })} options=${heights} /></${Field}>
    <${Field} label="Activity" hint="Starting estimate only. Your logged data takes over within a few weeks.">
      <${Picker} value=${p.activity} ariaLabel="Activity" onChange=${(v) => set({ activity: v })}
        options=${Object.entries(ACTIVITY).map(([k, a]) => [k, `${a.label} · ${a.hint}`])} display=${ACTIVITY[p.activity]?.label} /></${Field}>
    <${Field} label="Starting Expenditure Override" opt="Optional" hint="Seeds the algorithm (for example your last MacroFactor number). After a few weeks your own data dominates.">
      <${NumInput} decimal=${false} value=${p.startExpenditure} onChange=${(v) => set({ startExpenditure: v })} suffix="cal/day" />
    </${Field}>
  </div>`;
}

// Which weekdays you train: drives the daily "Complete today's workout" quest. Rest days never break a streak.
export function TrainDaysField({ s }) {
  const days = trainDays(s);
  const meso = activeMesoOf(s);
  const n = meso?.days.length;
  const custom = Array.isArray(s.training.settings.trainDays) && s.training.settings.trainDays.length > 0;
  const toggle = (d) => update((x) => {
    const cur = new Set(trainDays(x));
    if (cur.has(d)) cur.delete(d); else cur.add(d);
    x.training.settings.trainDays = [...cur].sort();
  });
  return html`<${Field} label="Training Days"
    hint=${`${n ? `Your routine has ${n} workouts a week. ` : ''}Used for the daily workout quest. Workouts stay in order, so a missed day just moves to the next one.${custom ? '' : ' (Default for your split.)'}`}>
    <div class="week-letters" style="margin:0" role="group" aria-label="Training days">
      ${[1, 2, 3, 4, 5, 6, 0].map((d) => html`<button class=${cls('wl', days.includes(d) && 'on')} aria-pressed=${days.includes(d)} onClick=${() => toggle(d)}
        aria-label=${DAY_NAMES[d]}><span class="l">${DAY_NAMES[d][0]}</span></button>`)}
    </div>
    ${custom && html`<button class="link-btn" onClick=${() => update((x) => { x.training.settings.trainDays = null; })}>Use the default for ${n || 3} days a week (${(DEFAULT_TRAIN_DAYS[n || 3] || []).map((d) => DAY_NAMES[d].slice(0, 3)).join(', ')})</button>`}
  </${Field}>`;
}

function TrainingSettings() {
  const s = useStore();
  const st = s.training.settings;
  const set = (patch) => update((x) => { Object.assign(x.training.settings, patch); });
  return html`<div class="screen">
    <${Header} backTo="" title="Training" />
    <${Field} label="Experience" hint="Scales starting volume and landmarks.">
      <${Seg} options=${Object.entries(EXPERIENCE).map(([k, v]) => [k, v.label])} value=${s.training.experience}
        onChange=${(v) => update((x) => { x.training.experience = v; })} /></${Field}>
    <${TrainDaysField} s=${s} />
    <div class="grid2">
      <${Field} label="Rest: compounds"><${NumInput} decimal=${false} value=${st.restCompound} onChange=${(v) => v && set({ restCompound: v })} suffix="sec" /></${Field}>
      <${Field} label="Rest: isolations"><${NumInput} decimal=${false} value=${st.restIsolation} onChange=${(v) => v && set({ restIsolation: v })} suffix="sec" /></${Field}>
    </div>
    <${Field} label="Timer Sound"><${Seg} options=${[[true, 'On'], [false, 'Off']]} value=${st.sound} onChange=${(v) => set({ sound: v })} /></${Field}>
    <p class="tiny muted">${isAndroid ? 'Android can pause web apps in the background' : 'iPhone pauses web apps in the background'}, so the beep only plays while the app is open. The timer stays accurate either way, and Forge keeps the screen awake during a workout where your phone allows it.</p>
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
    <${Header} backTo="" title="Volume Landmarks" sub="Weekly direct sets per muscle" />
    <p class="small muted">Starting points from Renaissance Periodization's published ranges, scaled for your experience. If you learn your own (for example you always need a deload at 16 chest sets), set them here.</p>
    <div class="list">${MUSCLE_ORDER.map((m) => {
      const lm = landmarks(s, m);
      const custom = !!s.training.landmarkOverrides[m];
      return html`<div class="list-item" style="flex-wrap:wrap">
        <div class="grow"><b>${MUSCLES[m].label}</b>${custom ? html` <span class="tag">custom</span>` : ''}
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
    <${Header} backTo="" title="My Foods" right=${html`<button class="btn small" onClick=${() => go('/food/custom')}>+ New</button>`} />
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
    <${Header} backTo="" title="Recipes" right=${html`<button class="btn small" onClick=${() => {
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
    <${Header} backTo="" title="Food Databases" />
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
    <${Header} backTo="" title="Backup & Restore" />
    <div class="notice small">${isAndroid
      ? html`Everything is stored only inside this app on this phone. If you uninstall it or clear Chrome's site data, it's gone, so back up regularly. In the share sheet, choose <b>Drive</b> or <b>Files</b>; if no share sheet opens, the file goes to Downloads.`
      : html`Everything is stored only inside this app on this phone. If you delete the Home Screen app or clear Safari data, it's gone, so back up regularly. On iPhone, choose <b>Save to Files</b> (iCloud Drive) in the share sheet.`}</div>
    <div class="card">
      <div class="row mb12"><span class="fi" style="width:30px;height:30px"><${Glyph} name="backup" color="#3fc4e8" /></span><h3>Create backup</h3></div>
      <p class="small muted mt8">Last backup: ${s.settings.lastBackup ? fmtDate(s.settings.lastBackup) : 'never'}</p>
      <${Field} label="Include progress photos"><${Seg} options=${[[false, 'No (small file)'], [true, `Yes (${s.photos.length})`]]} value=${photos} onChange=${setPhotos} /></${Field}>
      <button class="btn primary block" disabled=${busy} onClick=${doExport}>${busy ? 'Preparing…' : 'Back Up Now'}</button>
    </div>
    <a class="row-card" href="#/more/help?topic=backup" style="text-decoration:none">
      <span class="rc-ic"><${Glyph} name="help" color="#a3a3b0" /></span><div class="grow"><div class="rt">How to back up</div><div class="rs">Step by step, plus moving to a new phone</div></div>
      <span class="chev"><${Icon} name="right" /></span></a>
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
    <${Header} backTo="" title="Reset App" />
    <div class="card">
      <h3>Start over from scratch</h3>
      <p class="small muted mt8">This permanently erases everything Forge has stored on this phone and takes you back to setup:</p>
      <ul class="plain small">
        <li>${foodDays} day${foodDays === 1 ? '' : 's'} of food logs, plus recipes, saved meals and custom foods</li>
        <li>${Object.keys(s.weights).length} weigh-ins, ${s.measurements.length} measurements and ${s.photos.length} progress photos</li>
        <li>${mesos.length} mesocycle${mesos.length === 1 ? '' : 's'} with ${workouts} logged workout${workouts === 1 ? '' : 's'}, and your exercise notes</li>
        <li>Goals, targets, check-ins, quests, health logs and settings (including your USDA key)</li>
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
    <${Header} backTo="" title="How Forge Works" />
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
        <li>Apple Watch and active-calorie numbers aren't used: watch estimates are often off by 20% or more, and your scale already measures the result.</li></ul>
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
    settings: Settings, health: HealthSettings, help: Help, goal: Goal, profile: Profile, training: TrainingSettings,
    landmarks: Landmarks, foods: MyFoods, recipes: Recipes, data: DataSettings, backup: Backup, about: About, reset: ResetApp,
  };
  const P = pages[page] || You;
  return html`<${P} />`;
}

import {
  html, useState, useEffect, today, fmt, fmtDate, fmtCompact, cls, isAndroid, DAY_NAMES,
} from '../lib.js';
import {
  update, useStore, getState, exportBackup, importBackup, resetAll, saveNow, savePhoto, deletePhoto,
} from '../store.js';
import {
  ACTIVITY, SESSIONS, expenditureModel, latestTrend, prior, safety, SAFETY_TEXT, syncTargets, entryTotals, watchKcal, MODEL_VERSION,
} from '../nutrition/algo.js';
import { visionModels, suggestedModel } from '../nutrition/ai.js';
import { PALETTES, MODES, customVars, normHex, inkOn } from '../theme.js';
import { recipeToFood, scale } from '../nutrition/foods.js';
import {
  MUSCLES, MUSCLE_ORDER, EXPERIENCE, EQUIPMENT, landmarks,
} from '../training/library.js';
import {
  Header, TopBar, Seg, Field, NumInput, Empty, Icon, Glyph, Picker, Toggle, PhotoImg, resizeImage,
  go, toast, parseRoute, useInstallPrompt,
} from './components.js';
import { motivation, trainDays, DEFAULT_TRAIN_DAYS, activeMesoOf } from '../motivation.js';
import { tracking, healthDay } from '../health.js';
import { TrackFields } from './onboarding.js';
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
  const install = useInstallPrompt();
  const since = s.createdAt ? `${MONTHS[Number(s.createdAt.slice(5, 7)) - 1]} ${s.createdAt.slice(0, 4)}` : '';
  const tr = tracking(s);
  const row = (href, glyph, color, label, sub) => html`<a class="mrow" href=${`#${href}`}>
    <span class="rc-ic"><${Glyph} name=${glyph} color=${color} /></span><span class="grow">${label}</span>
    ${sub && html`<span class="small muted ellipsis" style="max-width:42%">${sub}</span>`}<span class="chev"><${Icon} name="right" /></span></a>`;
  const group = (title, rows) => html`<h2 class="mgroup-label">${title}</h2><div class="mgroup">${rows}</div>`;
  return html`<div class="screen">
    <${Header} backTo="/dash" title="More" large=${false} />
    <div class="you-head">
      <${Avatar} s=${s} size=${96} />
      <a class="you-name" href="#/more/profile" style="display:block;color:inherit">${s.profile.name || 'Add your name'}</a>
      ${since && html`<div class="you-sub">Forging since ${since}</div>`}
    </div>
    <div class="you-stats">
      <div><div class="sv">${fmt(m.totals.workouts)}</div><div class="sk">Workouts</div></div>
      <div><div class="sv">${fmtCompact(m.totals.volume)}</div><div class="sk">lb lifted</div></div>
      <div><div class="sv">${fmt(m.totals.daysLogged)}</div><div class="sk">Days logged</div></div>
    </div>
    ${group('General', html`
      ${row('/more/profile', 'person', '#9c88ff', 'Profile & body', s.profile.name || '')}
      ${row('/more/appearance', 'sun', 'var(--accent-2)', 'Appearance', `${MODES.find(([v]) => v === (s.settings.theme?.mode || 'dark'))?.[1]} · ${PALETTES.find((x) => x.id === (s.settings.theme?.palette || 'forge'))?.name}`)}
      ${row('/more/ai', 'burst', '#c9a6ff', 'AI food logging', s.settings.aiKey ? 'Connected' : 'Not set up')}
      ${row('/more/data', 'data', '#7f95ff', 'Food databases', s.settings.usdaKey ? 'USDA key set' : '')}
      ${row('/more/help?topic=health', 'heart', '#ff5fb4', 'Apple Health', tr.shortcut ? 'Shortcut set up' : '')}
      ${install && html`<button class="mrow" onClick=${install}><span class="rc-ic"><${Glyph} name="install" color="#9c88ff" /></span><span class="grow">Install Forge</span><span class="chev"><${Icon} name="right" /></span></button>`}`)}
    ${group('Features', html`
      ${row('/dash/customize', 'dashboard', '#5aa9ff', 'Dashboard')}
      ${row('/more/foodlog', 'foodlog', '#34c68e', 'Food Log')}
      ${row('/more/strategy', 'strategy', '#9c88ff', 'Strategy & coaching', s.settings.pauseCoaching ? 'Paused' : '')}
      ${row('/more/health', 'heart', '#ff6b8b', 'Health tracking', [tr.water && 'water', tr.sleep && 'sleep', tr.steps && 'steps'].filter(Boolean).join(', '))}
      ${row('/more/training', 'dumbbell', '#9a7bff', 'Training', EXPERIENCE[s.training.experience]?.label)}
      ${row('/more/landmarks', 'bars', '#3fc4e8', 'Volume landmarks', 'MEV · MAV · MRV')}`)}
    ${group('Library', html`
      ${row('/more/foods', 'food', '#34c68e', 'My foods', `${Object.values(s.foods).filter((f) => f.custom).length}`)}
      ${row('/more/recipes', 'recipe', '#f2c224', 'Recipes', `${Object.keys(s.recipes).length}`)}`)}
    ${group('Motivation', html`
      ${row('/more/journey', 'journey', '#ff8a4c', 'Journey')}
      ${row('/more/achievements', 'achievement', '#f5c451', 'Achievements', m.totals.questsDone ? `${fmt(m.totals.questsDone)} quests` : '')}`)}
    ${group('Data', html`
      ${row('/more/backup', 'backup', '#3fc4e8', 'Backup & restore', s.settings.lastBackup ? `Last ${fmtDate(s.settings.lastBackup)}` : 'Never')}
      ${row('/more/export', 'data', '#8f8fa3', 'Export as spreadsheet')}
      <a class="mrow" href="#/more/reset" style="color:var(--bad)"><span class="rc-ic" style="color:var(--bad)"><${Icon} name="reset" /></span><span class="grow">Reset app</span><span class="chev"><${Icon} name="right" /></span></a>`)}
    ${group('Support', html`
      ${row('/more/help', 'help', '#9c88ff', 'Help')}
      ${row('/more/about', 'bulb', '#f2c224', 'How Forge works')}`)}
    <p class="you-foot">Forge 7.0 · ${MODEL_VERSION} · Everything stays on this phone</p>
  </div>`;
}

const MODE_ART = {
  dark: { bg: '#0a0a0c', bar: '#1b1b1f' },
  light: { bg: '#f2f2f5', bar: '#ffffff' },
  system: { bg: 'linear-gradient(135deg, #0a0a0c 50%, #f2f2f5 50%)', bar: 'rgba(128,128,140,.45)' },
};

function Appearance() {
  const s = useStore();
  const th = { mode: 'dark', palette: 'graphite', ...(s.settings.theme || {}) };
  const set = (patch) => update((st) => { st.settings.theme = { ...th, ...patch }; });
  const customOn = th.palette === 'custom' && !!th.custom;
  const pickValue = th.custom || PALETTES.find((x) => x.id === th.palette)?.a || '#5b3cf0';
  const cv = customVars(pickValue, 'dark');
  const [hexDraft, setHexDraft] = useState(pickValue);
  useEffect(() => { if (normHex(hexDraft) !== th.custom && th.custom) setHexDraft(th.custom); }, [th.custom]);
  return html`<div class="screen">
    <${Header} backTo="" title="Appearance" />
    <h2 class="dsec-title" style="margin-top:4px">Mode</h2>
    <div class="mode-cards">${MODES.map(([v, l]) => {
      const a = MODE_ART[v];
      return html`<button class=${cls('mode-card', th.mode === v && 'on')} aria-pressed=${th.mode === v} onClick=${() => set({ mode: v })}>
        <span class="mc-art" style=${`background:${a.bg};padding:9px;gap:6px;align-content:start`}>
          <span style=${`background:${a.bar};border-radius:4px;height:11px`}></span>
          <span style="background:var(--accent);border-radius:4px;height:9px;width:45%"></span>
          <span style=${`background:${a.bar};border-radius:4px;height:11px;width:75%`}></span>
        </span>${l}</button>`;
    })}</div>
    <h2 class="dsec-title">Color</h2>
    <div class="card"><div class="pal-grid">${PALETTES.map((p) => {
      const on = th.palette === p.id;
      // Each swatch shows its accent as it looks in the mode on screen now.
      const sw = document.documentElement.dataset.mode === 'light' ? p.a : p.b;
      return html`<button class=${cls('pal', on && 'on')} aria-pressed=${on} aria-label=${`${p.name} colors`} onClick=${() => set({ palette: p.id })}>
        <i style=${`background:${sw}`}>${on && html`<span style=${`color:${inkOn(sw)};display:flex`}><${Icon} name="check" /></span>`}</i>${p.name}</button>`;
    })}
      <label class=${cls('pal', customOn && 'on')}>
        <i style=${`background:${th.custom ? cv['--accent'] : 'conic-gradient(from 90deg, #ff5f5f, #ffd23f, #4fd6a4, #4fa3ff, #b06cff, #ff5f9e, #ff5f5f)'}`}>
          ${customOn && html`<span style=${`color:${cv['--accent-ink']};display:flex`}><${Icon} name="check" /></span>`}
          <input type="color" class="pal-input" aria-label="Pick a custom color" value=${pickValue}
            onInput=${(e) => set({ palette: 'custom', custom: e.target.value })} />
        </i>Custom</label>
    </div>
    ${customOn && html`<div class="row mt16" style="gap:10px;align-items:center">
      <span class="small muted grow">Your color</span>
      <input class="input inline num" style="width:130px;text-transform:uppercase" maxlength="7" value=${hexDraft} aria-label="Custom color hex code"
        autocapitalize="characters" spellcheck="false"
        onInput=${(e) => { setHexDraft(e.target.value); const h = normHex(e.target.value); if (h) set({ palette: 'custom', custom: h }); }} />
    </div>`}
    </div>
    <h2 class="dsec-title">Preview</h2>
    <div class="card">
      <div class="row between"><div><div class="b">Weekly check-in</div><div class="small muted mt4">Your targets are on track.</div></div><span class="chip on">On track</span></div>
      <div class="ms-bar mt12" style="height:8px"><i style="width:62%;background:var(--accent)"></i></div>
      <div class="row mt16"><button class="btn primary grow">Primary</button><button class="btn grow">Secondary</button></div>
    </div>
    <p class="footnote">Custom uses the color you pick for buttons, tabs and highlights, and Forge works out matching lighter and darker shades. Protein, fat and carb colors stay the same in every theme so they're always easy to recognize. On iPhone, the clock and battery at the top switch to match after you close and reopen Forge.</p>
  </div>`;
}

function AiSettings() {
  const s = useStore();
  const [key, setKey] = useState(s.settings.aiKey || '');
  const [models, setModels] = useState(null);
  const [err, setErr] = useState(null);
  const load = async () => {
    setErr(null);
    try {
      const list = await visionModels();
      setModels(list);
      if (!getState().settings.aiModel) {
        const sug = await suggestedModel();
        if (sug) update((st) => { st.settings.aiModel = sug; });
      }
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { load(); }, []);
  const save = () => { update((st) => { st.settings.aiKey = key.trim(); }); toast(key.trim() ? 'Key saved on this phone' : 'Key removed'); };
  return html`<div class="screen">
    <${Header} backTo="" title="AI food logging" sub="Describe a meal, snap a photo, or read a nutrition label. Runs on your own OpenRouter account." />
    <div class="card">
      <h3>OpenRouter key</h3>
      <ol class="how small"><li>Sign in at <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener">openrouter.ai</a> and add a few dollars of credit.</li>
        <li>Create a key (setting a credit limit on it is a good idea) and copy it.</li><li>Paste it here and tap Save.</li></ol>
      <${Field} label="Key"><input class="input" type="password" value=${key} autocomplete="off" autocapitalize="off" spellcheck="false"
        onInput=${(e) => setKey(e.target.value)} placeholder="sk-or-…" aria-label="OpenRouter key" /></${Field}>
      <div class="row"><button class="btn primary grow" onClick=${save}>Save</button>
        ${s.settings.aiKey && html`<button class="btn danger" onClick=${() => { setKey(''); update((st) => { st.settings.aiKey = ''; }); toast('Key removed'); }}>Remove</button>`}</div>
      <p class="tiny muted mt8">Stored only in Forge on this phone and never included in backups, so you'll paste it again after a restore.</p>
    </div>
    <div class="card">
      <h3>Model</h3>
      <p class="small muted mt8">Any model that can see images works. Forge picks a fast, inexpensive one by default; most cost well under a cent per meal.</p>
      ${err && html`<div class="notice warn small">${err} <button class="link-btn" onClick=${load}>Try again</button></div>`}
      ${models ? html`<select class="input" aria-label="Model" value=${s.settings.aiModel || ''} onChange=${(e) => update((st) => { st.settings.aiModel = e.target.value; })}>
          ${!s.settings.aiModel && html`<option value="">Automatic</option>`}
          ${models.slice(0, 80).map((m) => html`<option value=${m.id}>${m.name}</option>`)}
        </select>` : !err && html`<div class="small muted">Loading models…</div>`}
    </div>
    <div class="card small muted">
      <b class="text">What gets sent</b>
      <p class="mt8" style="margin-bottom:0">Only the description or photo you choose to analyze goes to OpenRouter and the model's provider. Your logs, weight and profile never leave the phone. Results are estimates: Forge marks them as AI so you can review them, and treats days built mostly from estimates as a little less certain.</p>
    </div>
  </div>`;
}

function FoodLogSettings() {
  const s = useStore();
  return html`<div class="screen">
    <${Header} backTo="" title="Food Log" />
    <div class="card list-card">
      <label class="info-row"><div class="grow"><div class="il">Timeline starts at</div><div class="is">Earlier hours still show when they have food</div></div>
        <select class="input inline" value=${s.settings.dayStart ?? 6} onChange=${(e) => update((st) => { st.settings.dayStart = Number(e.target.value); })}>
          ${[0, 4, 5, 6, 7, 8, 9].map((h) => html`<option value=${h}>${new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: 'numeric' })}</option>`)}</select></label>
    </div>
    <p class="footnote">When you know a day is missing something, mark it Incomplete from the ⋯ menu on the Food Log. Forge leaves those days out instead of reading them as low-calorie days.</p>
  </div>`;
}

function StrategySettings() {
  const s = useStore();
  return html`<div class="screen">
    <${Header} backTo="" title="Strategy & coaching" />
    <div class="card list-card">
      <div class="info-row"><div class="grow"><div class="il">Pause coaching</div><div class="is">For holidays, illness or a break. Targets stay put and check-ins wait.</div></div>
        <${Toggle} checked=${s.settings.pauseCoaching} onChange=${(v) => update((st) => { st.settings.pauseCoaching = v; })} label="Pause coaching" /></div>
      <div class="info-row"><div class="grow"><div class="il">Hide calorie numbers</div><div class="is">Show protein, fat and carbs only. Forge works the same in the background.</div></div>
        <${Toggle} checked=${s.settings.hideCalories} onChange=${(v) => update((st) => { st.settings.hideCalories = v; })} label="Hide calorie numbers" /></div>
      <label class="info-row"><div class="grow"><div class="il">Check-in day</div></div>
        <select class="input inline" value=${s.goal.checkInDay} onChange=${(e) => update((st) => { st.goal.checkInDay = Number(e.target.value); })}>
          ${[1, 2, 3, 4, 5, 6, 0].map((d) => html`<option value=${d}>${DAY_NAMES[d]}</option>`)}</select></label>
    </div>
    <a class="btn block" href="#/strategy">Open Strategy</a>
    <p class="footnote">Tracking should help, not stress you out. If logging or the numbers start to feel bad, pausing or hiding calories is a good call, and so is talking to someone you trust.</p>
  </div>`;
}

function ExportData() {
  const s = useStore();
  const dl = (name, rows) => {
    const csv = rows.map((r) => r.map((v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const file = new File([blob], name, { type: 'text/csv' });
    if (navigator.canShare?.({ files: [file] })) { navigator.share({ files: [file], title: name }).catch(() => {}); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const daily = () => {
    const exp = Object.fromEntries(expenditureModel(s).series.map((x) => [x.date, x]));
    const days = [...new Set([...Object.keys(s.foodLog), ...Object.keys(s.weights), ...Object.keys(s.health?.days || {})])].sort();
    const rows = [['date', 'weight_lb', 'calories', 'protein_g', 'fat_g', 'carbs_g', 'day_status', 'expenditure', 'steps', 'watch_calories', 'sleep_h']];
    for (const d of days) {
      const t = entryTotals(s.foodLog[d]);
      const h = healthDay(s, d);
      rows.push([d, s.weights[d], Math.round(t.kcal) || '', Math.round(t.protein) || '', Math.round(t.fat) || '', Math.round(t.carbs) || '', s.dayStatus[d] || '', exp[d] ? Math.round(exp[d].tdee) : '', h.steps, watchKcal(h), h.sleep]);
    }
    dl(`forge-daily-${today()}.csv`, rows);
  };
  const foods = () => {
    const hm = (t) => `${String(Math.floor((t ?? 0) / 60)).padStart(2, '0')}:${String((t ?? 0) % 60).padStart(2, '0')}`;
    const rows = [['date', 'time', 'food', 'amount', 'grams', 'calories', 'protein_g', 'fat_g', 'carbs_g', 'source']];
    for (const d of Object.keys(s.foodLog).sort()) {
      for (const e of s.foodLog[d]) {
        rows.push([d, hm(e.time), e.name, e.quick ? 'quick add' : e.servingLabel ? `${e.qty} × ${e.servingLabel}` : '', Math.round(e.grams || 0), Math.round(e.n.kcal), Math.round(e.n.protein), Math.round(e.n.fat), Math.round(e.n.carbs), e.source === 'ai' ? 'AI' : e.quick ? 'quick' : 'food']);
      }
    }
    dl(`forge-food-${today()}.csv`, rows);
  };
  return html`<div class="screen">
    <${Header} backTo="" title="Export" sub="Spreadsheet files (CSV) for Numbers, Excel or Google Sheets. For a full copy you can restore, use Backup instead." />
    <button class="row-card" onClick=${daily}><span class="rc-ic"><${Glyph} name="bars" color="#5aa9ff" /></span><div class="grow"><div class="rt">Daily summary</div><div class="rs">Weight, intake, expenditure, steps, watch calories</div></div><span class="chev"><${Icon} name="right" /></span></button>
    <button class="row-card" onClick=${foods}><span class="rc-ic"><${Glyph} name="foodlog" color="#34c68e" /></span><div class="grow"><div class="rt">Every food entry</div><div class="rs">Date, time, amount and macros</div></div><span class="chev"><${Icon} name="right" /></span></button>
  </div>`;
}

function HealthSettings() {
  const s = useStore();
  const tr = tracking(s);
  const set = (patch) => update((st) => { st.tracking = { ...tracking(st), ...patch }; });
  return html`<div class="screen">
    <${Header} title="Health tracking" backTo="" sub="What shows up in Morning Check-In, your quests and Progress. Turn off anything you don't care about." />
    <${TrackFields} tr=${tr} set=${set} />
    <${Field} label="One tap on Home's water + adds">
      <${Picker} value=${tr.glass || 8} ariaLabel="Glass size" onChange=${(v) => set({ glass: Number(v) })}
        options=${[4, 6, 8, 10, 12, 16, 20, 24].map((n) => [n, `${n} oz`])} />
    </${Field}>
    <a class="row-card mt8" href="#/more/help?topic=health" style="text-decoration:none">
      <span class="rc-ic"><${Glyph} name="heart" color="#ff5fb4" /></span>
      <div class="grow"><div class="rt">Apple Health Shortcut</div><div class="rs">${tr.shortcut ? 'Set up' : 'Fill in your check-in with one paste'}</div></div>
      <span class="chev"><${Icon} name="right" /></span></a>
    <p class="footnote">Health numbers feed your Dashboard, recovery signal, quests and Ghost Mode. Apple Watch calories are only compared with your own normal: a sustained change can nudge today's expenditure a little (150 cal at most), but they're never added to your targets. Your weight trend and food logs stay in charge.</p>
  </div>`;
}

function Goal() {
  useEffect(() => { go('/strategy'); }, []);
  return null;
}

const YEAR = new Date().getFullYear();
function Profile() {
  const s = useStore();
  const p = s.profile;
  const set = (patch) => update((st) => { Object.assign(st.profile, patch); syncTargets(st); });
  const sf = p.safety || {};
  const setSafety = (k, v) => set({ safety: { ...sf, [k]: v } });
  const heights = Array.from({ length: 43 }, (_, i) => 48 + i).map((v) => [v, `${Math.floor(v / 12)}′ ${v % 12}″ (${Math.round(v * 2.54)} cm)`]);
  if (!heights.some(([v]) => v === Math.round(p.heightIn))) heights.push([Math.round(p.heightIn), `${Math.round(p.heightIn)} in`]);
  const w = latestTrend(s) || p.startWeight || 170;
  const pr = prior(s, w);
  const yn = [['no', 'No'], ['yes', 'Yes'], ['skip', 'Not saying']];
  const scr = safety(s);
  return html`<div class="screen">
    <${Header} backTo="" title="Profile & body" />
    <div class="center mb16"><${Avatar} s=${s} size=${96} />
      ${p.avatar && html`<button class="link-btn mt8" onClick=${() => { const id = p.avatar; update((st) => { st.profile.avatar = null; }); deletePhoto(id); }}>Remove photo</button>`}</div>
    <${Field} label="Name" hint="Stays on this phone.">
      <input class="input" value=${p.name || ''} placeholder="Your name" autocomplete="given-name" enterkeyhint="done"
        onChange=${(e) => set({ name: e.target.value.trim().slice(0, 40) })} /></${Field}>
    <${Field} label="Sex" hint="Only used for the starting estimate."><${Seg} options=${[['male', 'Male'], ['female', 'Female'], ['unspecified', 'Not set']]} value=${p.sex} onChange=${(v) => set({ sex: v })} /></${Field}>
    <${Field} label="Birthday"><input class="input" type="date" value=${p.birthDate || `${p.birthYear || 1995}-01-01`} onChange=${(e) => e.target.value && set({ birthDate: e.target.value, birthYear: Number(e.target.value.slice(0, 4)) })} /></${Field}>
    <${Field} label="Height"><${Picker} right value=${Math.round(p.heightIn)} ariaLabel="Height" onChange=${(v) => set({ heightIn: Number(v) })} options=${heights} /></${Field}>
    <${Field} label="Daily activity"><${Picker} value=${p.activity} ariaLabel="Activity" onChange=${(v) => set({ activity: v })}
      options=${Object.entries(ACTIVITY).map(([k, a]) => [k, `${a.label} · ${a.hint}`])} display=${ACTIVITY[p.activity]?.label} /></${Field}>
    <${Field} label="Workouts per week"><${Picker} value=${p.sessions ?? 5} ariaLabel="Workouts per week" onChange=${(v) => set({ sessions: Number(v) })} options=${SESSIONS.map((x) => [x.v, x.label])} /></${Field}>
    <${Field} label="Lifting experience"><${Picker} value=${p.liftExp || 'intermediate'} ariaLabel="Lifting experience" onChange=${(v) => set({ liftExp: v })}
      options=${[['none', 'Never lifted'], ['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']]} /></${Field}>
    <${Field} label="Body fat estimate" opt="Optional" hint="A measurement on the Body Fat screen replaces this."><${NumInput} value=${p.bodyFatPct} onChange=${(v) => set({ bodyFatPct: v })} suffix="%" /></${Field}>
    <${Field} label="Known expenditure" opt="Optional" hint=${`Your profile suggests about ${fmt(Math.round(pr.mean / 25) * 25)} cal. After a few weeks your own data takes over either way.`}>
      <${NumInput} decimal=${false} value=${p.startExpenditure} onChange=${(v) => set({ startExpenditure: v, startWeight: p.startWeight || w })} suffix="cal/day" /></${Field}>
    <h2 class="dsec-title">Health questions</h2>
    <div class="card">
      ${[['pregnant', 'Pregnant or breastfeeding'], ['ed', 'History of an eating disorder'], ['medical', 'A condition or medication that affects weight']].map(([k, l]) => html`<div class="field"><label>${l}</label>
        <${Seg} small value=${sf[k] || 'skip'} onChange=${(v) => setSafety(k, v)} options=${yn} /></div>`)}
      ${scr.reasons.length > 0 && html`<div class="notice small">${SAFETY_TEXT[scr.reasons[0]]}</div>`}
      ${!scr.reasons.length && scr.medical && html`<div class="notice small">${SAFETY_TEXT.medical}</div>`}
    </div>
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
    <${Header} backTo="" title="Volume landmarks" sub="Weekly direct sets per muscle" />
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
    <${Header} backTo="" title="My foods" right=${html`<button class="btn small" onClick=${() => go('/food/custom')}>+ New</button>`} />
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
    <${Header} backTo="" title="Food databases" />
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
      go('/dash');
    } catch (err) { toast(err.message); }
  };
  return html`<div class="screen">
    <${Header} backTo="" title="Backup & restore" />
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
    <${Header} backTo="" title="Reset app" />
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
  const pr = expenditureModel(s).prior;
  const pm = pr?.mean ?? pr;
  return html`<div class="screen">
    <${Header} backTo="" title="How Forge works" />
    <div class="card small">
      <h3>The loop</h3>
      <p class="mt8">Collect your logs → check them → estimate your weight trend → infer your expenditure → set targets → review progress weekly → adjust carefully. Every number comes with a range and a confidence level, and nothing changes without a reason Forge can explain.</p>
      <h3 class="mt12">Weight trend</h3>
      <p class="mt8">A statistical model separates slow tissue change from day-to-day water swings. Odd weigh-ins, and days you tag (travel, illness, a salty meal), count for less.</p>
      <h3 class="mt12">Expenditure</h3>
      <p class="mt8">It starts from your profile (Mifflin–St Jeor × an activity range${pm ? `, about ${fmt(Math.round(pm / 25) * 25)} cal for you` : ''}) and moves toward what your data shows: average intake on complete days, minus the energy in your trend change. The energy per pound depends on your body fat (often 2,500–3,300 cal rather than a flat 3,500). Missing days are skipped, never counted as zero.</p>
      <h3 class="mt12">Targets and check-ins</h3>
      <p class="mt8">Target = expenditure ± what your goal rate needs, with a calorie floor and a 25% cap on deficits. Each week Forge asks, in order: enough data? already inside your goal range? changed in the last two weeks? complete logs? did intake match the plan? unusual week? training or recovery suffering? Only then does it make a small change (100–150 cal at most).</p>
      <h3 class="mt12">Macros</h3>
      <p class="mt8">Protein first (0.7–1.0 g per lb), then fat (20–35% with a healthy minimum), and carbs get the rest. Rounded to 5 g.</p>
      <h3 class="mt12">Wearables</h3>
      <p class="mt8">Watch calories and steps are compared with your own normal. A sustained change can nudge today's estimate a little; they never override your logs and scale.</p>
    </div>
    <div class="card small">
      <h3>Training (RP-style)</h3>
      <p class="mt8">Mesocycles of 4–6 hard weeks plus a deload. Effort climbs from 3 reps in reserve to about 0. Each muscle starts near its minimum effective volume; sets are added when you recover well and removed when you don't, without passing its maximum recoverable volume. Weights go up when you beat your rep range at the target effort and down when you fall short.</p>
      <h3 class="mt12">Technique rules</h3><${TechniqueRules} />
    </div>
    <p class="tiny muted">Training principles inspired by Dr. Mike Israetel and Renaissance Periodization; not affiliated. Forge is not medical advice. Talk to a doctor before big diet changes, especially with a medical condition.</p>
  </div>`;
}

export function More() {
  const { path } = parseRoute();
  const page = path.split('/')[2];
  const pages = {
    settings: You, health: HealthSettings, help: Help, goal: Goal, profile: Profile, training: TrainingSettings,
    landmarks: Landmarks, foods: MyFoods, recipes: Recipes, data: DataSettings, backup: Backup, about: About, reset: ResetApp,
    ai: AiSettings, foodlog: FoodLogSettings, strategy: StrategySettings, export: ExportData, appearance: Appearance,
  };
  const P = pages[page] || You;
  return html`<${P} />`;
}

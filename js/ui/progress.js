import { html, useState, useEffect, today, fmt, fmtDate, fmtShort, uid, addDays, dateRange, mean } from '../lib.js';
import { update, useStore, savePhoto, getPhoto, deletePhoto } from '../store.js';
import { trendSeries, expenditureSeries, entryTotals, dayIncluded } from '../nutrition/algo.js';
import { getExercise, MUSCLES } from '../training/library.js';
import { allSessions } from '../training/engine.js';
import {
  Header, Seg, Sheet, Field, NumInput, Chips, Empty, parseRoute, go, toast,
} from './components.js';
import { TimeChart, RangePicker, inRange } from './charts.js';
import { WeightSheet } from './today.js';
import { ExerciseInfoSheet, exerciseHistory } from './exercise.js';

const BLUE = '#338ced';
const ORANGE = '#e76624';
const GRAY = '#9c9c9c';

export const MEASURES = [
  ['waist', 'Waist', 'in'], ['chest', 'Chest', 'in'], ['hips', 'Hips', 'in'], ['arm', 'Arm (flexed)', 'in'],
  ['thigh', 'Thigh', 'in'], ['calf', 'Calf', 'in'], ['neck', 'Neck', 'in'], ['bf', 'Body fat', '%'],
];

function MeasureSheet({ onClose }) {
  const s = useStore();
  const last = s.measurements[s.measurements.length - 1]?.values || {};
  const [date, setDate] = useState(today());
  const [v, setV] = useState({});
  const save = () => {
    const values = Object.fromEntries(Object.entries(v).filter(([, x]) => x != null));
    if (!Object.keys(values).length) { toast('Enter at least one measurement'); return; }
    update((st) => {
      const existing = st.measurements.find((m) => m.date === date);
      if (existing) Object.assign(existing.values, values);
      else st.measurements.push({ id: uid(), date, values });
      st.measurements.sort((a, b) => (a.date < b.date ? -1 : 1));
    });
    onClose();
  };
  return html`<${Sheet} open onClose=${onClose} title="Add measurements">
    <${Field} label="Date"><input class="input" type="date" value=${date} max=${today()} onChange=${(e) => setDate(e.target.value)} /></${Field}>
    <p class="tiny muted">Measure relaxed (except arm), same time of day, tape snug but not tight.</p>
    <div class="grid2">${MEASURES.map(([k, label, unit]) => html`<${Field} label=${label}>
      <${NumInput} value=${v[k]} onChange=${(x) => setV({ ...v, [k]: x })} suffix=${unit} placeholder=${last[k] != null ? String(last[k]) : ''} /></${Field}>`)}</div>
    <button class="btn primary block" onClick=${save}>Save</button>
  </${Sheet}>`;
}

function Body() {
  const s = useStore();
  const [range, setRange] = useState('90');
  const [weightOpen, setWeightOpen] = useState(false);
  const [measureOpen, setMeasureOpen] = useState(false);
  const [measure, setMeasure] = useState('waist');
  const tr = trendSeries(s.weights);
  const pts = inRange(tr.map((p) => ({ ...p, d: p.date })), range, today());
  const first = pts.find((p) => p.trend != null);
  const last = pts[pts.length - 1];
  const change = first && last ? last.trend - first.trend : null;
  const weeks = first && last ? Math.max(1, (pts.length - 1) / 7) : 1;
  const mPts = s.measurements.filter((m) => m.values[measure] != null).map((m) => ({ d: m.date, v: m.values[measure] }));
  return html`<div>
    <div class="card">
      <div class="card-title"><h3>Weight</h3><button class="btn small" onClick=${() => setWeightOpen(true)}>+ Log</button></div>
      <div class="row between mb8">
        <div><div class="mid-num num">${fmt(last?.trend, 1)} lb</div><div class="small muted">Trend weight</div></div>
        <div style="text-align:right"><div class="num"><b>${change == null ? '–' : `${change >= 0 ? '+' : ''}${fmt(change, 1)} lb`}</b></div>
          <div class="small muted num">${change == null ? '' : `${change / weeks >= 0 ? '+' : ''}${fmt(change / weeks, 2)} lb/wk`}</div></div>
      </div>
      <${RangePicker} value=${range} onChange=${setRange} />
      <div class="mt12"><${TimeChart} unit=" lb" yFmt=${(x) => fmt(x, 1)} series=${[
        { key: 'w', label: 'Scale weight', color: GRAY, type: 'dots', points: pts.map((p) => ({ d: p.date, v: p.weight })) },
        { key: 't', label: 'Trend', color: BLUE, points: pts.map((p) => ({ d: p.date, v: p.trend })) },
      ]} /></div>
      <p class="tiny muted">The trend smooths out water and food swings, so judge progress by it, not by daily weigh-ins.</p>
    </div>
    <div class="card">
      <div class="card-title"><h3>Measurements</h3><button class="btn small" onClick=${() => setMeasureOpen(true)}>+ Add</button></div>
      <div class="mb8"><${Chips} small options=${MEASURES.map(([k, l]) => [k, l])} value=${measure} onChange=${(v) => v && setMeasure(v)} /></div>
      ${mPts.length ? html`<${TimeChart} height=${150} series=${[{ key: measure, label: MEASURES.find((m) => m[0] === measure)[1], color: BLUE, points: mPts }]}
        yFmt=${(x) => fmt(x, 1)} />` : html`<${Empty}>No ${MEASURES.find((m) => m[0] === measure)[1].toLowerCase()} entries yet.</${Empty}>`}
    </div>
    ${weightOpen && html`<${WeightSheet} open onClose=${() => setWeightOpen(false)} />`}
    ${measureOpen && html`<${MeasureSheet} onClose=${() => setMeasureOpen(false)} />`}
  </div>`;
}

function Nutrition() {
  const s = useStore();
  const [range, setRange] = useState('90');
  const exp = expenditureSeries(s);
  const end = addDays(today(), -1);
  const ePts = inRange(exp.series.map((x) => ({ d: x.date, v: Math.round(x.tdee) })), range, end);
  const start = ePts[0]?.d || addDays(end, -30);
  const days = start <= end ? dateRange(start, end) : [];
  const targetAt = (d) => {
    const ci = [...s.checkIns].reverse().find((c) => c.date <= d);
    return ci?.targets?.kcal ?? null;
  };
  const intake = days.map((d) => ({ d, v: dayIncluded(s, d) ? Math.round(entryTotals(s.foodLog[d]).kcal) : null }));
  const targets = days.map((d) => ({ d, v: targetAt(d) }));
  const last7 = dateRange(addDays(end, -6), end).filter((d) => dayIncluded(s, d));
  const avg = (k) => mean(last7.map((d) => entryTotals(s.foodLog[d])[k]));
  return html`<div>
    <div class="card">
      <div class="card-title"><h3>Expenditure</h3></div>
      <div class="mid-num num">${fmt(exp.current)} <span class="small muted">kcal/day</span></div>
      <div class="small muted mb8">Started from ${fmt(exp.prior)} (${s.profile.startExpenditure ? 'your number' : 'formula'})</div>
      <${RangePicker} value=${range} onChange=${setRange} />
      <div class="mt12"><${TimeChart} unit=" kcal" series=${[{ key: 'e', label: 'Expenditure', color: BLUE, points: ePts }]} /></div>
    </div>
    <div class="card">
      <div class="card-title"><h3>Intake vs target</h3></div>
      <div class="grid3 mb8 small">
        <div><div class="muted">7-day avg</div><b class="num">${fmt(avg('kcal'))}</b> kcal</div>
        <div><div class="muted">Protein</div><b class="num">${fmt(avg('protein'))}</b> g</div>
        <div><div class="muted">Days logged</div><b class="num">${last7.length}</b>/7</div>
      </div>
      <${TimeChart} zero unit=" kcal" series=${[
        { key: 'i', label: 'Intake (complete days)', color: GRAY, type: 'bars', points: intake },
        { key: 't', label: 'Target', color: ORANGE, dashed: true, points: targets },
      ]} />
    </div>
    <div class="section-label">Check-ins</div>
    <div class="list">${[...s.checkIns].reverse().slice(0, 20).map((c) => html`<div class="list-item">
      <div class="grow"><div>${fmtDate(c.date)}${c.type === 'start' ? ' · Start' : c.type === 'manual' ? ' · Manual' : ''}</div>
        <div class="small muted">Expenditure ${fmt(c.expenditure)}${c.weeklyChange != null ? ` · trend ${c.weeklyChange >= 0 ? '+' : ''}${fmt(c.weeklyChange, 1)} lb/wk` : ''}${c.avgIntake != null ? ` · ate ${fmt(c.avgIntake)}/day` : ''}</div></div>
      <div class="num" style="text-align:right"><b>${fmt(c.targets.kcal)}</b><div class="tiny muted">P${c.targets.protein} C${c.targets.carbs} F${c.targets.fat}</div></div>
    </div>`)}</div>
  </div>`;
}

function Strength() {
  const s = useStore();
  const [info, setInfo] = useState(null);
  const ids = [...new Set(allSessions(s).filter((x) => x.status === 'done').flatMap((x) => x.exercises.map((e) => e.exerciseId)))];
  const rows = ids.map((id) => {
    const h = exerciseHistory(s, id).filter((x) => !x.isDeload);
    if (!h.length) return null;
    const firstBest = h[0].best;
    const lastBest = h[h.length - 1].best;
    return { id, ex: getExercise(s, id), n: h.length, last: lastBest, change: lastBest - firstBest, date: h[h.length - 1].date };
  }).filter((r) => r && r.ex).sort((a, b) => (a.date < b.date ? 1 : -1));
  if (!rows.length) return html`<${Empty}>Finish a workout to see strength trends here.</${Empty}>`;
  return html`<div>
    <p class="small muted">Estimated 1-rep max from your best set each session, adjusted for reps in reserve. Tap an exercise for its chart and history.</p>
    <div class="list">${rows.map((r) => html`<button class="list-item" onClick=${() => setInfo(r.id)}>
      <div class="grow" style="min-width:0"><div class="ellipsis">${r.ex.name}</div><div class="small muted">${MUSCLES[r.ex.muscle].label} · ${r.n} sessions · last ${fmtShort(r.date)}</div></div>
      <div style="text-align:right"><b class="num">${fmt(r.last)}</b><div class=${`tiny num ${r.change > 0 ? 'good' : ''}`}>${r.change >= 0 ? '+' : ''}${fmt(r.change)}</div></div>
    </button>`)}</div>
    ${info && html`<${ExerciseInfoSheet} exerciseId=${info} onClose=${() => setInfo(null)} />`}
  </div>`;
}

// ---- Photos ----
async function resizeImage(file, max = 1400) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}

function PhotoImg({ id, style }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    getPhoto(id).then((b) => { if (b) { url = URL.createObjectURL(b); setSrc(url); } });
    return () => url && URL.revokeObjectURL(url);
  }, [id]);
  return src ? html`<img src=${src} alt="" style=${style} />` : html`<div style=${`${style || ''};background:var(--surface-2)`}></div>`;
}

function Photos() {
  const s = useStore();
  const [pose, setPose] = useState('front');
  const [view, setView] = useState(null);
  const [compare, setCompare] = useState([]);
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const blob = await resizeImage(file);
      const id = uid();
      await savePhoto(id, blob);
      update((st) => { st.photos.push({ id, date: today(), pose }); });
      toast('Photo saved on this phone');
    } catch { toast('Could not read that photo'); }
    setBusy(false);
  };
  const photos = [...s.photos].sort((a, b) => (a.date < b.date ? 1 : -1));
  const toggleCompare = (id) => setCompare(compare.includes(id) ? compare.filter((x) => x !== id) : [...compare, id].slice(-2));
  return html`<div>
    <div class="card">
      <div class="row between"><b>Add a progress photo</b></div>
      <div class="mt8"><${Seg} small options=${[['front', 'Front'], ['side', 'Side'], ['back', 'Back']]} value=${pose} onChange=${setPose} /></div>
      <label class="btn primary block mt12">${busy ? 'Saving…' : 'Take or choose photo'}
        <input type="file" accept="image/*" style="display:none" onChange=${add} /></label>
      <p class="tiny muted mt8">Same spot, lighting and time of day each time. Photos stay in this app on your phone (include them in backups from More → Backup).</p>
    </div>
    ${compare.length === 2 && html`<div class="card"><div class="card-title"><h3>Compare</h3><button class="btn small" onClick=${() => setCompare([])}>Clear</button></div>
      <div class="grid2">${compare.map((id) => {
        const p = s.photos.find((x) => x.id === id);
        return html`<div><${PhotoImg} id=${id} style="width:100%;border-radius:8px" /><div class="small muted center">${p ? fmtShort(p.date) : ''}</div></div>`;
      })}</div></div>`}
    ${photos.length ? html`<p class="tiny muted">Tap a photo to view it. Mark two with Compare to see them side by side.</p>
      <div class="photo-grid">${photos.map((p) => html`<button onClick=${() => setView(p)} aria-label=${`Photo ${p.date} ${p.pose}`}
        style=${compare.includes(p.id) ? 'outline:3px solid var(--accent)' : ''}>
        <${PhotoImg} id=${p.id} /><span class="cap">${fmtShort(p.date)} · ${p.pose}</span></button>`)}</div>`
      : html`<${Empty}>No photos yet.</${Empty}>`}
    ${view && html`<${Sheet} open onClose=${() => setView(null)} title=${`${fmtDate(view.date)} · ${view.pose}`}>
      <${PhotoImg} id=${view.id} style="width:100%;border-radius:10px" />
      <div class="row mt12">
        <button class="btn grow" onClick=${() => { toggleCompare(view.id); setView(null); }}>${compare.includes(view.id) ? 'Remove from compare' : 'Compare'}</button>
        <button class="btn danger" onClick=${async () => {
          if (!confirm('Delete this photo permanently?')) return;
          await deletePhoto(view.id);
          update((st) => { st.photos = st.photos.filter((x) => x.id !== view.id); });
          setView(null);
        }}>Delete</button>
      </div>
    </${Sheet}>`}
  </div>`;
}

export function Progress() {
  const { params } = parseRoute();
  const tab = params.tab || 'body';
  return html`<div class="screen">
    <${Header} title="Progress" />
    <${Seg} options=${[['body', 'Body'], ['nutrition', 'Nutrition'], ['strength', 'Strength'], ['photos', 'Photos']]}
      value=${tab} onChange=${(t) => go(`/progress?tab=${t}`)} />
    <div class="mt12">
      ${tab === 'body' && html`<${Body} />`}
      ${tab === 'nutrition' && html`<${Nutrition} />`}
      ${tab === 'strength' && html`<${Strength} />`}
      ${tab === 'photos' && html`<${Photos} />`}
    </div>
  </div>`;
}

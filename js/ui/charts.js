// Small SVG time-series chart: lines, dots and bars on one date axis, one y-axis,
// crosshair + tooltip on touch/hover, legend for 2+ series, optional table view.
import { html, useEffect, useRef, useState, useMemo, diffDays, addDays, fmtShort, fmt } from '../lib.js';

function niceTicks(lo, hi, count = 4) {
  const span = hi - lo || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || raw;
  const start = Math.ceil(lo / step) * step;
  const out = [];
  for (let v = start; v <= hi + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

export const RANGES = [['7', '1W'], ['30', '1M'], ['90', '3M'], ['180', '6M'], ['365', '1Y']];
export function RangePicker({ value, onChange, all }) {
  const list = all ? [...RANGES, ['all', 'All']] : RANGES;
  return html`<div class="range-row" role="tablist">${list.map(([v, l]) => html`<button role="tab" aria-selected=${v === value}
    class=${v === value ? 'on' : ''} onClick=${() => onChange(v)}>${l}</button>`)}</div>`;
}
export function inRange(points, range, end) {
  if (range === 'all') return points;
  const from = addDays(end, -Number(range));
  return points.filter((p) => p.d >= from);
}

export function TimeChart({ series, height = 180, yFmt = (v) => fmt(v), unit = '', zero = false }) {
  const ref = useRef(null);
  const [w, setW] = useState(340);
  const [hover, setHover] = useState(null);
  const [table, setTable] = useState(false);
  const gid = useMemo(() => `ch${Math.random().toString(36).slice(2, 8)}`, []);
  const hasData = series.some((s) => s.points.some((p) => p.v != null || p.lo != null));
  useEffect(() => {
    if (!ref.current) return undefined;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [hasData]);

  const all = series.flatMap((s) => (s.type === 'band'
    ? s.points.filter((p) => p.lo != null).flatMap((p) => [{ d: p.d, v: p.lo }, { d: p.d, v: p.hi }])
    : s.points.filter((p) => p.v != null)));
  if (!all.length) return html`<div ref=${ref} class="empty small">Not enough data yet.</div>`;
  const dates = [...new Set(series.flatMap((s) => s.points.map((p) => p.d)))].sort();
  const d0 = dates[0];
  const d1 = dates[dates.length - 1];
  const nDays = Math.max(1, diffDays(d0, d1));
  let lo = Math.min(...all.map((p) => p.v));
  let hi = Math.max(...all.map((p) => p.v));
  if (zero) lo = Math.min(0, lo);
  const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.05 || 1;
  lo = zero && lo >= 0 ? 0 : lo - pad;
  hi += pad;
  const ticks = niceTicks(lo, hi, 4);
  const L = 44; const R = 8; const T = 8; const B = 22;
  const pw = w - L - R;
  const ph = height - T - B;
  const hasBars = series.some((s) => s.type === 'bars');
  const barW = hasBars ? Math.max(2, pw / (nDays + 1) - 2) : 0;
  const x = (d) => L + (hasBars ? barW / 2 + 1 : 0) + (diffDays(d0, d) / nDays) * (pw - (hasBars ? barW + 2 : 0));
  const y = (v) => T + ph - ((v - lo) / (hi - lo)) * ph;
  const xTicks = nDays < 2 ? [d0] : [0, 1 / 3, 2 / 3, 1].map((f) => addDays(d0, Math.round(f * nDays)));

  const onMove = (e) => {
    const rect = ref.current.getBoundingClientRect();
    const px = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    const idx = Math.round(((px - L) / pw) * nDays);
    const d = addDays(d0, Math.max(0, Math.min(nDays, idx)));
    setHover(d);
  };

  const linePath = (pts) => {
    let p = '';
    let pen = false;
    for (const pt of pts) {
      if (pt.v == null) { pen = false; continue; }
      p += `${pen ? 'L' : 'M'}${x(pt.d).toFixed(1)},${y(pt.v).toFixed(1)}`;
      pen = true;
    }
    return p;
  };
  const valueAt = (s, d) => {
    const p = s.points.find((q) => q.d === d);
    if (!p) return null;
    return s.type === 'band' ? (p.lo == null ? null : `${yFmt(p.lo)}–${yFmt(p.hi)}`) : p.v;
  };
  const show = (s, v) => (s.type === 'band' ? v : yFmt(v));
  const showLegend = series.length > 1;

  return html`<div ref=${ref}>
    ${showLegend && html`<div class="legend">${series.map((s) => html`<span>
      <i class=${`swatch ${s.type === 'dots' ? 'dotted' : ''} ${s.type === 'band' ? 'band' : ''} ${s.dashed ? 'dashed' : ''}`} style=${`background:${s.color}`}></i>${s.label}</span>`)}</div>`}
    <div class="chart" onPointerMove=${onMove} onPointerDown=${onMove}
      onPointerLeave=${() => setHover(null)} onTouchMove=${onMove}>
      <svg viewBox=${`0 0 ${w} ${height}`} height=${height} role="img"
        aria-label=${series.map((s) => s.label).join(', ')}>
        ${ticks.map((t) => html`<g>
          <line x1=${L} x2=${w - R} y1=${y(t)} y2=${y(t)} stroke="var(--line)" stroke-width="1" />
          <text x=${L - 8} y=${y(t) + 4} text-anchor="end" font-size="11" fill="var(--text-3)" class="num">${yFmt(t)}</text>
        </g>`)}
        <line x1=${L} x2=${w - R} y1=${T + ph} y2=${T + ph} stroke="var(--line-2)" stroke-width="1" />
        ${xTicks.map((d, i) => html`<text x=${x(d)} y=${height - 6} font-size="11" fill="var(--text-3)"
          text-anchor=${i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}>${fmtShort(d)}</text>`)}
        <defs>${series.filter((s) => s.area).map((s, i) => html`<linearGradient id=${`${gid}${i}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color=${s.color} stop-opacity=".45" /><stop offset="1" stop-color=${s.color} stop-opacity="0" /></linearGradient>`)}</defs>
        ${series.filter((s) => s.area).map((s, i) => {
          const pts = s.points.filter((p) => p.v != null);
          if (pts.length < 2) return null;
          return html`<path d=${`${linePath(pts)}L${x(pts[pts.length - 1].d).toFixed(1)},${T + ph}L${x(pts[0].d).toFixed(1)},${T + ph}Z`} fill=${`url(#${gid}${i})`} />`;
        })}
        ${series.filter((s) => s.type === 'band').map((s) => {
          const pts = s.points.filter((p) => p.lo != null);
          if (pts.length < 2) return null;
          const top = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.d).toFixed(1)},${y(p.hi).toFixed(1)}`).join('');
          const bot = [...pts].reverse().map((p) => `L${x(p.d).toFixed(1)},${y(p.lo).toFixed(1)}`).join('');
          return html`<path d=${`${top}${bot}Z`} fill=${s.color} opacity=".18" />`;
        })}
        ${series.filter((s) => s.type !== 'band').map((s) => {
          if (s.type === 'bars') {
            return s.points.filter((p) => p.v != null).map((p) => {
              const top = y(Math.max(p.v, lo));
              const base = y(Math.max(lo, 0));
              const hgt = Math.max(1, base - top);
              return html`<rect x=${x(p.d) - barW / 2} y=${top} width=${barW} height=${hgt}
                rx=${Math.min(2, barW / 2)} fill=${s.color} opacity=${hover && hover !== p.d ? 0.55 : 1} />`;
            });
          }
          if (s.type === 'dots') {
            return s.points.filter((p) => p.v != null).map((p) => html`<circle cx=${x(p.d)} cy=${y(p.v)} r=${p.hollow ? 3.5 : 4}
              fill=${p.hollow ? 'var(--surface)' : s.color} stroke=${p.hollow ? s.color : 'var(--surface)'} stroke-width="2" />`);
          }
          return html`<path d=${linePath(s.points)} fill="none" stroke=${s.color} stroke-width="2"
            stroke-linejoin="round" stroke-linecap="round" stroke-dasharray=${s.dashed ? '5 4' : undefined} />`;
        })}
        ${hover && html`<g>
          <line x1=${x(hover)} x2=${x(hover)} y1=${T} y2=${T + ph} stroke="var(--fill-3)" stroke-width="1" stroke-dasharray="3 3" />
          ${series.filter((s) => s.type !== 'bars' && s.type !== 'band' && valueAt(s, hover) != null).map((s) => html`<circle
            cx=${x(hover)} cy=${y(valueAt(s, hover))} r="5" fill=${s.color} stroke="var(--surface)" stroke-width="2" />`)}
        </g>`}
      </svg>
      ${hover && html`<div class="tip" style=${`left:${Math.min(Math.max(0, x(hover) - 60), w - 140)}px`}>
        <div class="faint" style="margin-bottom:3px">${fmtShort(hover)}</div>
        ${series.map((s) => {
          const v = valueAt(s, hover);
          return v == null ? null : html`<div>${series.length > 1 && html`<span class="dot" style=${`background:${s.color}`}></span> ${s.label}: `}<b class="num" style=${series.length > 1 ? '' : 'font-size:17px'}>${show(s, v)}${unit}</b></div>`;
        })}
      </div>`}
    </div>
    <div class="row between mt8">
      <span></span>
      <button class="link-btn small" onClick=${() => setTable(!table)} aria-expanded=${table}>${table ? 'Hide table' : 'Show table'}</button>
    </div>
    ${table && html`<div style="max-height:260px;overflow:auto">
      <table class="data"><thead><tr><th>Date</th>${series.map((s) => html`<th>${s.label}</th>`)}</tr></thead>
      <tbody>${[...dates].reverse().map((d) => html`<tr><td>${fmtShort(d)}</td>${series.map((s) => {
        const v = valueAt(s, d);
        return html`<td>${v == null ? '–' : show(s, v)}</td>`;
      })}</tr>`)}</tbody></table></div>`}
  </div>`;
}

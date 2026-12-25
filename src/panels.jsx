// The Charts tab: Monthly Manager Performance (line chart), Billing progress (doughnut), PO Expiry (months),
// Projects by Segment (bars), Project Managers (stacked bars) and Top Customers (bars).
// Click a bar or a slice to filter the whole page by it; click it again to remove the filter.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { titleCase, tidyStatus, plain, inr, shortInr, formatValue } from './util';
import * as kit from './chartkit';
import Table from './table';
import Details from './details';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SKIP_STATUSES = ['completed', 'order cancelled'];
const NAVY = '#1e3a8a';
const ORANGE = '#ea580c';


const GOLD = '#d97706';
const MIN_BOARD = 540; // the smallest board height (px) before the page is allowed to scroll


const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();
const rupee = (v) => '\u20b9 ' + shortInr(v);
// Short numbers for the bottom axis of the bar charts: 1500 -> 1.5K, 250000 -> 2.5 L, 30000000 -> 3 Cr (L = lakh, Cr = crore).
const shortAxis = (v) => {
  const n = Number(v) || 0;
  const a = Math.abs(n);
  const t = (x) => String(Math.round(x * 100) / 100);
  if (a >= 1e7) return t(n / 1e7) + ' Cr';
  if (a >= 1e5) return t(n / 1e5) + ' L';
  if (a >= 1e3) return t(n / 1e3) + 'K';
  return t(n);
};
// Long names are cut for the axis; the tooltip shows the whole name.
const cut = (s, n = 24) => (s.length > n ? s.slice(0, n - 1) + '\u2026' : s);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pct = (v, total) => { const x = total ? (v / total) * 100 : 0; return x > 0 && x < 1 ? '<1%' : Math.round(x) + '%'; };

// ---------- the card every chart sits in ----------
const ICONS = {
  trend: ['M3 17l6-6 4 4 8-8', 'M15 7h6v6'],
  billing: ['M12 3a9 9 0 1 0 9 9', 'M12 3v9h9'],
  people: ['M16 19v-1a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v1', 'M10 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z', 'M20 19v-1a3 3 0 0 0-2.2-2.9', 'M15.5 4.3a3.5 3.5 0 0 1 0 6.4'],
  building: ['M4 21V5l8-2v18', 'M12 9l8 2v10', 'M2 21h20', 'M8 8h.01', 'M8 12h.01', 'M8 16h.01'],
  pie: ['M12 3a9 9 0 1 0 9 9h-9z', 'M14.5 2.7A9 9 0 0 1 21.3 9.5h-6.8z'],
  bars: ['M4 20h16', 'M7 20v-7', 'M12 20V5', 'M17 20v-10'],
  calendar: ['M3.5 6.5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z', 'M3.5 10h17', 'M8 3v3', 'M16 3v3'],
};

function Card({ cls, icon, tone, title, sub, right, children }) {
  return (
    <section className={'cx-card ' + cls} style={{ '--tone': tone }}>
      <header className="cx-head">
        <span className="cx-ico" aria-hidden="true"><svg viewBox="0 0 24 24">{ICONS[icon].map((d) => <path key={d} d={d} />)}</svg></span>
        <div className="cx-titles"><h3>{title}</h3>{sub && <p>{sub}</p>}</div>
        {right && <div className="cx-right">{right}</div>}
      </header>
      <div className="cx-body">{children}</div>
    </section>
  );
}

// Two small buttons that switch between two views of the same chart.
function Switch({ value, options, onChange, label }) {
  return (
    <div className="mm-types" role="group" aria-label={label}>
      {options.map(([key, text]) => (
        <button key={key} type="button" className={'mm-type' + (value === key ? ' on' : '')} aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>
      ))}
    </div>
  );
}

// ---------- numbers for the charts ----------
// Rows -> [{ label, n, value, billed, unbilled }] (used only if the server is old and sends no totals).
function groupRows(rows, labelColumn, names) {
  const found = new Map();
  rows.forEach((r) => {
    const label = norm(r[labelColumn]) || 'Not set';
    const hit = found.get(label.toLowerCase()) || { label, n: 0, value: 0, billed: 0, unbilled: 0 };
    hit.n += 1;
    hit.value += Number(r[names.value]) || 0;
    hit.billed += names.billed ? Number(r[names.billed]) || 0 : 0;
    hit.unbilled += names.unbilled ? Number(r[names.unbilled]) || 0 : 0;
    found.set(label.toLowerCase(), hit);
  });
  return [...found.values()];
}

// ---------- horizontal bars (one colour) ----------
const BAR_ROW = 30; // pixels per bar; the box scrolls when there are more bars than fit
function HBar({ items, fill, money, marks, onPick, aria, pad }) {
  const canvas = useRef(null);
  const chart = useRef(null);
  const lastItems = useRef(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const text = (n) => (money ? rupee(n) : String(n));

  useEffect(() => {
    let alive = true;
    kit.setupChartJs(() => { if (alive && chart.current) chart.current.update('none'); });
    chart.current = new window.Chart(canvas.current, {
      type: 'bar',
      data: { labels: [], datasets: [{ data: [], borderRadius: 6, borderSkipped: false, maxBarThickness: 22 }] },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false, layout: { padding: { right: pad } },
        interaction: { mode: 'index', axis: 'y', intersect: false },
        animation: kit.reduceMotion() ? false : { duration: 800, easing: 'easeOutCubic', delay: (c) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * 40 : 0) },
        onHover: (e, els) => { if (e.native) e.native.target.style.cursor = els.length && pickRef.current ? 'pointer' : 'default'; },
        onClick: (e, els) => { if (els.length && pickRef.current) pickRef.current(chart.current.$names[els[0].index]); },
        plugins: {
          legend: { display: false },
          tooltip: { ...kit.TOOLTIP, displayColors: false, callbacks: {
            title: (its) => titleCase(its[0].chart.$names[its[0].dataIndex]),
            label: (it) => { const t = it.chart.$total; return ` ${it.chart.$long(it.parsed.x)} (${pct(it.parsed.x, t)})`; },
            footer: () => (pickRef.current ? 'Click to filter by this' : ''),
          } },
        },
        scales: {
          x: { beginAtZero: true, grid: { color: '#e2e8f0' }, border: { display: false, dash: [3, 4] }, ticks: {
            maxTicksLimit: 5, precision: 0, padding: 6,
            maxRotation: 0, minRotation: 0, autoSkip: true, // straight (never slanted); a label that would not fit is skipped
            align: 'inner', // the first and last label stay inside the chart
            callback(v) { return this.chart.$money ? '\u20b9' + shortAxis(v) : shortAxis(v); },
          } },
          y: { grid: { display: false }, border: { color: '#cbd5e1' }, ticks: { autoSkip: false } },
        },
      },
      plugins: [kit.barTracks, kit.barValueLabels],
    });
    return () => { alive = false; chart.current.destroy(); chart.current = null; };
  }, []);

  useEffect(() => {
    const c = chart.current;
    const fresh = lastItems.current !== items; // new figures animate; moving the outline does not
    lastItems.current = items;
    c.$total = items.reduce((s, x) => s + x.v, 0);
    c.$fmt = text;
    c.$money = money; // read by the axis labels
    c.options.scales.x.ticks.maxTicksLimit = money ? 4 : 5; // amounts are wider than counts, so fewer labels
    c.$long = money ? (n) => '\u20b9 ' + inr(n) : (n) => plural(n, 'project');
    c.$names = items.map((x) => x.label);
    c.data.labels = items.map((x) => cut(titleCase(x.label)));
    Object.assign(c.data.datasets[0], {
      data: items.map((x) => x.v), backgroundColor: fill, borderColor: '#0f172a',
      borderWidth: items.map((x) => (marks && marks.some((m) => same(m, x.label)) ? 3 : 0)),
    });
    c.update(fresh && !kit.reduceMotion() ? undefined : 'none');
  });

  return (
    <div className="cx-scroll">
      <div style={{ height: items.length * BAR_ROW + 36, minHeight: '100%', position: 'relative' }}>
        <canvas ref={canvas} role="img" aria-label={aria} />
      </div>
    </div>
  );
}

// ---------- standing bars (one colour): used for Projects by Segment ----------
// Names are written straight under the bars (long ones are cut and wrapped, the tooltip has the whole name).
// With very many segments the box scrolls sideways instead of squeezing the bars.
const COL_W = 62; // pixels per bar slot
const BIG_BAR = 100; // the widest a clicked bar becomes (other bars: 46)
function wrapName(text, max = 10) {
  const words = titleCase(text).split(' ').map((w) => (w.length > max ? w.slice(0, max - 1) + '\u2026' : w));
  const lines = [];
  words.forEach((w) => {
    const last = lines.length - 1;
    if (last >= 0 && (lines[last] + ' ' + w).length <= max) lines[last] += ' ' + w; else lines.push(w);
  });
  return lines.length > 3 ? [...lines.slice(0, 2), lines[2] + '\u2026'] : lines;
}
// The number written just above each bar (chart.$fmt makes the text).
const colValueLabels = {
  id: 'colValueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = '700 11.5px ' + window.Chart.defaults.font.family;
    ctx.fillStyle = '#0f172a';
    chart.getDatasetMeta(0).data.forEach((bar, i) => {
      ctx.fillText(chart.$fmt(chart.data.datasets[0].data[i]), bar.x, bar.y - 5);
    });
    ctx.restore();
  },
};
// slideFrom (a screen position) makes a bar shown alone slide from there to its new place while it grows bigger;
// onArrived is called when it gets there. max is the scale of the full chart, so the bar starts at the height it had.
function VBar({ items, color, money, marks, onPick, hint, total, max, slideFrom, onArrived, aria }) {
  const box = useRef(null);
  const big = useRef(false); // true once the bar shown alone has started to grow
  const canvas = useRef(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const chart = useRef(null);
  const lastItems = useRef(null);

  useEffect(() => {
    let alive = true;
    kit.setupChartJs(() => { if (alive && chart.current) chart.current.update('none'); });
    chart.current = new window.Chart(canvas.current, {
      type: 'bar',
      data: { labels: [], datasets: [{ data: [], borderRadius: { topLeft: 7, topRight: 7 }, borderSkipped: false, maxBarThickness: 46 }] },
      options: {
        responsive: true, maintainAspectRatio: false, layout: { padding: { top: 24, right: 6 } },
        interaction: { mode: 'index', axis: 'x', intersect: false },
        animation: kit.reduceMotion() || slideFrom != null ? false : { duration: 800, easing: 'easeOutCubic', delay: (c) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * 40 : 0) },
        onHover: (e, els) => { if (e.native) e.native.target.style.cursor = els.length ? 'pointer' : 'default'; },
        onClick: (e, els) => { if (els.length && pickRef.current) pickRef.current(chart.current.$names[els[0].index], canvas.current.getBoundingClientRect().left + els[0].element.x); },
        plugins: {
          legend: { display: false },
          tooltip: { ...kit.TOOLTIP, displayColors: false, callbacks: {
            title: (its) => titleCase(its[0].chart.$names[its[0].dataIndex]),
            label: (it) => { const t = it.chart.$total; return ` ${it.chart.$long(it.parsed.y)} (${pct(it.parsed.y, t)})`; },
            footer: (its) => its[0].chart.$hint,
          } },
        },
        scales: {
          x: { grid: { display: false }, border: { color: '#cbd5e1' }, ticks: {
            autoSkip: false, maxRotation: 0, minRotation: 0, padding: 6, font: { size: 11 },
            // the wider the slot of a bar, the longer the name that is written under it (10 to 18 letters per line)
            callback(value) {
              const names = this.chart.$names || [];
              const slot = this.width / Math.max(1, names.length);
              return wrapName(names[value] == null ? '' : names[value], Math.max(10, Math.min(18, Math.floor(slot / 6.4))));
            },
          } },
          y: { beginAtZero: true, grace: '4%', grid: { color: '#e2e8f0' }, border: { display: false, dash: [3, 4] }, ticks: {
            maxTicksLimit: 5, precision: 0, padding: 6,
            callback(v) { return this.chart.$money ? '\u20b9' + shortAxis(v) : shortAxis(v); },
          } },
        },
      },
      plugins: [colValueLabels],
    });
    return () => { alive = false; chart.current.destroy(); chart.current = null; };
  }, []);

  useEffect(() => {
    const c = chart.current;
    const fresh = lastItems.current !== items; // new figures animate; moving the outline does not
    lastItems.current = items;
    c.$total = items.reduce((s, x) => s + x.v, 0);
    c.$money = money; // read by the axis labels
    c.$fmt = money ? rupee : (n) => String(n);
    c.$long = money ? (n) => '\u20b9 ' + inr(n) : (n) => plural(n, 'project');
    c.$names = items.map((x) => x.label);
    c.$hint = hint;
    c.$total = total ?? c.$total; // one bar alone still shows its share of all segments
    c.options.scales.y.suggestedMax = big.current ? undefined : max;
    c.data.labels = items.map((x) => titleCase(x.label)); // the axis wraps them (see the tick callback)
    Object.assign(c.data.datasets[0], {
      data: items.map((x) => x.v), borderColor: '#0f172a', maxBarThickness: big.current ? BIG_BAR : 46,
      backgroundColor: (ctx) => { // a soft top-to-bottom gradient of the bar colour
        const a = ctx.chart.chartArea;
        if (!a) return color;
        const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
        g.addColorStop(0, color);
        g.addColorStop(1, color + 'b3');
        return g;
      },
      borderWidth: items.map((x) => (marks && marks.some((m) => same(m, x.label)) ? 3 : 0)),
    });
    c.update(fresh && !kit.reduceMotion() ? undefined : 'none');
  });

  // Runs once, after the effects above have drawn the chart.
  useEffect(() => {
    if (slideFrom == null) return undefined;
    const c = chart.current;
    const bar = c.getDatasetMeta(0).data[0];
    const still = kit.reduceMotion() || !bar || !box.current.animate;
    const grow = () => { // full height and wider
      big.current = true;
      c.options.animation = still ? false : { duration: 600, easing: 'easeInOutQuad' };
      c.options.scales.y.suggestedMax = undefined;
      c.data.datasets[0].maxBarThickness = BIG_BAR;
      c.update();
    };
    if (still) { grow(); onArrived(); return undefined; }
    const dx = slideFrom - (canvas.current.getBoundingClientRect().left + bar.x);
    const slide = box.current.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], { duration: 600, easing: 'ease-in-out', fill: 'backwards' });
    slide.onfinish = onArrived;
    grow();
    return () => { slide.onfinish = null; slide.cancel(); };
  }, []);

  return (
    <div className="cx-vscroll" ref={box}>
      <div style={{ position: 'relative', height: '100%', minWidth: items.length * COL_W + 56 }}>
        <canvas ref={canvas} role="img" aria-label={aria} />
      </div>
    </div>
  );
}

// ---------- 1. Monthly Manager Performance ----------
// [{ manager, y, m, n, value }]: the server counts all matching projects; an old server: the loaded rows.
function monthlyItems(data, settings) {
  if (Array.isArray(data.monthlyCounts)) {
    return data.monthlyCounts.map((c) => { const [y, m] = String(c.ym).split('-').map(Number); return { manager: c.manager, y, m, n: c.n, value: c.value }; });
  }
  const dateColumn = settings.monthlyDateColumn || 'Order Date';
  const found = new Map();
  data.rows.forEach((r) => {
    const d = String(r[dateColumn] || '').match(/^(\d{4})-(\d{2})/);
    if (!d) return;
    const manager = norm(r[settings.columns.incharge]) || 'Not set';
    const key = manager.toLowerCase() + '|' + d[1] + d[2];
    const hit = found.get(key) || { manager, y: Number(d[1]), m: Number(d[2]), n: 0, value: 0 };
    hit.n += 1;
    hit.value += Number(r[settings.totalColumn]) || 0;
    found.set(key, hit);
  });
  return [...found.values()];
}

// FINANCIAL YEAR (April to March), written like the Year filter: 2025-26 = April 2025 to March 2026.
const fyOf = (y, m) => (m >= 4 ? y : y - 1); // m = 1..12
const fyLabel = (fy) => `${fy}-${String((fy + 1) % 100).padStart(2, '0')}`;
const FY_MONTHS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2]; // positions in MONTHS: April first, March last
// The Year filter on the left writes a financial year as '2025-26'; the chart works with its first year (2025). Anything else gives null.
const fyFromText = (text) => { const m = /^(\d{4})-(\d{2})$/.exec(String(text ?? '').trim()); return m && (Number(m[1]) + 1) % 100 === Number(m[2]) ? Number(m[1]) : null; };

// Which financial year the line chart shows, in this order:
//  1. the year picked in the chart's own Year list (only while the Year filter on the left has not changed since),
//  2. the year(s) ticked in the Year filter on the left that have data here (the current one if it is among them, else the newest),
//  3. the current financial year, 4. the newest year that has data.
export function chartYear({ years, picked, filterYears, thisFy }) {
  if (picked !== null && years.includes(picked)) return picked;
  const wanted = filterYears.filter((y) => years.includes(y));
  if (wanted.length) return wanted.includes(thisFy) ? thisFy : Math.max(...wanted);
  return years.includes(thisFy) ? thisFy : years[0] ?? thisFy;
}

function MonthlyChart({ n, value, mode, year }) {
  const canvas = useRef(null);
  const chart = useRef(null);

  useEffect(() => {
    let alive = true;
    kit.setupChartJs(() => { if (alive && chart.current) chart.current.update('none'); });
    const combo = mode === 'combo';
    const area = (ctx) => {
      const a = ctx.chart.chartArea;
      if (!a) return 'rgba(30, 58, 138, 0.12)';
      const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
      g.addColorStop(0, 'rgba(30, 58, 138, 0.28)');
      g.addColorStop(1, 'rgba(30, 58, 138, 0.02)');
      return g;
    };
    const bars = (ctx) => {
      const a = ctx.chart.chartArea;
      if (!a) return NAVY;
      const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
      g.addColorStop(0, '#5b7bd0');
      g.addColorStop(1, NAVY);
      return g;
    };
    const dots = (color) => ({ pointRadius: 4, pointHoverRadius: 6, pointBackgroundColor: '#ffffff', pointBorderColor: color, pointBorderWidth: 2 });
    chart.current = new window.Chart(canvas.current, {
      type: combo ? 'bar' : 'line',
      data: {
        labels: FY_MONTHS.map((i) => MONTHS[i].slice(0, 3)),
        datasets: [
          combo
            ? { type: 'bar', label: 'Project Value', yAxisID: 'y', data: [], backgroundColor: bars, borderRadius: 6, maxBarThickness: 30, order: 2 }
            : { type: 'line', label: 'Project Value', yAxisID: 'y', data: [], borderColor: NAVY, borderWidth: 2.5, backgroundColor: area, fill: true, tension: 0.35, ...dots(NAVY), order: 2 },
          { type: 'line', label: 'No. of Projects', yAxisID: 'y1', data: [], borderColor: ORANGE, backgroundColor: ORANGE, borderWidth: 2.5, tension: 0.35, ...dots(ORANGE), order: 1 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false, layout: { padding: { top: 6, right: 4 } },
        interaction: { mode: 'index', intersect: false },
        animation: kit.reduceMotion() ? false : { duration: 800, easing: 'easeOutCubic' },
        plugins: {
          legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, boxHeight: 8, padding: 18 } },
          tooltip: {
            ...kit.TOOLTIP,
            callbacks: {
              title: (items) => `${MONTHS[FY_MONTHS[items[0].dataIndex]]} ${items[0].dataIndex < 9 ? items[0].chart.$year : items[0].chart.$year + 1}`, // April-December are in the first calendar year, January-March in the next
              label: (it) => (it.dataset.yAxisID === 'y1' ? ` Projects: ${it.parsed.y}` : ` Project Value: \u20b9 ${inr(it.parsed.y)}`),
            },
          },
        },
        scales: {
          x: { grid: { display: false }, border: { color: '#cbd5e1' } },
          y: { beginAtZero: true, position: 'left', grid: { color: '#e2e8f0' }, border: { display: false }, ticks: { maxTicksLimit: 6, callback: (v) => rupee(v) } },
          y1: { beginAtZero: true, position: 'right', grid: { drawOnChartArea: false }, border: { display: false }, ticks: { precision: 0, maxTicksLimit: 6 } },
        },
      },
    });
    return () => { alive = false; chart.current.destroy(); chart.current = null; };
  }, [mode]);

  useEffect(() => {
    const c = chart.current;
    c.$year = year;
    c.data.datasets[0].data = value;
    c.data.datasets[1].data = n;
    c.update();
  }, [n, value, year, mode]);

  return <canvas ref={canvas} role="img" aria-label="Projects and project value per month of the financial year" />;
}

function MonthlyPerformance({ settings, data, filterYears }) {
  // The pick is remembered together with the Year filter it was made under; when that filter changes, the chart follows the filter again.
  const [pick, setPick] = useState({ year: null, key: '' });
  const filterKey = filterYears.join(',');
  const [wantedManager, setWantedManager] = useState(''); // '' = all managers
  const [mode, setMode] = useState('line');
  const items = useMemo(() => monthlyItems(data, settings), [data, settings]);
  const now = new Date();
  const thisFy = fyOf(now.getFullYear(), now.getMonth() + 1);
  const years = useMemo(() => [...new Set(items.map((i) => fyOf(i.y, i.m)))].sort((a, b) => b - a), [items]); // financial years, newest first
  const managers = useMemo(() => {
    const seen = new Map();
    items.forEach((i) => { if (!seen.has(i.manager.toLowerCase())) seen.set(i.manager.toLowerCase(), i.manager); });
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);
  const year = chartYear({ years, picked: pick.key === filterKey ? pick.year : null, filterYears, thisFy }); // the first year of the financial year (2025 = 2025-26)
  const manager = managers.some(([key]) => key === wantedManager) ? wantedManager : '';
  const managerName = manager ? titleCase(managers.find(([key]) => key === manager)[1]) : 'All managers';

  const n = Array(12).fill(0);
  const value = Array(12).fill(0);
  items.forEach((i) => {
    if (fyOf(i.y, i.m) !== year || (manager && i.manager.toLowerCase() !== manager)) return;
    const at = (i.m - 4 + 12) % 12; // April = 0 ... March = 11
    n[at] += i.n;
    value[at] += i.value;
  });
  const totalN = n.reduce((s, x) => s + x, 0);
  const totalValue = value.reduce((s, x) => s + x, 0);
  const monthsCounted = year === thisFy ? ((now.getMonth() + 1 - 4 + 12) % 12) + 1 : 12; // a running financial year is averaged over the months since April
  const dateLabel = settings.monthlyDateColumn || 'Order Date';

  const controls = (
    <>
      <label className="mm-pick" title="Financial year of the Due Date. It follows the Year filter on the left when one is ticked."><span>Year</span>
        <select id="mm-year" value={year} onChange={(e) => setPick({ year: Number(e.target.value), key: filterKey })}>
          {years.length ? years.map((y) => <option key={y} value={y}>{fyLabel(y)}</option>) : <option value={year}>{fyLabel(year)}</option>}
        </select>
      </label>
      <label className="mm-pick"><span>Manager</span>
        <select id="mm-manager" value={manager} onChange={(e) => setWantedManager(e.target.value)}>
          <option value="">All managers</option>
          {managers.map(([key, name]) => <option key={key} value={key}>{titleCase(name)}</option>)}
        </select>
      </label>
      <Switch value={mode} onChange={setMode} label="Chart type" options={[['line', 'Line'], ['combo', 'Combo']]} />
    </>
  );
  return (
    <Card cls="cx-monthly" icon="trend" tone={NAVY} title="Monthly Manager Performance" sub={`FY ${fyLabel(year)} \u00b7 ${managerName} \u00b7 by ${dateLabel}`} right={controls}>
      <div className="mm-kpis">
        <div className="mm-kpi"><span>Total Projects</span><strong>{totalN}</strong><small>{(totalN / monthsCounted).toFixed(1)} avg / month</small></div>
        <div className="mm-kpi" title={'\u20b9 ' + inr(totalValue)}><span>Total Project Value</span><strong>{rupee(totalValue)}</strong><small>{rupee(totalValue / monthsCounted)} avg / month</small></div>
      </div>
      <div className="mm-chart">
        <MonthlyChart n={n} value={value} mode={mode} year={year} />
        {totalN === 0 && <p className="mm-empty">No projects found for FY {fyLabel(year)}{manager ? ' (' + managerName + ')' : ''}, counted by {dateLabel}.</p>}
      </div>
    </Card>
  );
}

// ---------- 7. PO Expiry months ----------
// The 12 month tiles. Clicking a month shows the list of projects expiring in it instead of the tiles.
const LIST_BOX = { position: 'relative', flex: '1 1 auto', height: '100%', minHeight: 140 };
const LIST = { position: 'absolute', inset: 0, overflowY: 'auto', margin: 0, padding: '0 4px 0 0', listStyle: 'none', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(min(320px, 100%), 1fr))', gap: 6, alignContent: 'start' };
const PAGE = 200; // cards drawn at once, so a very big segment does not slow the page
const ITEM = { minWidth: 0, padding: '8px 10px', borderWidth: 1, borderStyle: 'solid', borderRadius: 8 };
// Card colours of the month list: red = due date passed, blue = still ongoing (due today or later).
const PLAIN = { background: '#ffffff', borderColor: '#e2e8f0' };
const SHADES = {
  expired: { label: 'Expired', box: { background: '#fee2e2', borderColor: '#fca5a5 #fca5a5 #fca5a5 #dc2626' }, text: '#b91c1c' },
  ongoing: { label: 'Ongoing', box: { background: '#dbeafe', borderColor: '#93c5fd #93c5fd #93c5fd #2563eb' }, text: '#1d4ed8' },
};
// Today as YYYY-MM-DD in the PC's own time, so it compares directly with the due dates.
const todayText = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const LINE = { display: 'flex', justifyContent: 'space-between', gap: 8 };
const CUT = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }; // cut names get the full-text popup (hovertip.js)
const SMALL = { fontSize: 11.5, color: '#475569' };

function ProjectList({ settings, rows, label, shaded }) {
  const [limit, setLimit] = useState(PAGE);
  const { acaRef, customer, incharge, expiry, year } = settings.columns;
  const today = todayText();
  return (
    <div style={LIST_BOX}>
      <ul style={LIST} tabIndex={0} aria-label={label}>
        {rows.slice(0, limit).map((r, i) => {
          const shade = shaded ? SHADES[String(r[expiry]).slice(0, 10) < today ? 'expired' : 'ongoing'] : null;
          return (
          <li key={r[year] + '|' + r[acaRef] + '|' + i} style={{ ...ITEM, ...(shade ? { ...shade.box, borderWidth: '1px 1px 1px 5px' } : PLAIN) }}>
            <div style={LINE}>
              <strong style={{ fontSize: 13 }}>{r[acaRef]}</strong>
              <strong style={{ fontSize: 13, whiteSpace: 'nowrap' }}>{'\u20b9 ' + inr(r[settings.totalColumn])}</strong>
            </div>
            <div style={{ ...CUT, fontSize: 12.5 }}>{titleCase(r[customer])}</div>
            <div style={{ ...LINE, ...SMALL }}>
              <span style={CUT}>{[titleCase(r[incharge]), titleCase(tidyStatus(r[settings.statusColumn]))].filter(Boolean).join(' \u00b7 ')}</span>
              <span style={{ whiteSpace: 'nowrap' }}>{shade && <><strong style={{ color: shade.text }}>{shade.label}</strong> {'\u00b7'} </>}Due {formatValue(r[expiry]) || 'not set'}</span>
            </div>
          </li>
          );
        })}
        {rows.length > limit && (
          <li style={{ gridColumn: '1 / -1', textAlign: 'center' }}>
            <button type="button" className="btn btn-light" onClick={() => setLimit(limit + PAGE)}>Show more ({rows.length - limit} left)</button>
          </li>
        )}
      </ul>
    </div>
  );
}

// v142: the projects of the opened segment, as the SAME table as the Projects tab (sorting, Total row, long text in a bubble).
// Clicking a row opens that project's details (the same Details box as the Projects tab) in a popup.
const NO_WORDS = [];
// v155: the popup carries its own layout (inline styles + this small style sheet), so it is ALWAYS in the middle of the screen,
// whatever version of style.css is in use.
const POP_STYLE = { position: 'fixed', top: 0, right: 0, bottom: 0, left: 0, zIndex: 3000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, boxSizing: 'border-box', background: 'rgba(15, 23, 42, 0.45)' };
const BOX_STYLE = { width: 'min(460px, 100%)', height: 'min(80vh, 680px)', display: 'flex' };
const SEG_CSS = '.seg-table{position:relative;flex:1 1 auto;height:100%;min-height:140px;min-width:0;display:flex;flex-direction:column}'
  + '.seg-table .table-wrap{height:100%;flex:1 1 auto;min-height:0;animation:none}'
  + '.seg-pop-box .details{width:100%;height:100%;max-width:100%;min-width:0;margin:0;box-shadow:0 18px 48px rgba(15,23,42,.45);animation:none}';
function SegmentTable({ settings, rows, onEdit, canEdit }) {
  const [row, setRow] = useState(null);
  const totals = useMemo(() => { // the Total row adds up the projects listed here
    const out = {};
    settings.listColumns.filter((c) => c.type === 'money').forEach((c) => { out[c.column] = rows.reduce((s, r) => s + (Number(r[c.column]) || 0), 0); });
    return out;
  }, [rows, settings]);
  useEffect(() => { setRow(null); }, [rows]);
  useEffect(() => {
    if (!row) return undefined;
    const esc = (e) => { if (e.key === 'Escape') setRow(null); };
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [row]);
  return (
    <>
      <style>{SEG_CSS}</style>
      <div className="seg-table">
        <Table settings={settings} rows={rows} totals={totals} words={NO_WORDS} loading={false} selected={row} onSelect={setRow} />
      </div>
      {row && createPortal( // drawn straight in <body>, so the card's animation cannot shift the popup
        <div className="seg-pop" style={POP_STYLE} onMouseDown={(e) => { if (e.target === e.currentTarget) setRow(null); }}>
          <div className="seg-pop-box" style={BOX_STYLE} role="dialog" aria-modal="true" aria-label="Project details">
            <Details settings={settings} row={row} onClose={() => setRow(null)} onEdit={(info) => { setRow(null); if (onEdit) onEdit(info); }} canEdit={canEdit} />
          </div>
        </div>, document.body)}
    </>
  );
}

// The segment results fade in once the bar has finished sliding.
function FadeIn({ children }) {
  const box = useRef(null);
  useEffect(() => { if (!kit.reduceMotion() && box.current.animate) box.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }); }, []);
  return <div ref={box} style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', height: '100%' }}>{children}</div>;
}

// Slide between the month tiles and the month's list. dir: 1 = forward (comes in from the right), -1 = back (from the left), 0 = no movement.
const OUT_MS = 180;
const IN_MS = 340;
const canSlide = (el) => Boolean(el && el.animate) && !kit.reduceMotion();
function Slide({ innerRef, dir, children }) {
  useLayoutEffect(() => { // before the screen is drawn, so the new content never flashes in place first
    const el = innerRef.current;
    if (!dir || !canSlide(el)) return undefined;
    const clip = el.parentElement; // the card body: hides the part that is still outside, only while moving
    clip.style.overflow = 'hidden';
    const move = el.animate([{ transform: `translateX(${dir * 100}%)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: IN_MS, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    move.onfinish = () => { clip.style.overflow = ''; };
    return () => { move.cancel(); clip.style.overflow = ''; };
  }, []);
  return <div ref={innerRef} style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minHeight: 0, height: '100%' }}>{children}</div>;
}

function Months({ settings, rows }) {
  const [wanted, setWanted] = useState(null);
  const [open, setOpen] = useState(null); // { year: '2026', month: 0..11 } while one month is shown as a list
  const body = useRef(null); // what is inside the card now (tiles or list)
  const dir = useRef(0);
  const leaving = useRef(false); // true while the old content slides out: more clicks are ignored
  // Old content slides out, then the new one slides in.
  const go = (next) => {
    if (leaving.current) return;
    dir.current = next ? 1 : -1;
    const el = body.current;
    if (!canSlide(el)) { setOpen(next); return; }
    leaving.current = true;
    el.parentElement.style.overflow = 'hidden';
    const move = el.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: `translateX(${dir.current * -35}%)`, opacity: 0 }], { duration: OUT_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    move.onfinish = () => { leaving.current = false; el.parentElement && (el.parentElement.style.overflow = ''); setOpen(next); };
  };
  const perYear = {};
  rows.forEach((r) => {
    if (SKIP_STATUSES.includes(tidyStatus(r[settings.statusColumn]).toLowerCase())) return;
    const m = String(r[settings.columns.expiry] || '').match(/^(\d{4})-(\d{2})/);
    if (!m || m[2] < 1 || m[2] > 12) return;
    const months = (perYear[m[1]] = perYear[m[1]] || Array.from({ length: 12 }, () => []));
    months[Number(m[2]) - 1].push(r); // the tiles count these lists, so a count and its list always agree
  });
  const years = Object.keys(perYear).sort().reverse();
  const now = new Date();
  const thisYear = String(now.getFullYear());
  const year = years.includes(wanted) ? wanted : years.includes(thisYear) ? thisYear : years[0] || '';

  if (open) {
    const due = (r) => String(r[settings.columns.expiry]);
    const list = [...((perYear[open.year] || [])[open.month] || [])]
      .sort((a, b) => due(a).localeCompare(due(b)) || String(a[settings.columns.acaRef]).localeCompare(String(b[settings.columns.acaRef])));
    const value = list.reduce((s, r) => s + (Number(r[settings.totalColumn]) || 0), 0);
    const back = (
      <button type="button" className="btn btn-light" style={{ padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap' }} autoFocus onClick={() => go(null)}>{'\u2190'} All months</button>
    );
    return (
      <Card cls="cx-expiry" icon="calendar" tone={NAVY} title={`${MONTHS[open.month]} ${open.year}`} sub={`${plural(list.length, 'PO')} expiring \u00b7 ${rupee(value)}`} right={back}>
        <Slide key="list" innerRef={body} dir={dir.current}>
          {list.length ? <ProjectList settings={settings} rows={list} label="Projects expiring in this month" shaded /> : <p className="cx-empty">No POs expiring in this month.</p>}
        </Slide>
      </Card>
    );
  }

  const counts = (perYear[year] || Array.from({ length: 12 }, () => [])).map((l) => l.length);
  const most = Math.max(1, ...counts);
  const total = counts.reduce((s, x) => s + x, 0);
  const select = (
    <select id="expiry-year" className="cx-select" aria-label="Year of PO expiry" value={year} onChange={(e) => setWanted(e.target.value)}>
      {years.length ? years.map((y) => <option key={y}>{y}</option>) : <option value="">No data</option>}
    </select>
  );
  return (
    <Card cls="cx-expiry" icon="calendar" tone={NAVY} title="PO Expiry" sub={`${plural(total, 'PO')} in ${year || 'the year'} (completed and cancelled are not counted)`} right={select}>
      <Slide key="tiles" innerRef={body} dir={dir.current}>
        <div id="month-list" className="cx-months">
          {MONTHS.map((name, i) => {
            const past = Number(year) < now.getFullYear() || (year === thisYear && i < now.getMonth());
            const cls = 'cx-month' + (counts[i] ? ' has' : '') + (counts[i] && past ? ' past' : '') + (year === thisYear && i === now.getMonth() ? ' current' : '');
            const show = () => { if (year) go({ year, month: i }); };
            return (
              <div key={name} className={cls} style={{ '--fill': counts[i] / most, cursor: 'pointer' }} title={`${name}: ${plural(counts[i], 'PO')} expiring. Click to see the list`}
                role="button" tabIndex={0} onClick={show} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(); } }}>
                <span className="cx-month-name">{name.slice(0, 3)}</span>
                <span className="cx-month-count">{counts[i]}</span>
                <i />
              </div>
            );
          })}
        </div>
      </Slide>
    </Card>
  );
}

// ---------- the board ----------
// Three cards: Monthly Manager Performance (top left), Projects by Segment (below it, same width, standing bars) and
// PO Expiry (the whole right-hand column, a vertical list of the 12 months). The places are set by style.css (v31).
export default function Panels({ settings, data, selected, filters, options, update, onEdit, canEdit }) {
  const segmentColumn = ((settings.listColumns || []).find((c) => plain(c.column) === 'segment') || {}).column || 'Segment';
  const names = { value: settings.totalColumn };

  // The years ticked in the Year filter on the left, as first years (2025 = 2025-26). Nothing ticked or everything ticked = no filter, like the dropdown's "All".
  const yearTicked = filters ? filters.year : undefined;
  const yearAll = options ? options.year : undefined;
  const filterYears = useMemo(() => {
    const ticked = yearTicked || [];
    if (ticked.length === 0 || ticked.length === (yearAll || []).length) return [];
    return ticked.map(fyFromText).filter((y) => y !== null);
  }, [yearTicked, yearAll]);

  const segmentAll = useMemo(() => {
    const list = Array.isArray(data.segmentCounts)
      ? data.segmentCounts.map((s) => ({ label: s.segment, n: s.n, value: s.value || 0 }))
      : groupRows(data.rows, segmentColumn, names);
    return list.filter((s) => s.n > 0);
  }, [data, segmentColumn, names.value]);
  const [segmentBy, setSegmentBy] = useState('count');
  const segmentItems = useMemo(() => segmentAll.map((s) => ({ label: s.label, v: segmentBy === 'value' ? s.value : s.n }))
    .filter((s) => s.v > 0).sort((a, b) => b.v - a.v || a.label.localeCompare(b.label)), [segmentAll, segmentBy]);
  const segmentTotal = segmentAll.reduce((s, x) => s + x.n, 0);

  // A clicked bar stays alone and its projects are listed beside it. Clicking it again (or "All segments") goes back.
  const [openSegment, setOpenSegment] = useState(null); // { label, from: screen position of the clicked bar }
  const [arrived, setArrived] = useState(false); // true once the bar has reached the left: then the results show
  const showSegment = (label, from) => { setArrived(false); setOpenSegment({ label, from }); };
  const picked = openSegment === null ? null : segmentAll.find((s) => same(s.label, openSegment.label)) || null;
  const pickedRows = useMemo(() => {
    if (!picked) return [];
    const due = (r) => String(r[settings.columns.expiry] || '');
    return data.rows.filter((r) => same(norm(r[segmentColumn]) || 'Not set', picked.label))
      .sort((a, b) => due(a).localeCompare(due(b)));
  }, [data, picked, segmentColumn, settings]);

  // The segment of the clicked project is outlined in the chart.
  const markSegment = useMemo(() => (selected && selected[segmentColumn] != null ? [norm(selected[segmentColumn]) || 'Not set'] : []), [selected, segmentColumn]);
  const ref = selected ? selected[settings.columns.acaRef] : '';

  // FIT TO ONE SCREEN: the board gets exactly the height that is left in the window (below the header, tabs, summary bar and
  // filter chips), so all the charts are seen without scrolling. style.css (v32) reads --board-h. On a very short window the
  // board stops at MIN_BOARD and the page scrolls a little, because smaller charts would not be readable.
  const board = useRef(null);
  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return undefined;
    const fit = () => {
      const top = el.getBoundingClientRect().top + window.scrollY;
      const room = Math.floor(window.innerHeight - top - 14);
      el.style.setProperty('--board-h', Math.max(MIN_BOARD, room) + 'px');
    };
    fit();
    const watch = new ResizeObserver(fit); // the summary bar or the filter chips change height
    watch.observe(el.parentElement);
    window.addEventListener('resize', fit);
    return () => { watch.disconnect(); window.removeEventListener('resize', fit); };
  }, []);

  if (!kit.hasChartJs()) {
    return <p className="cx-nolib">The charts need Chart.js. Open http://localhost:3000/vendor/chart.umd.js: it should show code. If it says "Cannot GET", run npm install chart.js@4.4.7 in the project folder and restart the server.</p>;
  }
  const none = (text) => <p className="cx-empty">{text}</p>;
  return (
    <div className="cx-board" ref={board}>
      <MonthlyPerformance settings={settings} data={data} filterYears={filterYears} />

      <Months settings={settings} rows={data.rows} />

      <Card cls="cx-segment" icon="bars" tone={GOLD} title={picked ? titleCase(picked.label) : 'Projects by Segment'}
        sub={picked
          ? `${plural(picked.n, 'project')} \u00b7 ${rupee(picked.value)}${pickedRows.length < picked.n ? ` (only the ${pickedRows.length} loaded are listed; use the filters to narrow down)` : ''}`
          : `${plural(segmentTotal, 'project')} in ${plural(segmentAll.length, 'segment')}${selected ? ` | ${ref} is in ${titleCase(markSegment[0] || '')}` : ''}`}
        right={(
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {picked && <button type="button" className="btn btn-light" style={{ padding: '4px 10px', fontSize: 12, whiteSpace: 'nowrap' }} onClick={() => setOpenSegment(null)}>{'\u2190'} All segments</button>}
            <Switch value={segmentBy} onChange={setSegmentBy} label="Count or value" options={[['count', 'Count'], ['value', 'Value']]} />
          </div>
        )}>
        {picked ? (
          <div style={{ display: 'flex', gap: 12, flex: '1 1 auto', height: '100%', minHeight: 0, overflow: 'hidden' }}>
            <div style={{ display: 'flex', flexDirection: 'column', width: 130, flex: 'none', minHeight: 140 }}>
              <VBar key="one" slideFrom={openSegment.from} onArrived={() => setArrived(true)} max={segmentItems.length ? segmentItems[0].v : undefined} items={[{ label: picked.label, v: segmentBy === 'value' ? picked.value : picked.n }]} color={NAVY} money={segmentBy === 'value'}
                total={segmentAll.reduce((s, x) => s + (segmentBy === 'value' ? x.value : x.n), 0)}
                onPick={() => setOpenSegment(null)} hint="Click to see all segments" aria={'Projects in ' + picked.label} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0 }}>
              {arrived && (
                <FadeIn key={picked.label}>
                  {pickedRows.length ? <SegmentTable settings={settings} rows={pickedRows} onEdit={onEdit} canEdit={canEdit} /> : none('None of the loaded projects are in this segment.')}
                </FadeIn>
              )}
            </div>
          </div>
        ) : segmentItems.length
          ? <VBar key="all" items={segmentItems} color={NAVY} money={segmentBy === 'value'} marks={markSegment} onPick={showSegment} hint="Click to see the list" aria="Projects per segment" />
          : none('No projects to show.')}
      </Card>
    </div>
  );
}
// The Charts tab: Monthly Manager Performance (line chart), Billing progress (doughnut), PO Expiry (months),
// Projects by Segment (bars), Project Managers (stacked bars) and Top Customers (bars).
// Click a bar or a slice to filter the whole page by it; click it again to remove the filter.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { titleCase, tidyStatus, plain, inr, shortInr } from './util';
import * as kit from './chartkit';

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
function VBar({ items, color, money, marks, aria }) {
  const canvas = useRef(null);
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
        animation: kit.reduceMotion() ? false : { duration: 800, easing: 'easeOutCubic', delay: (c) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * 40 : 0) },
        plugins: {
          legend: { display: false },
          tooltip: { ...kit.TOOLTIP, displayColors: false, callbacks: {
            title: (its) => titleCase(its[0].chart.$names[its[0].dataIndex]),
            label: (it) => { const t = it.chart.$total; return ` ${it.chart.$long(it.parsed.y)} (${pct(it.parsed.y, t)})`; },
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
    c.data.labels = items.map((x) => titleCase(x.label)); // the axis wraps them (see the tick callback)
    Object.assign(c.data.datasets[0], {
      data: items.map((x) => x.v), borderColor: '#0f172a',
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

  return (
    <div className="cx-vscroll">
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

function MonthlyPerformance({ settings, data }) {
  const [wantedYear, setWantedYear] = useState(null);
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
  const year = years.includes(wantedYear) ? wantedYear : years.includes(thisFy) ? thisFy : years[0] ?? thisFy; // the first year of the financial year (2025 = 2025-26)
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
      <label className="mm-pick"><span>Year</span>
        <select id="mm-year" value={year} onChange={(e) => setWantedYear(Number(e.target.value))}>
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
function Months({ settings, rows }) {
  const [wanted, setWanted] = useState(null);
  const perYear = {};
  rows.forEach((r) => {
    if (SKIP_STATUSES.includes(tidyStatus(r[settings.statusColumn]).toLowerCase())) return;
    const m = String(r[settings.columns.expiry] || '').match(/^(\d{4})-(\d{2})/);
    if (!m || m[2] < 1 || m[2] > 12) return;
    (perYear[m[1]] = perYear[m[1]] || Array(12).fill(0))[Number(m[2]) - 1] += 1;
  });
  const years = Object.keys(perYear).sort().reverse();
  const now = new Date();
  const thisYear = String(now.getFullYear());
  const year = years.includes(wanted) ? wanted : years.includes(thisYear) ? thisYear : years[0] || '';
  const counts = perYear[year] || Array(12).fill(0);
  const most = Math.max(1, ...counts);
  const total = counts.reduce((s, x) => s + x, 0);
  const select = (
    <select id="expiry-year" className="cx-select" aria-label="Year of PO expiry" value={year} onChange={(e) => setWanted(e.target.value)}>
      {years.length ? years.map((y) => <option key={y}>{y}</option>) : <option value="">No data</option>}
    </select>
  );
  return (
    <Card cls="cx-expiry" icon="calendar" tone={NAVY} title="PO Expiry" sub={`${plural(total, 'PO')} in ${year || 'the year'} (completed and cancelled are not counted)`} right={select}>
      <div id="month-list" className="cx-months">
        {MONTHS.map((name, i) => {
          const past = Number(year) < now.getFullYear() || (year === thisYear && i < now.getMonth());
          const cls = 'cx-month' + (counts[i] ? ' has' : '') + (counts[i] && past ? ' past' : '') + (year === thisYear && i === now.getMonth() ? ' current' : '');
          return (
            <div key={name} className={cls} style={{ '--fill': counts[i] / most }} title={`${name}: ${plural(counts[i], 'PO')} expiring`}>
              <span className="cx-month-name">{name.slice(0, 3)}</span>
              <span className="cx-month-count">{counts[i]}</span>
              <i />
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// ---------- the board ----------
// Three cards: Monthly Manager Performance (top left), Projects by Segment (below it, same width, standing bars) and
// PO Expiry (the whole right-hand column, a vertical list of the 12 months). The places are set by style.css (v31).
export default function Panels({ settings, data, selected, filters, options, update }) {
  const segmentColumn = ((settings.listColumns || []).find((c) => plain(c.column) === 'segment') || {}).column || 'Segment';
  const names = { value: settings.totalColumn };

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
      <MonthlyPerformance settings={settings} data={data} />

      <Months settings={settings} rows={data.rows} />

      <Card cls="cx-segment" icon="bars" tone={GOLD} title="Projects by Segment" sub={`${plural(segmentTotal, 'project')} in ${plural(segmentAll.length, 'segment')}${selected ? ` | ${ref} is in ${titleCase(markSegment[0] || '')}` : ''}`}
        right={<Switch value={segmentBy} onChange={setSegmentBy} label="Count or value" options={[['count', 'Count'], ['value', 'Value']]} />}>
        {segmentItems.length
          ? <VBar items={segmentItems} color={NAVY} money={segmentBy === 'value'} marks={markSegment} aria="Projects per segment" />
          : none('No projects to show.')}
      </Card>
    </div>
  );
}
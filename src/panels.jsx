// The blocks of the Charts tab: Monthly Manager Performance (line chart), PO Expiry months, Segment bars, Procurement Status pie.
import { useEffect, useMemo, useRef, useState } from 'react';
import { titleCase, tidyStatus, plain, statusColor, inr, shortInr } from './util';
import * as kit from './chartkit';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SKIP_STATUSES = ['completed', 'order cancelled'];
// One slice for EVERY segment. The server counts all matching projects; if it is an old server, the loaded rows are counted instead.
function segmentItems(data, column) {
  const found = new Map();
  const add = (raw, n) => {
    const name = String(raw ?? '').replace(/\s+/g, ' ').trim() || 'Not set';
    const hit = found.get(name.toLowerCase());
    if (hit) hit.value += n; else found.set(name.toLowerCase(), { label: name, value: n });
  };
  if (Array.isArray(data.segmentCounts)) data.segmentCounts.forEach((s) => add(s.segment, Number(s.n) || 0));
  else data.rows.forEach((r) => add(r[column], 1));
  return [...found.values()].filter((i) => i.value > 0).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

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
  return (
    <section className="panel panel-months">
      <h3 className="month-head">
        <span>PO Expiry in</span>
        <select id="expiry-year" aria-label="Year of PO expiry" value={year} onChange={(e) => setWanted(e.target.value)}>
          {years.length ? years.map((y) => <option key={y}>{y}</option>) : <option value="">No data</option>}
        </select>
      </h3>
      <p className="chart-for">Completed and cancelled projects are not counted.</p>
      <div id="month-list" className="month-list">
        {MONTHS.map((name, i) => {
          const past = Number(year) < now.getFullYear() || (year === thisYear && i < now.getMonth());
          const cls = 'month-cell' + (counts[i] ? ' has' : '') + (counts[i] && past ? ' past' : '') + (year === thisYear && i === now.getMonth() ? ' current' : '');
          return (
            <div key={name} className={cls} style={{ '--fill': counts[i] / most }} title={`${name}: ${counts[i]} PO${counts[i] === 1 ? '' : 's'} expiring`}>
              <span className="month-name">{name.slice(0, 3)}</span>
              <span className="month-count">{counts[i]}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Monthly Manager Performance: projects and Order Amt. per month, for one year and one Project Manager (or all).
// ---------------------------------------------------------------------------------------------
const NAVY = '#1e3a8a';
const ORANGE = '#ea580c';

// [{ manager, y, m, n, value }] = the projects of each manager in each month (month of the Order Date).
// The server counts all matching projects; if it is an old server, the loaded rows are counted instead.
function monthlyItems(data, settings) {
  if (Array.isArray(data.monthlyCounts)) {
    return data.monthlyCounts.map((c) => { const [y, m] = String(c.ym).split('-').map(Number); return { manager: c.manager, y, m, n: c.n, value: c.value }; });
  }
  const dateColumn = settings.monthlyDateColumn || 'Order Date';
  const found = new Map();
  data.rows.forEach((r) => {
    const d = String(r[dateColumn] || '').match(/^(\d{4})-(\d{2})/);
    if (!d) return;
    const manager = String(r[settings.columns.incharge] ?? '').replace(/\s+/g, ' ').trim() || 'Not set';
    const key = manager.toLowerCase() + '|' + d[1] + d[2];
    const hit = found.get(key) || { manager, y: Number(d[1]), m: Number(d[2]), n: 0, value: 0 };
    hit.n += 1;
    hit.value += Number(r[settings.totalColumn]) || 0;
    found.set(key, hit);
  });
  return [...found.values()];
}

// Chart.js canvas: "line" = two lines, "combo" = Project Value as bars + No. of Projects as a line.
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
        labels: MONTHS.map((m) => m.slice(0, 3)),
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
              title: (items) => `${MONTHS[items[0].dataIndex]} ${items[0].chart.$year}`,
              label: (it) => (it.dataset.yAxisID === 'y1' ? ` Projects: ${it.parsed.y}` : ` Project Value: \u20b9 ${inr(it.parsed.y)}`),
            },
          },
        },
        scales: {
          x: { grid: { display: false }, border: { color: '#cbd5e1' } },
          y: { beginAtZero: true, position: 'left', grid: { color: '#e2e8f0' }, border: { display: false }, ticks: { maxTicksLimit: 6, callback: (v) => '\u20b9 ' + shortInr(v) } },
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

  return <canvas ref={canvas} role="img" aria-label="Projects and project value per month" />;
}

function MonthlyPerformance({ settings, data }) {
  const [wantedYear, setWantedYear] = useState(null);
  const [wantedManager, setWantedManager] = useState(''); // '' = all managers
  const [mode, setMode] = useState('line');
  const items = useMemo(() => monthlyItems(data, settings), [data, settings]);
  const now = new Date();

  const years = useMemo(() => [...new Set(items.map((i) => i.y))].sort((a, b) => b - a), [items]);
  // [[lowercase name, shown name]] sorted by name
  const managers = useMemo(() => {
    const seen = new Map();
    items.forEach((i) => { if (!seen.has(i.manager.toLowerCase())) seen.set(i.manager.toLowerCase(), i.manager); });
    return [...seen].sort((a, b) => a[1].localeCompare(b[1]));
  }, [items]);
  const year = years.includes(wantedYear) ? wantedYear : years.includes(now.getFullYear()) ? now.getFullYear() : years[0] ?? now.getFullYear();
  const manager = managers.some(([key]) => key === wantedManager) ? wantedManager : '';
  const managerName = manager ? titleCase(managers.find(([key]) => key === manager)[1]) : 'All managers';

  const n = Array(12).fill(0);
  const value = Array(12).fill(0);
  items.forEach((i) => {
    if (i.y !== year || (manager && i.manager.toLowerCase() !== manager)) return;
    n[i.m - 1] += i.n;
    value[i.m - 1] += i.value;
  });
  const totalN = n.reduce((s, x) => s + x, 0);
  const totalValue = value.reduce((s, x) => s + x, 0);
  const monthsCounted = year === now.getFullYear() ? now.getMonth() + 1 : 12; // a running year is averaged over the months so far
  const peak = totalValue > 0 ? value.indexOf(Math.max(...value)) : -1;
  const rupee = (v) => '\u20b9 ' + shortInr(v);
  const dateLabel = settings.monthlyDateColumn || 'Order Date';

  return (
    <section className="panel panel-monthly">
      <div className="mm-top">
        <div className="mm-filters">
          <label className="mm-pick"><span>Year</span>
            <select id="mm-year" value={year} onChange={(e) => setWantedYear(Number(e.target.value))}>
              {years.length ? years.map((y) => <option key={y} value={y}>{y}</option>) : <option value={year}>{year}</option>}
            </select>
          </label>
          <label className="mm-pick"><span>Manager</span>
            <select id="mm-manager" value={manager} onChange={(e) => setWantedManager(e.target.value)}>
              <option value="">All managers</option>
              {managers.map(([key, name]) => <option key={key} value={key}>{titleCase(name)}</option>)}
            </select>
          </label>
        </div>
        <div className="mm-types" role="group" aria-label="Chart type">
          <button type="button" className={'mm-type' + (mode === 'line' ? ' on' : '')} aria-pressed={mode === 'line'} onClick={() => setMode('line')}>Line</button>
          <button type="button" className={'mm-type' + (mode === 'combo' ? ' on' : '')} aria-pressed={mode === 'combo'} onClick={() => setMode('combo')}>Combo</button>
        </div>
      </div>
      <div className="mm-title">
        <h3>Monthly Manager Performance</h3>
        <span className="mm-sub">{year} &middot; {managerName} &middot; by {dateLabel}</span>
      </div>
      <div className="mm-kpis">
        <div className="mm-kpi"><span>Total Projects</span><strong>{totalN}</strong><small>{(totalN / monthsCounted).toFixed(1)} avg / month</small></div>
        <div className="mm-kpi" title={'\u20b9 ' + inr(totalValue)}><span>Total Project Value</span><strong>{rupee(totalValue)}</strong><small>{rupee(totalValue / monthsCounted)} avg / month</small></div>
        <div className="mm-kpi"><span>Avg Value / Project</span><strong>{totalN ? rupee(totalValue / totalN) : '-'}</strong><small>Peak month: {peak >= 0 ? MONTHS[peak].slice(0, 3) : '-'}</small></div>
      </div>
      <div className="mm-chart">
        {kit.hasChartJs() && <MonthlyChart n={n} value={value} mode={mode} year={year} />}
        {totalN === 0 && <p className="mm-empty">No projects with an {dateLabel} in {year}{manager ? ' for ' + managerName : ''}.</p>}
      </div>
    </section>
  );
}

// Horizontal bars (Chart.js draws on a canvas; React only creates the canvas and passes new numbers to it).
// items = [{ label, n }]. Any number of bars: the box scrolls up and down when they do not fit.
const BAR_ROW = 30; // pixels per bar
function BarCanvas({ items, fill, picked, data }) {
  const canvas = useRef(null);
  const chart = useRef(null);
  const lastData = useRef(null);

  useEffect(() => {
    let alive = true;
    kit.setupChartJs(() => { if (alive && chart.current) chart.current.update('none'); });
    chart.current = new window.Chart(canvas.current, {
      type: 'bar',
      data: { labels: [], datasets: [{ data: [], borderRadius: 6, borderSkipped: false, maxBarThickness: 22 }] },
      options: {
        indexAxis: 'y', responsive: true, maintainAspectRatio: false, layout: { padding: { right: 64 } },
        interaction: { mode: 'index', axis: 'y', intersect: false },
        animation: kit.reduceMotion() ? false : { duration: 900, easing: 'easeOutCubic', delay: (c) => (c.type === 'data' && c.mode === 'default' ? c.dataIndex * kit.BAR_STAGGER : 0) },
        plugins: {
          legend: { display: false },
          tooltip: { ...kit.TOOLTIP, displayColors: false, callbacks: {
            label: (item) => { const n = item.parsed.x; const t = item.chart.$total; return `${n} project${n === 1 ? '' : 's'} (${t ? Math.round((n / t) * 100) : 0}%)`; },
          } },
        },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0, maxTicksLimit: 6 }, grid: { color: '#e2e8f0' }, border: { display: false, dash: [3, 4] } },
          y: { grid: { display: false }, border: { color: '#cbd5e1' }, ticks: { autoSkip: false } },
        },
      },
      plugins: [kit.barTracks, kit.barValueLabels],
    });
    return () => { alive = false; chart.current.destroy(); chart.current = null; };
  }, []);

  useEffect(() => {
    const c = chart.current;
    const fresh = lastData.current !== data; // new figures animate; moving the outline does not
    lastData.current = data;
    c.$total = items.reduce((s, x) => s + x.n, 0);
    c.data.labels = items.map((x) => titleCase(x.label));
    Object.assign(c.data.datasets[0], {
      data: items.map((x) => x.n), backgroundColor: fill, borderColor: '#0f172a',
      borderWidth: items.map((x) => (picked && x.label.toLowerCase() === picked.toLowerCase() ? 3 : 0)),
    });
    c.update(fresh && !kit.reduceMotion() ? undefined : 'none');
  });

  return (
    <div className="bar-scroll">
      <div style={{ height: items.length * BAR_ROW + 40, minHeight: '100%', position: 'relative' }}>
        <canvas ref={canvas} role="img" aria-label="Projects by segment bar chart" />
      </div>
    </div>
  );
}

// Plain bars, used only if Chart.js is not loaded.
function PlainBars({ items }) {
  const max = Math.max(1, ...items.map((c) => c.n));
  return (
    <div className="bar-scroll">
      {items.map((c) => (
        <div className="bar-row" key={c.label}>
          <span className="bar-label">{titleCase(c.label)}</span>
          <span className="bar-track"><span className="bar" style={{ width: Math.max(2, (c.n / max) * 100) + '%', background: '#1e3a8a' }} /></span>
          <span className="bar-num">{c.n}</span>
        </div>
      ))}
    </div>
  );
}

const pct = (v, total) => { const x = (v / total) * 100; return x > 0 && x < 1 ? '<1%' : Math.round(x) + '%'; };

// items = [{ label, value }], colors = one colour per item, onPick(label) = click a slice (or its legend line).
function Pie({ items, colors, picked, onPick }) {
  const canvas = useRef(null);
  const chart = useRef(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const total = items.reduce((s, i) => s + i.value, 0);
  const useCanvas = kit.hasChartJs();

  useEffect(() => {
    if (!useCanvas) return undefined;
    let alive = true;
    kit.setupChartJs(() => { if (alive && chart.current) chart.current.update('none'); });
    chart.current = new window.Chart(canvas.current, {
      type: 'pie',
      data: { labels: items.map((i) => i.label), datasets: [{ data: items.map((i) => i.value), backgroundColor: colors, borderColor: '#ffffff', borderWidth: 3, hoverOffset: 10 }] },
      options: {
        responsive: true, maintainAspectRatio: false, layout: { padding: 14 },
        animation: kit.reduceMotion() ? false : { duration: 1000, easing: 'easeOutCubic', animateRotate: true, animateScale: true },
        onHover: (e, els) => { if (e.native) e.native.target.style.cursor = els.length && pickRef.current ? 'pointer' : 'default'; },
        onClick: (e, els) => { if (els.length && pickRef.current) pickRef.current(items[els[0].index].label); },
        plugins: { legend: { display: false }, tooltip: { ...kit.TOOLTIP, callbacks: {
          label: (it) => ` ${titleCase(it.label)}: ${it.parsed} (${pct(it.parsed, total)})`,
          footer: () => (pickRef.current ? 'Click to filter by this status' : ''),
        } } },
      },
      plugins: [kit.pieShadow, kit.pieLabels],
    });
    return () => { alive = false; chart.current.destroy(); chart.current = null; };
  }, [items]);

  // The selected project's status slice is pulled out a little.
  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    c.data.datasets[0].offset = items.map((i) => (picked && i.label.toLowerCase() === picked.toLowerCase() ? 14 : 0));
    c.update('none');
  }, [items, picked]);

  // Pointing at a legend line highlights that slice.
  const point = (i) => {
    const c = chart.current;
    if (!c) return;
    const active = i === null ? [] : [{ datasetIndex: 0, index: i }];
    const arc = i === null ? { x: 0, y: 0 } : c.getDatasetMeta(0).data[i];
    c.setActiveElements(active);
    c.tooltip.setActiveElements(active, { x: arc.x, y: arc.y });
    c.update('none');
  };

  let start = 0;
  const gradient = items.map((item, i) => { const from = start; start += (item.value / total) * 100; return `${colors[i]} ${from}% ${start}%`; }).join(', ');
  return (
    <div id="pie-chart" className={'pie' + (useCanvas ? ' has-canvas pie-side' : '')}>
      {useCanvas
        ? <div className="pie-canvas"><canvas ref={canvas} role="img" aria-label="Procurement status pie chart" /></div>
        : <div className="pie-plain" role="img" aria-label="Procurement status pie chart" style={{ background: `conic-gradient(${gradient})` }} />}
      <ul className="pie-legend">
        {items.map((item, i) => (
          <li key={item.label} style={onPick ? { cursor: 'pointer' } : undefined} title={`${titleCase(item.label)}: ${item.value} (${pct(item.value, total)})`}
            onClick={() => onPick && onPick(item.label)} onMouseEnter={() => point(i)} onMouseLeave={() => point(null)}>
            <span className="pie-swatch" style={{ background: colors[i] }} />
            <span className="pie-name">{titleCase(item.label)}</span>
            <span className="pie-count">{item.value}</span>
            <span className="pie-pct">{pct(item.value, total)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Panel order matters for style.css: 1st = PO Expiry, 2nd = Segment bars, 3rd = Status pie, 4th = Monthly Manager Performance.
// (Each panel also has its own class, which decides where it sits in the Charts grid.)
export default function Panels({ settings, data, selected, chosen, options, onPickStatus }) {
  const segmentColumn = ((settings.listColumns || []).find((c) => plain(c.column) === 'segment') || {}).column || 'Segment';

  // Procurement Status -> pie slices (statuses with no project are left out).
  const statusItems = useMemo(() => {
    const found = {};
    (data.statusCounts || []).forEach((c) => { found[String(c.status).toLowerCase()] = c.n; });
    return (settings.statusBars || []).map((s) => ({ label: s, value: found[s.toLowerCase()] || 0 })).filter((i) => i.value > 0).sort((a, b) => b.value - a.value);
  }, [data, settings]);
  const statusColors = useMemo(() => statusItems.map((i) => statusColor(i.label)), [statusItems]);

  // Segment -> bars (one bar for EVERY segment, biggest first).
  const barItems = useMemo(() => segmentItems(data, segmentColumn).map((i) => ({ label: i.label, n: i.value })), [data, segmentColumn]);

  const pickedStatus = selected ? tidyStatus(selected[settings.statusColumn]) : null;
  const pickedSegment = selected ? (String(selected[segmentColumn] ?? '').replace(/\s+/g, ' ').trim() || 'Not set') : null;
  const barTotal = barItems.reduce((s, i) => s + i.n, 0);

  // Click a slice to filter by that status; click it again to remove the filter.
  const pick = (name) => {
    const real = (options.procStatus || []).find((o) => o.toLowerCase() === name.toLowerCase());
    if (real) onPickStatus(chosen.length === 1 && chosen[0] === real ? [] : [real]);
  };
  const Bars = kit.hasChartJs() ? BarCanvas : PlainBars;
  return (
    <div className="panels">
      <Months settings={settings} rows={data.rows} />
      <section className="panel panel-segment">
        <h3>Projects by Segment</h3>
        <p className="chart-for">
          {barItems.length ? `${barTotal} project${barTotal === 1 ? '' : 's'} in ${barItems.length} segment${barItems.length === 1 ? '' : 's'}` : 'No projects to show.'}
          {selected ? ` | Selected project ${selected[settings.columns.acaRef]} is in ${titleCase(pickedSegment)} (outlined)` : ''}
        </p>
        {barItems.length > 0 && <Bars items={barItems} fill={kit.segmentFill} picked={pickedSegment} data={data} />}
      </section>
      <section className="panel panel-status">
        <h3>Procurement Status</h3>
        <p id="chart-for" className="chart-for">
          {selected ? `Selected project ${selected[settings.columns.acaRef]}: ${titleCase(pickedStatus)} (pulled out)` : `${data.count} project${data.count === 1 ? '' : 's'} selected. Click a slice to filter.`}
        </p>
        {statusItems.length > 0 ? <Pie items={statusItems} colors={statusColors} picked={pickedStatus} onPick={pick} /> : <p className="chart-for">No projects to show.</p>}
      </section>
      <MonthlyPerformance settings={settings} data={data} />
    </div>
  );
}

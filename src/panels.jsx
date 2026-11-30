// The three blocks under the table: PO Expiry months, Procurement Status bars, Pie chart.
import { useEffect, useMemo, useRef, useState } from 'react';
import { titleCase, tidyStatus, plain, statusColor } from './util';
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
    <section className="panel">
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

// Panel order matters: style.css puts the 2nd block in the wide spot (Segment bars) and the 3rd in the narrow spot (Status pie).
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
      <section className="panel">
        <h3>Projects by Segment</h3>
        <p className="chart-for">
          {barItems.length ? `${barTotal} project${barTotal === 1 ? '' : 's'} in ${barItems.length} segment${barItems.length === 1 ? '' : 's'}` : 'No projects to show.'}
          {selected ? ` | Selected project ${selected[settings.columns.acaRef]} is in ${titleCase(pickedSegment)} (outlined)` : ''}
        </p>
        {barItems.length > 0 && <Bars items={barItems} fill={kit.segmentFill} picked={pickedSegment} data={data} />}
      </section>
      <section className="panel">
        <h3>Procurement Status</h3>
        <p id="chart-for" className="chart-for">
          {selected ? `Selected project ${selected[settings.columns.acaRef]}: ${titleCase(pickedStatus)} (pulled out)` : `${data.count} project${data.count === 1 ? '' : 's'} selected. Click a slice to filter.`}
        </p>
        {statusItems.length > 0 ? <Pie items={statusItems} colors={statusColors} picked={pickedStatus} onPick={pick} /> : <p className="chart-for">No projects to show.</p>}
      </section>
    </div>
  );
}
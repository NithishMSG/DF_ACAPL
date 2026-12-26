// The Projects tab: loads the data and joins together filters, summary cards, table, details and charts.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { postJSON, jsonPost, formatValue, inr, shortInr, plain } from './util';
import { downloadExcel } from './download';
import Filters, { FILTERS, filterText, filterLabels } from './filters';
import Table from './table';
import Details, { DownloadIcon } from './details';
import Panels from './panels';

const emptyFilters = (settings) => ({
  acaRef: [], year: [], incharge: [], customer: [], procStatus: [], segment: [], expiryFrom: '', expiryTo: '',
  amountColumn: (settings.listColumns.find((c) => c.type === 'money') || {}).column || '', amountMin: '', amountMax: '',
});
const NO_WORDS = [];
const MIN_TABLE = 220; // the smallest table height (px) before the page is allowed to scroll
const NOTHING = { rows: [], count: 0, totals: {}, statusCounts: [] };

// Ticking EVERY option is the same as ticking none, so an empty list is sent.
function toRequest(filters, options) {
  const body = { ...filters };
  FILTERS.forEach(({ key }) => {
    if (options[key] && options[key].length && filters[key].length === options[key].length) body[key] = [];
  });
  return body;
}

function useProjects(settings, dataVersion) {
  const [filters, setFilters] = useState(() => emptyFilters(settings));
  const [options, setOptions] = useState({});
  const [data, setData] = useState(NOTHING);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [settled, setSettled] = useState(null); // the request that produced the data on screen
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const first = useRef(true);

  useEffect(() => {
    let stale = false; // true once a newer request has started
    const wait = first.current ? 0 : 300; // lets you tick several boxes quickly
    first.current = false;
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const body = toRequest(filters, optionsRef.current);
        const due = filterLabels(settings).expiry;
        const wrong = body.expiryFrom && body.expiryTo && body.expiryFrom > body.expiryTo ? `${due} "from" is after "to". Please correct the dates.`
          : body.amountMin !== '' && body.amountMax !== '' && Number(body.amountMin) > Number(body.amountMax) ? 'Amount "From" is bigger than "To". Please correct the amounts.' : '';
        if (wrong) { setData({ ...NOTHING }); setError(wrong); setLoading(false); return; }
        // If a ticked value turns out to be impossible, the data answer is thrown away below and asked for again, exactly as before.
        // ONE request (v39): the dropdown lists and the table rows come together (2 MySQL questions instead of 12).
        const { options: fresh, ...result } = await postJSON('/api/page', body);
        if (stale) return;
        setOptions(fresh);
        // Drop any ticked value that is no longer possible; this starts one more round.
        const pruned = {};
        FILTERS.forEach(({ key }) => {
          const kept = filters[key].filter((v) => fresh[key].includes(v));
          if (kept.length !== filters[key].length) pruned[key] = kept;
        });
        if (Object.keys(pruned).length) { setFilters((f) => ({ ...f, ...pruned })); return; }
        setData(result); setSettled(body); setError(''); setLoading(false);
      } catch (err) {
        if (!stale) { setError('Could not load data: ' + err.message); setLoading(false); }
      }
    }, wait);
    return () => { stale = true; clearTimeout(timer); };
  }, [filters, dataVersion]);

  const update = useCallback((patch) => setFilters((f) => ({ ...f, ...patch })), []);
  const reset = useCallback(() => setFilters(emptyFilters(settings)), [settings]);
  const request = () => toRequest(filters, optionsRef.current);
  return { filters, options, data, loading, error, settled, update, reset, request };
}

// One chip for every filter that is switched on; the x switches just that one off.
function activeChips(settings, filters, options) {
  const chips = [];
  const titles = filterLabels(settings);
  FILTERS.forEach(({ key }) => {
    const v = filters[key];
    if (!v.length || v.length === (options[key] || []).length) return;
    chips.push({ id: key, text: `${titles[key]}: ${v.length === 1 ? filterText(key, v[0]) : v.length + ' selected'}`, off: { [key]: [] } });
  });
  const { amountMin: lo, amountMax: hi, expiryFrom: a, expiryTo: b } = filters;
  if (lo !== '' || hi !== '') {
    const col = settings.listColumns.find((c) => c.column === filters.amountColumn);
    chips.push({ id: 'amount', text: `${col ? col.label : 'Amount'}: ${lo !== '' ? '₹' + inr(lo) : 'any'} to ${hi !== '' ? '₹' + inr(hi) : 'any'}`, off: { amountMin: '', amountMax: '' } });
  }
  if (a || b) chips.push({ id: 'expiry', text: `${titles.expiry}: ${a ? formatValue(a) : 'any'} to ${b ? formatValue(b) : 'any'}`, off: { expiryFrom: '', expiryTo: '' } });
  return chips;
}

// Small line icons for the summary bar.
const KPI_ICONS = {
  projects: ['M3.5 7.5h6l2 2h9v10h-17z', 'M3.5 7.5v-3h6l2 2h7v3'],
  value: ['M6 3h12', 'M6 8h12', 'm6 13 8.5 8', 'M6 13h3', 'M9 13c6.667 0 6.667-10 0-10'],
  billed: ['M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z', 'm8 12.3 2.7 2.7 5.3-5.6'],
  unbilled: ['M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0z', 'M12 7.5V12l3.2 2'],
};

function Kpi({ kind, name, amount, share, title }) {
  return (
    <div className={'kpi ' + kind} title={title}>
      <span className="kpi-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">{KPI_ICONS[kind].map((d) => <path key={d} d={d} />)}</svg>
      </span>
      <div className="kpi-text">
        <span className="kpi-name">{name}</span>
        <span className="kpi-line">
          <strong>{amount}</strong>
          {share !== null && <small title="Share of the total value">{share}%</small>}
        </span>
      </div>
    </div>
  );
}

function Summary({ settings, count, totals }) {
  const money = settings.listColumns.filter((c) => c.type === 'money');
  const value = totals[settings.totalColumn] || 0;
  return (
    <div className="kpis">
      <Kpi kind="projects" name="Projects" amount={count} share={null} />
      {money.map((c) => {
        const n = totals[c.column] || 0;
        const total = c.column === settings.totalColumn;
        const kind = total ? 'value' : plain(c.column).includes('unbilled') ? 'unbilled' : 'billed';
        return <Kpi key={c.column} kind={kind} name={c.label} amount={'\u20b9 ' + shortInr(n)} share={!total && value > 0 ? Math.round((n / value) * 100) : null} title={'\u20b9 ' + inr(n)} />;
      })}
    </div>
  );
}

function SearchRow({ search, onSearch }) {
  return (
    <div className="search-row">
      <input id="table-search" className="table-search" type="search" placeholder="Search in the table..." autoComplete="off" maxLength={100} aria-label="Search the text of the table below"
        title="Type any word or number to show only the matching rows. Several words must all match." value={search} onChange={(e) => onSearch(e.target.value)} />
    </div>
  );
}

// view = 'projects' (filters + table + details) or 'charts' (filters + the three charts). Both share the same filters and data.
export default function ProjectsView({ settings, active, view, dataVersion, onEdit, canEdit }) {
  const { filters, options, data, loading, error, settled, update, reset, request } = useProjects(settings, dataVersion);

  // v39: the Segment and monthly chart numbers are asked for only while the Charts tab is open (the Projects tab does not need them).
  // `for` = the request they belong to; if the filters change while the Charts tab is open they are asked for again.
  const [charts, setCharts] = useState({ for: null });
  useEffect(() => {
    if (!settled || charts.for === settled) return undefined;
    let stale = false;
    // On the Charts tab: ask now. On the Projects tab: ask only after 1.5 seconds without a filter change, so the Charts tab opens
    // at once when you go there, and a quick series of filter changes never waits for chart numbers.
    const timer = setTimeout(() => {
      postJSON('/api/charts', settled)
        .then((d) => { if (!stale) setCharts({ for: settled, ...d }); })
        .catch(() => { if (!stale) setCharts({ for: settled }); }); // if it fails the charts count the loaded rows instead
    }, view === 'charts' ? 0 : 1500);
    return () => { stale = true; clearTimeout(timer); };
  }, [view, settled]);
  const chartData = useMemo(() => (charts.for === null ? null : { ...data, segmentCounts: charts.segmentCounts, monthlyCounts: charts.monthlyCounts }), [data, charts]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(null);
  const [downloadError, setDownloadError] = useState('');

  // FIT TO ONE SCREEN: the table box (and the details box beside it, which uses the same height) gets exactly the height that
  // is left in the window: below the header, tabs, summary bar and search box, and above the status line with the Download button.
  // style.css only has an estimate of that space, which could be a few pixels too big and make the whole page scroll.
  const mainRef = useRef(null);
  useLayoutEffect(() => {
    const main = mainRef.current;
    if (!main || view !== 'projects') return undefined;
    const fit = () => {
      const layout = main.querySelector('.layout');
      if (!layout) return;
      const foot = main.querySelector('.status-row');
      const footH = foot ? foot.offsetHeight + (parseFloat(getComputedStyle(foot).marginTop) || 0) : 0;
      const pad = parseFloat(getComputedStyle(main).paddingBottom) || 0;
      const top = layout.getBoundingClientRect().top + window.scrollY;
      const room = Math.floor(window.innerHeight - top - footH - pad - 2);
      main.style.setProperty('--table-h', Math.max(MIN_TABLE, room) + 'px');
    };
    fit();
    const watch = new ResizeObserver(fit); // the search box, the status line or the summary bar change height
    watch.observe(main);
    window.addEventListener('resize', fit);
    return () => { watch.disconnect(); window.removeEventListener('resize', fit); main.style.removeProperty('--table-h'); };
  }, [view]);

  // New figures (or a changed filter) close the details box.
  useEffect(() => { setSelected(null); setDownloadError(''); }, [data, filters]);

  // The search box keeps only the rows containing EVERY typed word; cards and Total follow the rows shown.
  const typed = useMemo(() => search.toLowerCase().split(/\s+/).filter(Boolean), [search]);
  const words = view === 'projects' ? typed : NO_WORDS; // the search only belongs to the table, not to the charts
  const rows = useMemo(() => {
    if (!words.length) return data.rows;
    return data.rows.filter((row) => {
      const text = settings.listColumns.map((c) => (row[c.column] == null ? '' : formatValue(row[c.column], c.type) + ' ' + row[c.column])).join(' | ').toLowerCase();
      return words.every((w) => text.includes(w));
    });
  }, [data, words, settings]);
  const totals = useMemo(() => {
    if (!words.length) return data.totals || {};
    const out = {};
    settings.listColumns.filter((c) => c.type === 'money').forEach((c) => { out[c.column] = rows.reduce((s, r) => s + (Number(r[c.column]) || 0), 0); });
    return out;
  }, [rows, data, words, settings]);
  const count = words.length ? rows.length : data.count;

  let status;
  if (error) status = error;
  else if (downloadError) status = downloadError;
  else if (loading) status = 'Loading...';
  else if (words.length) {
    const more = data.count > data.rows.length ? ` Only the first ${data.rows.length} of ${data.count} loaded projects were searched; use the filters to narrow down.` : '';
    status = (rows.length ? `Search: ${rows.length} of ${data.rows.length} project${data.rows.length === 1 ? '' : 's'} match. The Total is for these rows.` : `No project contains "${search.trim()}".`) + more;
  } else if (!data.rows.length) status = 'No projects match these filters.';
  else if (data.count > data.rows.length) status = `Showing the first ${data.rows.length} of ${data.count} projects (the Total covers all ${data.count}). Use the filters to narrow down.`;
  else status = `Showing ${data.count} project${data.count === 1 ? '' : 's'}. Click a row to see its details.`;

  const chips = activeChips(settings, filters, options);
  const resetAll = () => { setSearch(''); reset(); };

  return (
    <div className={'page' + (active ? '' : ' hidden')}>
      <Filters settings={settings} filters={filters} options={options} update={update} reset={resetAll} />
      <main ref={mainRef} className={(chips.length ? 'has-chips ' : '') + 'view-' + view}>
        <Summary settings={settings} count={count} totals={totals} />
        {view === 'projects' && <SearchRow search={search} onSearch={setSearch} />}
        {chips.length > 0 && (
          <div className="chips" aria-label="Active filters">
            {chips.map((c) => (
              <button type="button" className="chip" key={c.id} onClick={() => update(c.off)} title="Remove this filter">{c.text}<span aria-hidden="true">&times;</span></button>
            ))}
            <button type="button" className="chip-clear" onClick={resetAll}>Clear all</button>
          </div>
        )}
        {view === 'projects' && (
          <>
            <div className={'layout' + (selected ? '' : ' no-details')}>
              <Table settings={settings} rows={rows} totals={totals} words={words} loading={loading} selected={selected} onSelect={setSelected} />
              {selected && <Details settings={settings} row={selected} onClose={() => setSelected(null)} onEdit={onEdit} canEdit={canEdit} />}
            </div>
            <div className="status-row">
              <p id="status" role="status" className={error || downloadError ? 'error' : ''}>{status}</p>
              <button id="table-download" className="btn" type="button" title="Download the table (Excel)" aria-label="Download the table (Excel)"
                onClick={(e) => downloadExcel('/api/export/table', jsonPost(request()), 'Adarsha_Projects.xlsx', e.currentTarget, setDownloadError)}>
                <DownloadIcon />
              </button>
            </div>
          </>
        )}
        {view === 'charts' && (
          <>
            {error && <p id="status" role="status" className="error">{error}</p>}
            {chartData ? <Panels settings={settings} data={chartData} selected={selected} filters={filters} options={options} update={update} onEdit={onEdit} canEdit={canEdit} />
              : <p className="cx-empty" role="status">Loading the charts...</p>}
          </>
        )}
      </main>
    </div>
  );
}
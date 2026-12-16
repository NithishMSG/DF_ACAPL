// The filter column on the left: five tick-box dropdowns, the Amount filter, the Due Date range and Reset.
// (Rebuilt from the old app.js dropdown code; the class names are the ones style.css already styles.)
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { formatValue, titleCase } from './util';

// The five dropdowns. "allText" is shown when nothing (or everything) is ticked.
export const FILTERS = [
  { key: 'acaRef', allText: 'All' },
  { key: 'year', allText: 'All' },
  { key: 'incharge', allText: 'All' },
  { key: 'customer', allText: 'All' },
  { key: 'segment', allText: 'All' },
  { key: 'procStatus', allText: 'All' },
];

// The Filters column can be hidden (the button in its heading); the choice is remembered in this browser.
const COLLAPSE_KEY = 'acapl_filters_collapsed';
// The same effect as the PO Expiry month click: the old content slides out quickly, the new one slides in softly.
const OUT_MS = 180; // the boxes slide out before the column closes
const SLIDE_MS = 340; // the column and the boxes slide into place
const SLIDE_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
function readCollapsed() {
  try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch (err) { return false; }
}

// How many filters are switched on (same rule as the chips: ticking EVERY option counts as off).
function countActive(filters, options) {
  let n = FILTERS.filter(({ key }) => filters[key].length && filters[key].length !== (options[key] || []).length).length;
  if (filters.amountMin !== '' || filters.amountMax !== '') n += 1;
  if (filters.expiryFrom || filters.expiryTo) n += 1;
  return n;
}

// The text of one option: names and statuses in Title Case, everything else as it is.
export function filterText(key, value) {
  const text = formatValue(value);
  return ['incharge', 'customer', 'procStatus'].includes(key) ? titleCase(text) : text;
}

// The heading of each filter, taken from config.js so a renamed column is renamed here too.
export function filterLabels(settings) {
  const c = settings.columns || {};
  return {
    acaRef: c.acaRef || 'ACA Ref No',
    year: 'Year',
    incharge: c.incharge || 'Incharge',
    customer: c.customer || 'Customer',
    segment: c.segment || 'Segment',
    procStatus: settings.statusColumn || 'Procurement Status',
    expiry: c.expiry || 'PO Expiry Date',
  };
}

// One tick-box dropdown with Search, Select all, Clear and Done.
function MultiSelect({ filter, label, ticked, available, onChange }) {
  const [open, setOpen] = useState(false);
  const [term, setTerm] = useState('');
  const root = useRef(null);
  const button = useRef(null);
  const search = useRef(null);
  const allBox = useRef(null);

  const chosen = new Set(ticked);
  const shown = available.filter((v) => filterText(filter.key, v).toLowerCase().includes(term.trim().toLowerCase()) || formatValue(v).toLowerCase().includes(term.trim().toLowerCase()));
  const tickedShown = shown.filter((v) => chosen.has(v)).length;
  const allTicked = shown.length > 0 && tickedShown === shown.length;

  useEffect(() => { if (allBox.current) allBox.current.indeterminate = tickedShown > 0 && tickedShown < shown.length; });
  useEffect(() => { if (open && search.current) search.current.focus(); }, [open]);
  // Clicking anywhere else closes the list.
  useEffect(() => {
    if (!open) return undefined;
    const away = (e) => { if (root.current && !root.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);

  const close = () => { setOpen(false); setTerm(''); };
  const commit = (set) => onChange(available.filter((v) => set.has(v))); // keep the list order

  const text = ticked.length === 0 || ticked.length === available.length ? filter.allText
    : ticked.length === 1 ? filterText(filter.key, ticked[0]) : `${ticked.length} selected`;

  const buttonKeys = (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (!open) setOpen(true); else if (search.current) search.current.focus();
  };
  // Down/Up move through Search, Select all, every option, Clear and Done; Enter ticks; Escape closes.
  const panelKeys = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); if (button.current) button.current.focus(); return; }
    const items = [...root.current.querySelectorAll('.ms-search, .ms-all-box, .ms-list input[type="checkbox"], .ms-foot button')];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = items[Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
    } else if (e.key === 'Enter' && document.activeElement.type === 'checkbox') {
      e.preventDefault();
      document.activeElement.click();
    }
  };

  return (
    <div className="filter">
      <span className="filter-label" id={filter.key + '-label'}>{label}</span>
      <div className="ms" id={filter.key} ref={root}>
        <button type="button" className="ms-button" ref={button} aria-haspopup="true" aria-expanded={open} aria-labelledby={filter.key + '-label'}
          onClick={() => (open ? close() : setOpen(true))} onKeyDown={buttonKeys}>
          <span className="ms-text">{text}</span><span aria-hidden="true">&#9662;</span>
        </button>
        {open && (
          <div className="ms-panel" onKeyDown={panelKeys}>
            <input type="search" className="ms-search" placeholder="Search..." ref={search} value={term} onChange={(e) => setTerm(e.target.value)} />
            <label className="ms-row ms-all">
              <input type="checkbox" className="ms-all-box" ref={allBox} checked={allTicked}
                onChange={(e) => { const set = new Set(ticked); shown.forEach((v) => (e.target.checked ? set.add(v) : set.delete(v))); commit(set); }} />
              <span>Select all</span>
            </label>
            <div className="ms-list">
              {shown.map((v) => (
                <label className="ms-row" key={v}>
                  <input type="checkbox" value={v} checked={chosen.has(v)}
                    onChange={(e) => { const set = new Set(ticked); if (e.target.checked) set.add(v); else set.delete(v); commit(set); }} />
                  <span>{filterText(filter.key, v)}</span>
                </label>
              ))}
              {shown.length === 0 && <div className="ms-empty">No matching options</div>}
            </div>
            <div className="ms-foot">
              <button type="button" className="ms-clear" onClick={() => onChange([])}>Clear</button>
              <button type="button" className="ms-done" onClick={close}>Done</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Filters({ settings, filters, options, update, reset }) {
  const titles = filterLabels(settings);
  const money = (settings.listColumns || []).filter((c) => c.type === 'money');
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const active = countActive(filters, options);
  const aside = useRef(null);
  const slide = useRef(null); // the slide that is running now
  const leaving = useRef(false); // true while the boxes slide out: more clicks are ignored
  const boxes = () => [...aside.current.children].filter((el) => !el.classList.contains('filters-title'));
  // The page is laid out ONCE at its final size, then the finished picture is slid into place.
  // Only transform and clip-path move, so the table and charts are not redrawn on every frame.
  const slideColumn = () => {
    const next = !collapsed;
    const panel = aside.current;
    const main = panel.parentElement.querySelector(':scope > main');
    const still = !main || !panel.animate
      || window.matchMedia('(max-width: 800px), (prefers-reduced-motion: reduce)').matches;
    const from = still ? 0 : main.getBoundingClientRect().left; // where it is on screen now (even mid-slide)
    const fullWidth = slide.current ? slide.current.fullWidth : panel.offsetWidth;
    if (slide.current) slide.current.stop();
    flushSync(() => setCollapsed(next)); // the new layout is in place at once
    try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch (err) { /* not remembered, still works */ }
    if (still) return;

    // Showing: the boxes come in from the left while the column opens.
    if (!next) boxes().forEach((el) => el.animate([{ transform: 'translateX(-100%)', opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: SLIDE_MS, easing: SLIDE_EASE }));
    const move = from - main.getBoundingClientRect().left;
    const openWidth = next ? fullWidth : panel.offsetWidth;
    const barWidth = next ? panel.offsetWidth : openWidth - Math.abs(move);
    const extra = next ? openWidth - barWidth : 0;
    // Hiding: keep the panel drawn wide (without taking more room) while it slides away.
    if (next) { panel.style.width = openWidth + 'px'; panel.style.marginRight = -extra + 'px'; }
    const clip = (hidden) => `inset(0 ${Math.max(0, hidden)}px 0 0 round 12px)`;
    const timing = { duration: SLIDE_MS, easing: SLIDE_EASE, fill: 'forwards' };
    const moves = [
      main.animate([{ transform: `translateX(${move}px)` }, { transform: 'translateX(0)' }], timing),
      panel.animate([{ clipPath: clip(next ? extra - move : -move) }, { clipPath: clip(extra) }], timing),
    ];
    const stop = () => {
      moves.forEach((m) => m.cancel());
      panel.style.width = '';
      panel.style.marginRight = '';
      slide.current = null;
    };
    slide.current = { stop, fullWidth: openWidth };
    moves[0].onfinish = stop;
  };
  const toggle = () => {
    if (leaving.current) return;
    const panel = aside.current;
    if (collapsed || !panel.animate || window.matchMedia('(max-width: 800px), (prefers-reduced-motion: reduce)').matches) { slideColumn(); return; }
    // Hiding: first the boxes slide out to the left, then the column closes.
    if (slide.current) slide.current.stop();
    leaving.current = true;
    panel.style.clipPath = 'inset(0 round 12px)'; // nothing is drawn outside the panel while the boxes move
    const out = boxes().map((el) => el.animate([{ transform: 'translateX(0)', opacity: 1 }, { transform: 'translateX(-35%)', opacity: 0 }], { duration: OUT_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' }));
    out[0].onfinish = () => {
      leaving.current = false;
      panel.style.clipPath = '';
      slideColumn(); // the hidden style takes over before the slide-out is removed, so nothing flashes back
      out.forEach((m) => m.cancel());
    };
  };
  const toggleText = collapsed ? 'Show filters' : 'Hide filters';
  // While hidden, clicking anywhere on the thin bar (not only the small button) shows the filters again.
  const barClick = (e) => { if (collapsed && !e.target.closest('button')) toggle(); };
  // Hidden = only a thin bar is left; the boxes below stay mounted (just not shown), so nothing ticked or typed is lost.
  return (
    <aside ref={aside} className={'filters' + (collapsed ? ' collapsed' : '')} aria-label="Filters" onClick={barClick}>
      <h2 className="filters-title">
        <svg className="filter-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" /></svg>
        <span className="filters-name">Filters</span>
        {collapsed && active > 0 && <span className="filters-count" title={active + (active === 1 ? ' filter is on' : ' filters are on')}>{active}</span>}
        <button type="button" className="filters-toggle" aria-expanded={!collapsed} aria-label={toggleText} title={toggleText} onClick={toggle}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path className="rail" d="M5 4h4v16H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" /><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></svg>
        </button>
      </h2>
      {FILTERS.map((f) => (
        <MultiSelect key={f.key} filter={f} label={titles[f.key]} ticked={filters[f.key]} available={options[f.key] || []} onChange={(v) => update({ [f.key]: v })} />
      ))}
      <div className="filter">
        <label className="filter-label" htmlFor="amount-column">Amount (INR)</label>
        <select id="amount-column" className="filter-select" value={filters.amountColumn} onChange={(e) => update({ amountColumn: e.target.value })}>
          {money.map((c) => <option key={c.column} value={c.column}>{c.label}</option>)}
        </select>
        <div className="amount-row">
          <input id="amount-min" type="number" min="0" step="any" placeholder="From" aria-label="Amount from" value={filters.amountMin} onChange={(e) => update({ amountMin: e.target.value })} />
          <input id="amount-max" type="number" min="0" step="any" placeholder="To" aria-label="Amount to" value={filters.amountMax} onChange={(e) => update({ amountMax: e.target.value })} />
        </div>
      </div>
      <div className="filter">
        <span className="filter-label">{titles.expiry}</span>
        <div className="range">
          <input id="expiry-from" type="date" aria-label={titles.expiry + ' from'} value={filters.expiryFrom} onChange={(e) => update({ expiryFrom: e.target.value })} />
          <span>to</span>
          <input id="expiry-to" type="date" aria-label={titles.expiry + ' to'} value={filters.expiryTo} onChange={(e) => update({ expiryTo: e.target.value })} />
        </div>
      </div>
      <button id="reset" type="button" className="btn" onClick={reset}>Reset Filters</button>
    </aside>
  );
}
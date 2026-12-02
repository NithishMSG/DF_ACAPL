// The filter column on the left: five tick-box dropdowns, the Amount filter, the Due Date range and Reset.
// (Rebuilt from the old app.js dropdown code; the class names are the ones style.css already styles.)
import { useEffect, useRef, useState } from 'react';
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
  return (
    <aside className="filters" aria-label="Filters">
      <h2 className="filters-title">
        <svg className="filter-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h18l-7 8.5V19l-4 2v-8.5z" /></svg>
        <span>Filters</span>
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
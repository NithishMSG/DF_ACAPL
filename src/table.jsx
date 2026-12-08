// The projects table: sorting, search highlighting, keyboard moves, full-text pop-up and the Total row.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatValue, niceText, inr } from './util';

const MAX_CHARS = 13;
const FIRST_ROWS = 200; // v39: only the first rows are drawn at once; more are drawn while you scroll down (drawing thousands of rows in one go made the page slow)
const MORE_ROWS = 500;
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// The searched words are wrapped in <mark>. React adds everything as plain text, never as HTML.
function Marked({ text, words }) {
  const lower = text.toLowerCase();
  const spans = [];
  words.forEach((w) => { for (let i = lower.indexOf(w); i !== -1; i = lower.indexOf(w, i + w.length)) spans.push([i, i + w.length]); });
  if (!spans.length) return text;
  spans.sort((x, y) => x[0] - y[0]);
  const out = [];
  let pos = 0;
  spans.forEach(([s, e]) => {
    if (e <= pos) return;
    const from = Math.max(s, pos);
    if (from > pos) out.push(text.slice(pos, from));
    out.push(<mark key={from}>{text.slice(from, e)}</mark>);
    pos = e;
  });
  out.push(text.slice(pos));
  return out;
}

// Shows the whole text in a small box just under (or above) a cell.
function Bubble({ text, box }) {
  const ref = useRef(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    const { offsetWidth: w, offsetHeight: h } = ref.current;
    const below = box.bottom + 4;
    setAt({ left: Math.min(Math.max(8, box.left), window.innerWidth - w - 8), top: below + h > window.innerHeight ? box.top - h - 4 : below });
  }, [text, box]);
  // Drawn straight in <body>: inside the table box (which is animated) a fixed popup was shifted away from its cell.
  return createPortal(<div className="bubble" ref={ref} style={at}>{text}</div>, document.body);
}

const RupeeIcon = () => (
  <svg className="rupee-icon" viewBox="0 0 24 24" aria-hidden="true">
    {['M6 3h12', 'M6 8h12', 'm6 13 8.5 8', 'M6 13h3', 'M9 13c6.667 0 6.667-10 0-10'].map((d) => <path key={d} d={d} />)}
  </svg>
);

function sortRows(rows, sort, columns) {
  const col = sort.column && columns.find((c) => c.column === sort.column);
  if (!col) return rows;
  const dir = sort.dir === 'desc' ? -1 : 1;
  const empty = (v) => v === null || v === undefined || String(v).trim() === '';
  return rows.map((r, i) => ({ r, i })).sort((a, b) => {
    const x = a.r[col.column];
    const y = b.r[col.column];
    if (empty(x) || empty(y)) return empty(x) === empty(y) ? a.i - b.i : empty(x) ? 1 : -1;
    const d = col.type === 'money' ? Number(x) - Number(y) : collator.compare(String(x).trim(), String(y).trim());
    return d ? d * dir : a.i - b.i;
  }).map((o) => o.r);
}

export default function Table({ settings, rows, totals, words, loading, selected, onSelect }) {
  const columns = settings.listColumns;
  // The word "Total" sits in the cell just before the first money total; the Download button takes the first cell.
  const labelAt = columns.findIndex((c) => c.type === 'money') - 1;
  const [sort, setSort] = useState({ column: null, dir: 'asc' });
  const [bubble, setBubble] = useState(null);
  const [hoverTotal, setHoverTotal] = useState(null);
  const [pinned, setPinned] = useState(null);
  const sum = columns.reduce((t, c) => t + c.width, 0);
  const sorted = useMemo(() => sortRows(rows, sort, columns), [rows, sort, columns]);
  // How many rows are drawn so far. It starts again at FIRST_ROWS whenever the rows or the sorting change.
  const [grow, setGrow] = useState({ list: null, n: FIRST_ROWS });
  const drawn = grow.list === sorted ? grow.n : FIRST_ROWS;
  const drawMore = (n) => setGrow({ list: sorted, n: Math.min(sorted.length, drawn + n) });
  const onScroll = (e) => { // near the bottom of the drawn rows: draw some more
    const box = e.currentTarget;
    if (drawn < sorted.length && box.scrollTop + box.clientHeight > box.scrollHeight - 900) drawMore(MORE_ROWS);
  };

  const closeAll = () => { setBubble(null); setPinned(null); setHoverTotal(null); };
  useEffect(() => {
    const click = (e) => { if (!e.target.closest('td.long') && !e.target.closest('tfoot td.num')) closeAll(); };
    const esc = (e) => { if (e.key === 'Escape') closeAll(); };
    document.addEventListener('click', click);
    document.addEventListener('keydown', esc);
    document.addEventListener('scroll', closeAll, true);
    return () => { document.removeEventListener('click', click); document.removeEventListener('keydown', esc); document.removeEventListener('scroll', closeAll, true); };
  }, []);
  useEffect(closeAll, [rows]);

  const toggleSort = (column) => {
    closeAll();
    setSort((s) => (s.column !== column ? { column, dir: 'asc' } : s.dir === 'asc' ? { column, dir: 'desc' } : { column: null, dir: 'asc' }));
  };
  const rowKeys = (e, row) => {
    if (e.key === 'Enter') { onSelect(row); return; }
    const body = e.currentTarget.parentNode;
    // End, or Down on the last drawn row, while more rows are not drawn yet: draw them first, then move.
    if (drawn < sorted.length && (e.key === 'End' || (e.key === 'ArrowDown' && !e.currentTarget.nextElementSibling))) {
      e.preventDefault();
      const wasLast = e.currentTarget;
      drawMore(e.key === 'End' ? sorted.length : MORE_ROWS);
      setTimeout(() => { const to = e.key === 'End' ? body.lastElementChild : wasLast.nextElementSibling; if (to) { to.focus(); to.click(); } }, 0);
      return;
    }
    const target = { ArrowDown: e.currentTarget.nextElementSibling, ArrowUp: e.currentTarget.previousElementSibling, Home: body.firstElementChild, End: body.lastElementChild };
    if (!(e.key in target)) return;
    e.preventDefault();
    if (target[e.key]) { target[e.key].focus(); target[e.key].click(); }
  };

  const cell = (row, c) => {
    const full = niceText(settings, c.column, formatValue(row[c.column], c.type));
    const neverCut = c.type === 'money' || c.column === settings.columns.acaRef;
    const long = full.length > MAX_CHARS && !neverCut;
    const shown = long ? full.slice(0, MAX_CHARS) : full;
    const hidden = long && words.some((w) => full.toLowerCase().includes(w)) && !words.some((w) => shown.toLowerCase().includes(w));
    const show = (e) => {
      const td = e.currentTarget;
      if (long || td.scrollWidth > td.clientWidth + 1) { td.classList.add('long'); setBubble({ text: full, box: td.getBoundingClientRect() }); }
    };
    return (
      <td key={c.column} className={[c.type === 'money' ? 'num' : '', long ? 'long' : '', hidden ? 'hit-hidden' : ''].join(' ').trim() || undefined}
        onMouseEnter={full ? show : undefined} onMouseLeave={() => setBubble(null)} onClick={full ? show : undefined}>
        <Marked text={shown} words={words} />{long && '...'}
      </td>
    );
  };

  return (
    <section className={'table-wrap' + (loading ? ' is-loading' : '')} aria-busy={loading} onScroll={onScroll}>
      <table id="projects">
        <colgroup>{columns.map((c) => <col key={c.column} style={{ width: (c.width / sum) * 100 + '%' }} />)}</colgroup>
        <thead>
          <tr>
            {columns.map((c) => {
              const on = sort.column === c.column;
              return (
                <th key={c.column} className={'sortable' + (c.type === 'money' ? ' num' : '')} tabIndex={0}
                  aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                  title={!on ? c.label + ': click to sort A to Z' : sort.dir === 'asc' ? 'Sorted A to Z. Click to sort Z to A' : 'Sorted Z to A. Click to remove the sort'}
                  onClick={() => toggleSort(c.column)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSort(c.column); } }}>
                  <span className="th-in">
                    <span className="th-label">{c.label}</span>
                    <svg className="sort-icon" viewBox="0 0 10 14" aria-hidden="true"><polygon className="up" points="5,0 10,5.5 0,5.5" /><polygon className="down" points="5,14 10,8.5 0,8.5" /></svg>
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, drawn).map((row, i) => (
            <tr key={row[settings.columns.year] + '|' + row[settings.columns.acaRef] + '|' + i} tabIndex={0} className={row === selected ? 'selected' : undefined}
              onClick={() => onSelect(row)} onKeyDown={(e) => rowKeys(e, row)}>
              {columns.map((c) => cell(row, c))}
            </tr>
          ))}
        </tbody>
        {/* takes up the free space, so the Total row stays at the bottom of the box */}
        <tbody id="fill-body" aria-hidden="true"><tr><td colSpan={columns.length} /></tr></tbody>
        <tfoot>
          <tr>
            {columns.map((c, i) => {
              if (c.type !== 'money') {
                if (i === labelAt) return <td key={c.column} className="foot-total">Total</td>;
                return <td key={c.column} />;
              }
              const open = pinned ? pinned === c.column : hoverTotal === c.column;
              return (
                <td key={c.column} className={'num' + (open ? ' total-open' : '')} onMouseEnter={() => setHoverTotal(c.column)} onMouseLeave={() => setHoverTotal(null)}
                  onClick={() => { setHoverTotal(null); setPinned((p) => (p === c.column ? null : c.column)); }}>
                  <span className="total-val"><RupeeIcon /><span>{inr(totals[c.column])}</span></span>
                </td>
              );
            })}
          </tr>
        </tfoot>
      </table>
      {bubble && <Bubble {...bubble} />}
    </section>
  );
}
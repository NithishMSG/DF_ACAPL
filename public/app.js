// ---------- Page elements ----------
const el = {
  reset: document.getElementById('reset'),
  status: document.getElementById('status'),
  thead: document.querySelector('#projects thead'),
  tbody: document.querySelector('#projects tbody'),
  search: document.getElementById('table-search'),
  tfoot: document.querySelector('#projects tfoot'),
  colgroup: document.querySelector('#projects colgroup'),
  expiryFrom: document.getElementById('expiryFrom'),
  expiryTo: document.getElementById('expiryTo'),
  amountColumn: document.getElementById('amountColumn'),
  amountMin: document.getElementById('amountMin'),
  amountMax: document.getElementById('amountMax'),
  table: document.getElementById('projects'),
  chart: document.getElementById('status-chart'),
  chartFor: document.getElementById('chart-for'),
  expiryYear: document.getElementById('expiry-year'),
  monthList: document.getElementById('month-list'),
  pie: document.getElementById('pie-chart'),
  details: document.getElementById('details'),
  detailsTitle: document.getElementById('details-title'),
  detailsBody: document.getElementById('details-body'),
  detailsClose: document.getElementById('details-close'),
};

// The three filters. "allText" is shown when nothing (or everything) is ticked.
const FILTERS = [
  { key: 'acaRef', allText: 'All ACA Refs' },
  { key: 'year', allText: 'All Years' },
  { key: 'incharge', allText: 'All Incharges' },
  { key: 'customer', allText: 'All Customers' },
  { key: 'procStatus', allText: 'All Statuses' },
];
const MAX_CHARS = 13; // table cells show at most this many characters

const state = {};   // values ticked in each dropdown, e.g. state.year = ['2025-26']
const options = {}; // values available (from MySQL), by filter key
FILTERS.forEach(({ key }) => { state[key] = []; options[key] = []; });
const boxes = {};                                       // the dropdown pieces, by key
let settings = null;                                    // column info from the server
let refreshTicket = 0;                                  // used to ignore out-of-date answers
let timer = null;

// ---------- Helpers ----------
// Every request goes through here. Once Entry is unlocked, its secret code is sent too.
async function request(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (entry.token) headers['X-Entry-Token'] = entry.token;
  const response = await fetch(url, { ...options, headers });
  let data;
  try {
    data = await response.json();
  } catch (err) {
    // An old server.js answers with a web page instead of data.
    throw new Error('The server gave an unexpected answer. Make sure the newest server.js is in the DF_ACAPL folder, then restart it (taskkill /F /IM node.exe, then node server.js).');
  }
  if (!response.ok) {
    // The server says Entry is locked (for example after 30 minutes unused): ask for the password again.
    if (response.status === 401 && data.locked) entryShowLock('Entry was locked. Enter the password to continue.');
    const failure = new Error(data.error || 'Request failed');
    failure.retryAfter = data.retryAfter; // seconds to wait, when Entry is blocked
    throw failure;
  }
  return data;
}

async function getJSON(url) {
  return request(url);
}

async function postJSON(url, body) {
  return request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function setStatus(message, isError = false) {
  el.status.textContent = message;
  el.status.className = isError ? 'error' : '';
}

function formatValue(value, type) {
  if (value === null || value === undefined || value === '') return '';
  if (type === 'money' && !isNaN(Number(value))) {
    return Number(value).toLocaleString('en-IN'); // 1234567 -> 12,34,567
  }
  const text = String(value);
  const date = text.match(/^(\d{4})-(\d{2})-(\d{2})/); // 2026-03-30 -> 30-03-2026
  return date ? `${date[3]}-${date[2]}-${date[1]}` : text;
}

// ---------- Text case: one style everywhere ----------
// Names, statuses and field labels are shown in Title Case ("Tata Steel Limited", "Order Cancelled").
// Only the way text is SHOWN changes; the database and the Excel files keep the original text.
// Words listed in ACRONYMS stay in capitals; words in SMALL_WORDS stay small inside a name.
// If a short form shows as "Bhel" instead of "BHEL", add it to ACRONYMS (capital letters).
const ACRONYMS = ['ACA', 'ACAPL', 'PO', 'INR', 'ID', 'JSW', 'BHEL', 'NTPC', 'SAIL', 'L&T', 'M&M', 'MYSE', 'HVAC', 'PLC', 'SCADA', 'IT', 'UK', 'USA'];
const SMALL_WORDS = ['and', 'of', 'the', 'in', 'for', 'to', 'at', 'on', 'by', 'or'];
function titleCase(text) {
  const s = String(text === null || text === undefined ? '' : text);
  let first = true;
  return s.toLowerCase().replace(/[a-z][a-z&']*/g, (word) => {
    const isFirst = first;
    first = false;
    const up = word.toUpperCase();
    if (ACRONYMS.includes(up)) return up;
    if (!isFirst && SMALL_WORDS.includes(word)) return word;
    return word.charAt(0).toUpperCase() + word.slice(1);
  });
}
// Only the name and status columns are changed; ACA Ref No, dates, money and PO Details stay as typed.
function niceText(column, text) {
  const names = [settings.columns.incharge, settings.columns.customer, settings.statusColumn];
  return names.includes(column) ? titleCase(text) : text;
}
function prettyLabel(columnName) {
  // a column listed in config.js is shown with its label there ("Incharge", "PO Details")
  const listed = (settings.listColumns || []).find((c) => c.column === columnName);
  if (listed) return listed.label;
  return titleCase(columnName.replace(/_/g, ' ').replace(/\s+/g, ' ').trim());
}

// What we send to the server. Ticking EVERY option is the same as ticking
// none, so we send an empty list (this also keeps the request small).
function currentFilters() {
  const filters = {};
  FILTERS.forEach(({ key }) => {
    const everything = options[key].length > 0 && state[key].length === options[key].length;
    filters[key] = everything ? [] : state[key];
  });
  filters.expiryFrom = el.expiryFrom.value; // YYYY-MM-DD or empty
  filters.expiryTo = el.expiryTo.value;
  filters.amountColumn = el.amountColumn.value; // which money column the amounts below belong to
  filters.amountMin = el.amountMin.value;
  filters.amountMax = el.amountMax.value;
  return filters;
}

// ---------- Multi-select dropdowns ----------
function buildMultiSelect(filter) {
  const root = document.getElementById(filter.key);
  root.innerHTML = `
    <button type="button" class="ms-button" aria-haspopup="true" aria-expanded="false">
      <span class="ms-text"></span><span aria-hidden="true">&#9662;</span>
    </button>
    <div class="ms-panel hidden">
      <input type="search" class="ms-search" placeholder="Search..." />
      <label class="ms-row ms-all"><input type="checkbox" class="ms-all-box" /><span>Select all</span></label>
      <div class="ms-list"></div>
      <div class="ms-foot">
        <button type="button" class="ms-clear">Clear</button>
        <button type="button" class="ms-done">Done</button>
      </div>
    </div>`;

  const box = {
    root,
    button: root.querySelector('.ms-button'),
    text: root.querySelector('.ms-text'),
    panel: root.querySelector('.ms-panel'),
    search: root.querySelector('.ms-search'),
    allBox: root.querySelector('.ms-all-box'),
    list: root.querySelector('.ms-list'),
  };
  boxes[filter.key] = box;

  // Open or close the panel.
  box.button.addEventListener('click', () => {
    const willOpen = box.panel.classList.contains('hidden');
    closeAllPanels();
    if (willOpen) {
      box.panel.classList.remove('hidden');
      box.button.setAttribute('aria-expanded', 'true');
      box.search.focus();
    }
  });

  // Typing in the search box narrows the list of options.
  box.search.addEventListener('input', () => renderDropdown(filter));

  // Arrow keys: on the closed button Down/Up opens the list; inside the list Down/Up move
  // through Search, Select all, every option, Clear and Done. Enter ticks/unticks the option
  // that is highlighted. Escape closes the list.
  box.button.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    if (box.panel.classList.contains('hidden')) box.button.click(); // opens and focuses Search
    else box.search.focus();
  });
  box.panel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeAllPanels();
      box.button.focus();
      return;
    }
    const items = [
      box.search, box.allBox,
      ...box.list.querySelectorAll('input[type="checkbox"]'),
      ...box.panel.querySelectorAll('.ms-foot button'),
    ];
    const at = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = items[Math.min(items.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
    } else if (e.key === 'Enter' && document.activeElement.type === 'checkbox') {
      e.preventDefault();
      document.activeElement.click(); // same as ticking it with the mouse
    }
  });

  // Tick or untick one option.
  box.list.addEventListener('change', (e) => {
    const value = e.target.value;
    const chosen = new Set(state[filter.key]);
    if (e.target.checked) chosen.add(value); else chosen.delete(value);
    state[filter.key] = options[filter.key].filter((v) => chosen.has(v)); // keep list order
    selectionChanged();
  });

  // "Select all" ticks (or unticks) every option currently shown.
  box.allBox.addEventListener('change', () => {
    const shown = visibleOptions(filter);
    const chosen = new Set(state[filter.key]);
    shown.forEach((v) => (box.allBox.checked ? chosen.add(v) : chosen.delete(v)));
    state[filter.key] = options[filter.key].filter((v) => chosen.has(v));
    selectionChanged();
  });

  root.querySelector('.ms-clear').addEventListener('click', () => {
    state[filter.key] = [];
    selectionChanged();
  });
  root.querySelector('.ms-done').addEventListener('click', closeAllPanels);
}

function closeAllPanels() {
  FILTERS.forEach(({ key }) => {
    boxes[key].panel.classList.add('hidden');
    boxes[key].button.setAttribute('aria-expanded', 'false');
  });
}

// Options that match what is typed in the search box. Dates are searched the
// way they are shown (dd-mm-yyyy).
function visibleOptions(filter) {
  const term = boxes[filter.key].search.value.trim().toLowerCase();
  return options[filter.key].filter((v) => formatValue(v).toLowerCase().includes(term));
}

// The text of one option: names and statuses in Title Case, everything else as it is.
function filterText(key, value) {
  const text = formatValue(value);
  return ['incharge', 'customer', 'procStatus'].includes(key) ? titleCase(text) : text;
}

// Redraws one dropdown: its button text, "Select all" box and option list.
function renderDropdown(filter) {
  const box = boxes[filter.key];
  const chosen = new Set(state[filter.key]);
  const shown = visibleOptions(filter);

  const scrollTop = box.list.scrollTop;
  const focused = box.list.contains(document.activeElement) ? document.activeElement.value : null;
  box.list.innerHTML = '';
  const fragment = document.createDocumentFragment();
  shown.forEach((value) => {
    const row = document.createElement('label');
    row.className = 'ms-row';
    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.value = value;
    tick.checked = chosen.has(value);
    const name = document.createElement('span');
    name.textContent = filterText(filter.key, value);
    row.append(tick, name);
    fragment.appendChild(row);
  });
  box.list.appendChild(fragment);
  if (shown.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ms-empty';
    empty.textContent = 'No matching options';
    box.list.appendChild(empty);
  }
  box.list.scrollTop = scrollTop;
  if (focused !== null) { // the list was redrawn: put the keyboard focus back on the same option
    const again = [...box.list.querySelectorAll('input[type="checkbox"]')].find((i) => i.value === focused);
    if (again) again.focus({ preventScroll: true });
  }

  const tickedShown = shown.filter((v) => chosen.has(v)).length;
  box.allBox.checked = shown.length > 0 && tickedShown === shown.length;
  box.allBox.indeterminate = tickedShown > 0 && tickedShown < shown.length;

  const count = state[filter.key].length;
  const total = options[filter.key].length;
  if (count === 0 || count === total) box.text.textContent = filter.allText;
  else if (count === 1) box.text.textContent = filterText(filter.key, state[filter.key][0]);
  else box.text.textContent = `${count} selected`;
}

// Called whenever a tick changes: update the screen now, ask MySQL shortly after
// (the short wait lets you tick several boxes quickly without many requests).
function selectionChanged() {
  FILTERS.forEach(renderDropdown);
  el.details.classList.add('hidden');
  clearTimeout(timer);
  timer = setTimeout(refresh, 300);
}

// Asks the server for fresh options and projects using the current ticks.
async function refresh() {
  const ticket = ++refreshTicket;
  setStatus('Loading...');
  try {
    const filters = currentFilters();
    if (filters.expiryFrom && filters.expiryTo && filters.expiryFrom > filters.expiryTo) {
      renderTable([], 0, 0);
      renderPanels({ rows: [], statusCounts: [] });
      setStatus('PO Expiry "from" date is after the "to" date. Please correct the dates.', true);
      return;
    }
    if (filters.amountMin !== '' && filters.amountMax !== '' && Number(filters.amountMin) > Number(filters.amountMax)) {
      renderTable([], 0, 0);
      renderPanels({ rows: [], statusCounts: [] });
      setStatus('Amount "From" is bigger than "To". Please correct the amounts.', true);
      return;
    }
    const fresh = await postJSON('/api/options', filters);
    if (ticket !== refreshTicket) return; // a newer request has started

    // Drop any ticked value that is no longer possible, then ask again.
    let changed = false;
    FILTERS.forEach(({ key }) => {
      options[key] = fresh[key];
      const allowed = new Set(fresh[key]);
      const kept = state[key].filter((v) => allowed.has(v));
      if (kept.length !== state[key].length) {
        state[key] = kept;
        changed = true;
      }
    });
    FILTERS.forEach(renderDropdown);
    if (changed) return refresh();

    const data = await postJSON('/api/projects', filters);
    if (ticket !== refreshTicket) return;
    renderTable(data.rows, data.count, data.totals);
    renderPanels(data);
    return data;
  } catch (err) {
    setStatus('Could not load data: ' + err.message, true);
  }
}

// ---------- Full text of a shortened cell ----------
let bubble = null;

// Total figures: hovering shows the whole figure inside its cell; clicking keeps it open ("pinned") until closed.
function closeTotals(except) {
  document.querySelectorAll('tfoot td.total-open').forEach((td) => {
    if (td === except) return;
    td.classList.remove('total-open');
    delete td.dataset.pinned;
  });
}

function hideFull() {
  if (bubble) { bubble.remove(); bubble = null; }
  closeTotals(); // an opened Total figure closes too
}

// Shows the whole text in a small box just under the cell.
function showFull(td, text) {
  hideFull();
  bubble = document.createElement('div');
  bubble.className = 'bubble';
  bubble.textContent = text;
  document.body.appendChild(bubble);
  const box = td.getBoundingClientRect();
  const width = bubble.offsetWidth;
  const left = Math.min(Math.max(8, box.left), window.innerWidth - width - 8);
  const below = box.bottom + 4;
  const top = below + bubble.offsetHeight > window.innerHeight ? box.top - bubble.offsetHeight - 4 : below;
  bubble.style.left = left + 'px';
  bubble.style.top = top + 'px';
}

// Tapping anywhere else closes the box; scrolling does too.
document.addEventListener('click', (e) => { if (!e.target.closest('td.long') && !e.target.closest('tfoot td.num')) hideFull(); });
document.addEventListener('scroll', hideFull, true);

// ---------- Table ----------
function renderHeader() {
  // Fixed column widths (set in config.js) keep every column neat and compact.
  // The widths are used as proportions (percent), so the columns always fit the
  // table box exactly and the table never needs a left/right scroll bar.
  el.colgroup.innerHTML = '';
  const sum = settings.listColumns.reduce((total, c) => total + c.width, 0);
  settings.listColumns.forEach((c) => {
    const col = document.createElement('col');
    col.style.width = (c.width / sum * 100) + '%';
    el.colgroup.appendChild(col);
  });
  el.table.style.width = '100%'; // fill the table box
  const row = document.createElement('tr');
  settings.listColumns.forEach((c) => {
    const th = document.createElement('th');
    th.className = 'sortable' + (c.type === 'money' ? ' num' : ''); // money columns are right-aligned
    th.dataset.column = c.column;
    th.tabIndex = 0; // reachable with the keyboard
    th.setAttribute('aria-sort', 'none');
    const inner = document.createElement('span');
    inner.className = 'th-in';
    const label = document.createElement('span');
    label.className = 'th-label';
    label.textContent = c.label;
    inner.append(label, sortIcon());
    th.appendChild(inner);
    th.addEventListener('click', () => toggleSort(c.column));
    th.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleSort(c.column); }
    });
    row.appendChild(th);
  });
  el.thead.innerHTML = '';
  el.thead.appendChild(row);
  updateSortMarks();
}

// ---------- Sorting the table (click a column title) ----------
// 1st click: A to Z (smallest first). 2nd click: Z to A (biggest first). 3rd click: back to the normal order.
let sortState = { column: null, dir: 'asc' };
let loaded = { rows: [], count: 0, totals: {} }; // the rows last received from the server

// Two small triangles (up and down); the one that is active is drawn solid white.
function sortIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'sort-icon');
  svg.setAttribute('viewBox', '0 0 10 14');
  svg.setAttribute('aria-hidden', 'true');
  [['up', '5,0 10,5.5 0,5.5'], ['down', '5,14 10,8.5 0,8.5']].forEach(([name, points]) => {
    const p = document.createElementNS(NS, 'polygon');
    p.setAttribute('class', name);
    p.setAttribute('points', points);
    svg.appendChild(p);
  });
  return svg;
}

function updateSortMarks() {
  el.thead.querySelectorAll('th').forEach((th) => {
    const on = th.dataset.column === sortState.column;
    th.setAttribute('aria-sort', on ? (sortState.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.title = !on ? 'Click to sort A to Z' : sortState.dir === 'asc' ? 'Sorted A to Z. Click to sort Z to A' : 'Sorted Z to A. Click to remove the sort';
  });
}

function toggleSort(column) {
  hideFull();
  if (sortState.column !== column) sortState = { column, dir: 'asc' };
  else if (sortState.dir === 'asc') sortState = { column, dir: 'desc' };
  else sortState = { column: null, dir: 'asc' };
  updateSortMarks();
  renderTable(loaded.rows, loaded.count, loaded.totals);
}

// A sorted copy of the rows. Empty cells always go to the bottom; numbers are compared as numbers
// and text with natural order (ACAPL/2 comes before ACAPL/10). Equal rows keep their old order.
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
function sortedRows(rows) {
  const col = sortState.column && settings.listColumns.find((c) => c.column === sortState.column);
  if (!col) return rows;
  const dir = sortState.dir === 'desc' ? -1 : 1;
  const empty = (v) => v === null || v === undefined || String(v).trim() === '';
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = a.r[col.column];
      const y = b.r[col.column];
      const ex = empty(x);
      const ey = empty(y);
      if (ex || ey) return ex === ey ? a.i - b.i : ex ? 1 : -1;
      const d = col.type === 'money' ? Number(x) - Number(y) : collator.compare(String(x).trim(), String(y).trim());
      return d ? d * dir : a.i - b.i;
    })
    .map((o) => o.r);
}

// A small line-drawn rupee sign (inline SVG, so it looks the same on every computer and font).
function rupeeIcon() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'rupee-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  ['M6 3h12', 'M6 8h12', 'm6 13 8.5 8', 'M6 13h3', 'M9 13c6.667 0 6.667-10 0-10'].forEach((d) => {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', d);
    svg.appendChild(p);
  });
  return svg;
}

// ---------- Search inside the table ----------
// The search box under the table keeps only the rows (of the already filtered result) whose shown text contains
// EVERY typed word (any capital/small letters). It looks at the table columns, in the form they are shown
// (12,34,567) and as the plain number (1234567). The charts and the left filters are not touched.
function searchWords() {
  return el.search.value.toLowerCase().split(/\s+/).filter(Boolean);
}

function rowSearchText(row) {
  return settings.listColumns.map((c) => {
    const raw = row[c.column];
    if (raw === null || raw === undefined) return '';
    return formatValue(raw, c.type) + ' ' + String(raw);
  }).join(' | ').toLowerCase();
}

// Shows the text with the searched words marked (text is added as text, never as HTML).
function appendMarked(td, text, words) {
  if (!words.length) { td.textContent = text; return false; }
  const lower = text.toLowerCase();
  const spans = [];
  words.forEach((w) => {
    for (let i = lower.indexOf(w); i !== -1; i = lower.indexOf(w, i + w.length)) spans.push([i, i + w.length]);
  });
  if (!spans.length) { td.textContent = text; return false; }
  spans.sort((x, y) => x[0] - y[0]);
  const merged = [];
  spans.forEach((s) => {
    const last = merged[merged.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else merged.push(s.slice());
  });
  let pos = 0;
  merged.forEach(([s, e]) => {
    if (s > pos) td.appendChild(document.createTextNode(text.slice(pos, s)));
    const mark = document.createElement('mark');
    mark.textContent = text.slice(s, e);
    td.appendChild(mark);
    pos = e;
  });
  if (pos < text.length) td.appendChild(document.createTextNode(text.slice(pos)));
  return true;
}

function renderTable(rows, count, totals) {
  loaded = { rows, count, totals };
  const words = searchWords();
  const allRows = rows;
  if (words.length) {
    rows = rows.filter((row) => { const t = rowSearchText(row); return words.every((w) => t.includes(w)); });
    // The Total follows the rows that are shown (the search covers the rows loaded on this page).
    totals = {};
    settings.listColumns.filter((c) => c.type === 'money').forEach((c) => {
      totals[c.column] = rows.reduce((sum, r) => sum + (Number(r[c.column]) || 0), 0);
    });
  }
  el.tbody.innerHTML = '';
  const fragment = document.createDocumentFragment();

  sortedRows(rows).forEach((row) => {
    const tr = document.createElement('tr');
    tr.tabIndex = 0; // lets keyboard users reach the row
    if (row === selectedRow) tr.classList.add('selected'); // keeps the clicked project marked after sorting
    settings.listColumns.forEach((c) => {
      const td = document.createElement('td');
      const full = niceText(c.column, formatValue(row[c.column], c.type));
      if (c.type === 'money') td.className = 'num';
      // The ACA Ref No and the money columns are never cut: a cut number or ref could be misread.
      const neverCut = c.type === 'money' || c.column === settings.columns.acaRef;
      if (full.length > MAX_CHARS && !neverCut) {
        // Show the first 13 characters and "..."; the full text appears on hover or click.
        const shownText = full.slice(0, MAX_CHARS);
        const hitShown = appendMarked(td, shownText, words);
        td.appendChild(document.createTextNode('...'));
        if (!hitShown && words.some((w) => full.toLowerCase().includes(w))) td.classList.add('hit-hidden'); // the match is in the cut part
        td.className += ' long';
        td.addEventListener('mouseenter', () => showFull(td, full));
        td.addEventListener('mouseleave', hideFull);
        td.addEventListener('click', () => showFull(td, full));
      } else {
        appendMarked(td, full, words);
        if (full) {
          // Short text can still be cut by a narrow column (ACA Ref No, money, names): check when the mouse arrives.
          const isCut = () => td.scrollWidth > td.clientWidth + 1;
          td.addEventListener('mouseenter', () => { if (isCut()) { td.classList.add('long'); showFull(td, full); } });
          td.addEventListener('mouseleave', hideFull);
          td.addEventListener('click', () => { if (isCut()) showFull(td, full); });
        }
      }
      tr.appendChild(td);
    });
    const open = () => showDetails(row, tr);
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { open(); return; }
      // Up / Down / Home / End move to another row and select it (details open for it).
      const all = el.tbody.querySelectorAll('tr');
      let target = null;
      if (e.key === 'ArrowDown') target = tr.nextElementSibling;
      else if (e.key === 'ArrowUp') target = tr.previousElementSibling;
      else if (e.key === 'Home') target = all[0];
      else if (e.key === 'End') target = all[all.length - 1];
      else return;
      e.preventDefault(); // do not scroll the whole page
      if (target) { target.focus(); target.click(); }
    });
    fragment.appendChild(tr);
  });
  el.tbody.appendChild(fragment);

  // Total row under the table: the label in the first cell, the sum under the money column.
  const foot = document.createElement('tr');
  settings.listColumns.forEach((c, i) => {
    const td = document.createElement('td');
    if (i === 0) td.textContent = 'Total';
    if (c.type === 'money') { // one sum under every money column (Value, Billed Value, Unbilled Value)
      td.className = 'num';
      const figure = ((totals || {})[c.column] || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
      const wrap = document.createElement('span'); // a small rupee icon, then the figure
      wrap.className = 'total-val';
      const number = document.createElement('span');
      number.textContent = figure;
      wrap.append(rupeeIcon(), number);
      td.appendChild(wrap);
      // Click the total: the whole figure opens INSIDE its own cell (click again, click elsewhere, scroll or Esc closes it).
      td.addEventListener('mouseenter', () => { // hover: the whole figure, inside this cell
        if (document.querySelector('tfoot td.total-open[data-pinned]') && !td.dataset.pinned) return; // another one is held open
        closeTotals(td);
        td.classList.add('total-open');
      });
      td.addEventListener('mouseleave', () => { if (!td.dataset.pinned) td.classList.remove('total-open'); });
      td.addEventListener('click', () => { // click: keep it open (click again, click elsewhere, scroll or Esc closes it)
        if (td.dataset.pinned) { delete td.dataset.pinned; td.classList.remove('total-open'); return; }
        closeTotals(td);
        td.dataset.pinned = '1';
        td.classList.add('total-open');
      });
    }
    foot.appendChild(td);
  });
  el.tfoot.innerHTML = '';
  el.tfoot.appendChild(foot);

  if (words.length) {
    const more = count > allRows.length ? ` Only the first ${allRows.length} of ${count} loaded projects were searched; use the filters to narrow down.` : '';
    if (rows.length === 0) setStatus(`No project contains "${el.search.value.trim()}".` + more);
    else setStatus(`Search: ${rows.length} of ${allRows.length} project${allRows.length === 1 ? '' : 's'} match. The Total is for these rows.` + more);
  } else if (rows.length === 0) {
    setStatus('No projects match these filters.');
  } else if (count > rows.length) {
    setStatus(`Showing the first ${rows.length} of ${count} projects (the Total covers all ${count}). Use the filters to narrow down.`);
  } else {
    setStatus(`Showing ${count} project${count === 1 ? '' : 's'}. Click a row to see its details.`);
  }
}

let searchTimer = null;
el.search.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { hideFull(); renderTable(loaded.rows, loaded.count, loaded.totals); }, 120);
});
el.search.addEventListener('keydown', (e) => { if (e.key === 'Escape' && el.search.value) { e.stopPropagation(); el.search.value = ''; el.search.dispatchEvent(new Event('input')); } });

// ---------- Status chart and PO expiry list ----------
let lastData = null;
let selectedRow = null; // the table row that was clicked last

// Same tidy-up as the server: remove typed dates so "MySE 30/08/2022" matches the "MySE" bar.
function tidyStatus(value) {
  const text = String(value ?? '').trim();
  if (!text) return 'Not set';
  const cleaned = text
    .replace(/\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}/g, ' ')
    .replace(/\bdate\b/gi, ' ')
    .replace(/^[\s\-:,.]+|[\s\-:,.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || text;
}

// A short line above the chart: just how many projects the chart is about.
function describeScope(data) {
  const n = data.count ?? data.rows.length;
  return n + ' project' + (n === 1 ? '' : 's') + ' selected';
}

// ---------- Chart animation ----------
// Bars grow from 0 when the page opens, and glide from their old length to the new one when
// a filter changes. Clicking a table row does NOT replay anything. People who switched on
// "reduce motion" in Windows get no animation at all.
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.22, 0.61, 0.36, 1)'; // quick start, soft landing
const BAR_STAGGER = 80;                            // each bar starts 80 ms after the one above

// Counts a number up (or down) to its new value.
function countTo(span, to, ms, delay) {
  cancelAnimationFrame(span._raf);
  const from = Number(span.textContent) || 0;
  if (reduceMotion.matches || from === to) { span.textContent = to; return; }
  const t0 = performance.now() + delay;
  const step = (now) => {
    const t = Math.min(1, Math.max(0, (now - t0) / ms));
    span.textContent = Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3)));
    if (t < 1) span._raf = requestAnimationFrame(step);
  };
  span._raf = requestAnimationFrame(step);
}

let barRows = []; // the bars currently on the page: { status, bar, num }

// The old hand-drawn bars (used only when Chart.js is not available).
function renderStatusBars(counts, selStatus, fresh) {
  const max = Math.max(1, ...counts.map((c) => c.n));
  // The bars are built once and then only resized, so the browser can animate the change.
  const built = barRows.length === counts.length && barRows.every((r, i) => r.status === counts[i].status);
  if (!built) {
    el.chart.innerHTML = '';
    barRows = counts.map((c) => {
      const row = document.createElement('div');
      row.className = 'bar-row';
      const label = document.createElement('span');
      label.className = 'bar-label';
      label.textContent = titleCase(c.status);
      label.title = titleCase(c.status);
      const track = document.createElement('div');
      track.className = 'bar-track';
      const bar = document.createElement('div');
      bar.className = 'bar bar-' + c.status.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      bar.style.width = '0%'; // start empty, then grow
      track.appendChild(bar);
      const num = document.createElement('span');
      num.className = 'bar-num';
      num.textContent = '0';
      row.append(label, track, num);
      el.chart.appendChild(row);
      return { status: c.status, bar, num };
    });
    void el.chart.offsetWidth; // lets the browser see the empty bars before they grow
  }
  counts.forEach((c, i) => {
    const r = barRows[i];
    const delay = fresh || !built ? i * BAR_STAGGER : 0;
    r.bar.style.transitionDelay = delay + 'ms';
    r.bar.style.width = (c.n === 0 ? 0 : Math.max(2, (c.n / max) * 100)) + '%';
    r.bar.classList.toggle('bar-selected', Boolean(selStatus && c.status.toLowerCase() === selStatus.toLowerCase()));
    if (fresh || !built) countTo(r.num, c.n, 800, delay);
    else r.num.textContent = c.n;
  });
}

// ---------- Chart.js charts ----------
// Chart.js is loaded by a <script> tag in index.html. If that file is missing, hasChartJs() is false
// and the page keeps using the old hand-drawn bars and pie, so nothing breaks.
const hasChartJs = () => typeof window.Chart === 'function';
const STATUS_COLORS = { 'not set': '#64748b', 'completed': '#16a34a', 'in progress': '#2563eb', 'order cancelled': '#dc2626' };
const statusColor = (name) => STATUS_COLORS[String(name).toLowerCase()] || '#334155';
const TOOLTIP = { backgroundColor: '#1e293b', titleColor: '#ffffff', bodyColor: '#ffffff', footerColor: '#cbd5e1', padding: 9, cornerRadius: 6, boxPadding: 4 };
let chartsReady = false;
let statusChart = null; // the Procurement Status bar chart (created once, then updated)
let statusTotal = 0;    // projects counted in the bars (used for the % in the tooltip)
let pieChart = null;    // the pie (rebuilt whenever new figures arrive)

function setupChartJs() {
  if (chartsReady) return;
  chartsReady = true;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily; // same font as the page
  Chart.defaults.font.size = 12;
  Chart.defaults.color = '#0f172a';
  // The page font may finish loading after the charts were drawn: redraw once it is ready.
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => {
      Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
      [statusChart, pieChart].forEach((c) => { if (c) c.update('none'); });
    });
  }
}

// Mixes a #rrggbb colour with white (0 = same colour, 1 = white); used for the light end of the bar gradients.
function lighten(hex, amount) {
  const n = parseInt(String(hex).replace('#', ''), 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix((n >> 16) & 255)}, ${mix((n >> 8) & 255)}, ${mix(n & 255)})`;
}
const roundBox = (ctx, x, y, w, h, r) => { ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x, y, w, h, r); else ctx.rect(x, y, w, h); };

// Each bar is a soft left-to-right gradient of its status colour.
function statusFill(context) {
  const { chart, dataIndex } = context;
  const color = statusColor(chart.data.labels[dataIndex]);
  const area = chart.chartArea;
  if (!area) return color;
  const g = chart.ctx.createLinearGradient(area.left, 0, area.right, 0);
  g.addColorStop(0, lighten(color, 0.45));
  g.addColorStop(1, color);
  return g;
}

// A pale rounded track behind every bar, so a short bar still shows how far it could go.
const barTracks = {
  id: 'barTracks',
  beforeDatasetsDraw(chart) {
    const { ctx, chartArea } = chart;
    if (!chartArea) return;
    ctx.save();
    ctx.fillStyle = '#eef2f7';
    chart.getDatasetMeta(0).data.forEach((bar) => {
      const h = bar.height || 20;
      roundBox(ctx, chartArea.left, bar.y - h / 2, chartArea.right - chartArea.left, h, 6);
      ctx.fill();
    });
    ctx.restore();
  },
};

// Draws the project count (bold) and its share (grey) just after the end of each bar.
const barValueLabels = {
  id: 'barValueLabels',
  afterDatasetsDraw(chart) {
    const { ctx } = chart;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    chart.getDatasetMeta(0).data.forEach((bar, i) => {
      const n = chart.data.datasets[0].data[i];
      const pct = statusTotal ? Math.round((n / statusTotal) * 100) : 0;
      const x = bar.x + 8;
      ctx.font = '700 13px ' + Chart.defaults.font.family;
      ctx.fillStyle = '#0f172a';
      const text = String(n);
      ctx.fillText(text, x, bar.y);
      ctx.font = '500 11px ' + Chart.defaults.font.family;
      ctx.fillStyle = '#64748b';
      ctx.fillText(pct + '%', x + ctx.measureText(text).width + 4 + (n >= 10 ? 3 : 0), bar.y);
    });
    ctx.restore();
  },
};

// Procurement Status: horizontal bars. Hover = count and %. Click a bar = filter by that status
// (click the same bar again to remove the filter). The clicked table row's status gets a dark outline.
function renderStatusChart(counts, selStatus, fresh) {
  setupChartJs();
  const labels = counts.map((c) => titleCase(c.status)); // Title Case on the axis and in the tooltip
  const values = counts.map((c) => c.n);
  statusTotal = values.reduce((a, b) => a + b, 0);
  const picked = labels.map((l) => Boolean(selStatus && l.toLowerCase() === selStatus.toLowerCase()));
  const look = {
    data: values,
    backgroundColor: statusFill,
    borderColor: '#0f172a',
    borderWidth: picked.map((p) => (p ? 3 : 0)),
  };
  if (!statusChart) {
    el.chart.innerHTML = '';
    el.chart.classList.add('has-canvas');
    const canvas = document.createElement('canvas');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', 'Procurement status bar chart');
    el.chart.appendChild(canvas);
    statusChart = new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [{ ...look, borderRadius: 6, borderSkipped: false, maxBarThickness: 26 }] },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { right: 64 } },
        interaction: { mode: 'index', axis: 'y', intersect: false },
        animation: reduceMotion.matches ? false : {
          duration: 900,
          easing: 'easeOutCubic',
          delay: (ctx) => (ctx.type === 'data' && ctx.mode === 'default' ? ctx.dataIndex * BAR_STAGGER : 0),
        },
        onHover: (e, items) => { if (e.native) e.native.target.style.cursor = items.length ? 'pointer' : 'default'; },
        onClick: (e, items) => {
          if (!items.length) return;
          const name = statusChart.data.labels[items[0].index];
          const real = (options.procStatus || []).find((o) => o.toLowerCase() === name.toLowerCase());
          if (!real) return;
          const only = state.procStatus.length === 1 && state.procStatus[0] === real;
          state.procStatus = only ? [] : [real];
          selectionChanged();
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...TOOLTIP,
            displayColors: false,
            callbacks: {
              label: (item) => {
                const n = item.parsed.x;
                const pct = statusTotal ? Math.round((n / statusTotal) * 100) : 0;
                return n + ' project' + (n === 1 ? '' : 's') + ' (' + pct + '%)';
              },
              footer: () => 'Click to filter by this status',
            },
          },
        },
        scales: {
          x: { beginAtZero: true, ticks: { precision: 0, maxTicksLimit: 6 }, grid: { color: '#e2e8f0', borderDash: [3, 4] }, border: { display: false } },
          y: { grid: { display: false }, border: { color: '#cbd5e1' } },
        },
      },
      plugins: [barTracks, barValueLabels],
    });
    return;
  }
  statusChart.data.labels = labels;
  Object.assign(statusChart.data.datasets[0], look);
  // New figures glide to their new length; clicking a table row only moves the outline.
  statusChart.update(fresh && !reduceMotion.matches ? undefined : 'none');
}

// Pie extras: a soft shadow under the slices, and the percentage written inside each slice that is big enough.
const pieShadow = {
  id: 'pieShadow',
  beforeDatasetDraw(chart, args) { if (args.index !== 0) return; chart.ctx.save(); chart.ctx.shadowColor = 'rgba(15, 23, 42, 0.28)'; chart.ctx.shadowBlur = 10; chart.ctx.shadowOffsetY = 4; },
  afterDatasetDraw(chart, args) { if (args.index === 0) chart.ctx.restore(); },
};
const pieLabels = {
  id: 'pieLabels',
  afterDatasetsDraw(chart) {
    const data = chart.data.datasets[0].data;
    const total = data.reduce((a, b) => a + b, 0);
    if (!total) return;
    const { ctx } = chart;
    ctx.save();
    ctx.font = '700 12px ' + Chart.defaults.font.family;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 3;
    chart.getDatasetMeta(0).data.forEach((arc, i) => {
      if (data[i] / total < 0.12) return;
      const p = arc.tooltipPosition();
      ctx.fillText(Math.round((data[i] / total) * 100) + '%', p.x, p.y);
    });
    ctx.restore();
  },
};

// Pie chart with hover tooltips and a legend that lights up the slice you point at.
function renderPieChart(items, animate) {
  setupChartJs();
  if (pieChart) { pieChart.destroy(); pieChart = null; }
  const total = items.reduce((sum, item) => sum + item.value, 0);
  el.pie.innerHTML = '';
  el.pie.classList.add('has-canvas');
  if (!total) { el.pie.textContent = 'No data.'; return; }
  const holder = document.createElement('div');
  holder.className = 'pie-canvas';
  const canvas = document.createElement('canvas');
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Pie chart');
  holder.appendChild(canvas);
  const legend = document.createElement('ul');
  legend.className = 'pie-legend';
  el.pie.append(holder, legend);

  const animating = Boolean(animate) && !reduceMotion.matches;
  pieChart = new Chart(canvas, {
    type: 'pie',
    data: {
      labels: items.map((i) => i.label),
      datasets: [{
        data: items.map((i) => i.value),
        backgroundColor: items.map((_, i) => PIE_COLORS[i % PIE_COLORS.length]),
        borderColor: '#ffffff',
        borderWidth: 3,
        hoverOffset: 10,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: 12 },
      animation: animating ? { duration: 1000, easing: 'easeOutCubic', animateRotate: true, animateScale: true } : false,
      plugins: {
        legend: { display: false },
        tooltip: {
          ...TOOLTIP,
          callbacks: {
            label: (item) => ' ' + titleCase(item.label) + ': ' + item.parsed + ' (' + Math.round((item.parsed / total) * 100) + '%)',
          },
        },
      },
    },
    plugins: [pieShadow, pieLabels],
  });

  items.forEach((item, i) => {
    const li = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'pie-swatch';
    swatch.style.background = PIE_COLORS[i % PIE_COLORS.length];
    const name = document.createElement('span');
    name.textContent = titleCase(item.label);
    const pct = document.createElement('span');
    pct.className = 'pie-pct';
    pct.textContent = Math.round((item.value / total) * 100) + '%';
    li.style.setProperty('--d', (0.3 + i * 0.1).toFixed(2) + 's');
    li.append(swatch, name, pct);
    // Pointing at a legend line highlights that slice and shows its tooltip.
    li.addEventListener('mouseenter', () => {
      const active = [{ datasetIndex: 0, index: i }];
      const arc = pieChart.getDatasetMeta(0).data[i];
      pieChart.setActiveElements(active);
      pieChart.tooltip.setActiveElements(active, { x: arc.x, y: arc.y });
      pieChart.update('none');
    });
    li.addEventListener('mouseleave', () => {
      pieChart.setActiveElements([]);
      pieChart.tooltip.setActiveElements([], { x: 0, y: 0 });
      pieChart.update('none');
    });
    legend.appendChild(li);
  });
  el.pie.classList.toggle('animate', animating);
}

// "selected" is the clicked table row, if any: the chart then shows that project.
function renderPanels(data, selected) {
  const fresh = data !== lastData; // true when new figures arrived (page opened or filter applied)
  lastData = data;
  const statusKey = settings.statusColumn;
  const selStatus = selected ? tidyStatus(selected[statusKey]) : null;
  el.chartFor.textContent = selected
    ? 'Selected project ' + selected[settings.columns.acaRef] + ' \u2014 procurement status: ' + titleCase(selStatus) + ' (outlined)'
    : describeScope(data);
  // Bar chart: one bar per status, "Not set" for projects with no status.
  // The bars are fixed (listed in config.js): every one is always shown, with 0 if
  // no project has that status. Statuses not in the list (e.g. MySE) are left out.
  const found = new Map();
  (data.statusCounts || []).forEach((c) => found.set(String(c.status).toLowerCase(), c.n));
  const names = settings.statusBars || ['Not Set', 'Completed', 'Order Cancelled', 'In Progress'];
  const counts = names.map((name) => ({ status: name, n: found.get(name.toLowerCase()) || 0 }));
  counts.sort((a, b) => b.n - a.n); // highest count at the top, then the next highest, and so on (ties keep the config.js order)

  if (hasChartJs()) renderStatusChart(counts, selStatus, fresh);
  else renderStatusBars(counts, selStatus, fresh);

  if (fresh) renderPie(PIE_DATA, true); // the pie sweeps in again whenever new figures arrive
  renderMonths(data.rows);
}

// ---------- PO expiry by month ----------
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
let monthYear = null; // the year chosen in the PO Expiry block
// Projects with these procurement statuses are not counted in the PO Expiry block.
const EXPIRY_SKIP_STATUSES = ['completed', 'order cancelled'];

// For the projects shown: how many POs expire in each month of the chosen year.
function renderMonths(rows) {
  const expiryColumn = settings.columns.expiry;
  const perYear = new Map(); // '2026' -> [Jan count, Feb count, ...]
  rows.forEach((r) => {
    if (EXPIRY_SKIP_STATUSES.includes(tidyStatus(r[settings.statusColumn]).toLowerCase())) return; // completed / cancelled
    const m = String(r[expiryColumn] || '').match(/^(\d{4})-(\d{2})/);
    if (!m) return;
    const month = Number(m[2]) - 1;
    if (month < 0 || month > 11) return;
    if (!perYear.has(m[1])) perYear.set(m[1], Array(12).fill(0));
    perYear.get(m[1])[month] += 1;
  });
  const years = [...perYear.keys()].sort().reverse(); // newest first

  // Keep the year you picked; otherwise this year; otherwise the newest year.
  const thisYear = String(new Date().getFullYear());
  if (!years.includes(monthYear)) monthYear = years.includes(thisYear) ? thisYear : (years[0] || null);

  el.expiryYear.innerHTML = '';
  if (years.length === 0) {
    const none = document.createElement('option');
    none.textContent = 'No data';
    el.expiryYear.appendChild(none);
  }
  years.forEach((y) => {
    const opt = document.createElement('option');
    opt.value = y;
    opt.textContent = y;
    el.expiryYear.appendChild(opt);
  });
  if (monthYear) el.expiryYear.value = monthYear;

  const counts = perYear.get(monthYear) || Array(12).fill(0);
  // Months that have already finished (before the current month) show their number in red.
  const now = new Date();
  const isPast = (i) => Number(monthYear) < now.getFullYear() || (Number(monthYear) === now.getFullYear() && i < now.getMonth());
  el.monthList.innerHTML = '';
  MONTHS.forEach((name, i) => {
    const cell = document.createElement('div');
    cell.className = 'month-cell' + (counts[i] > 0 ? ' has' : '') + (counts[i] > 0 && isPast(i) ? ' past' : '')
      + (Number(monthYear) === now.getFullYear() && i === now.getMonth() ? ' current' : '');
    cell.style.setProperty('--fill', String(counts[i] / Math.max(1, ...counts))); // 0..1: the little bar at the bottom of the cell
    cell.title = `${name}: ${counts[i]} PO${counts[i] === 1 ? '' : 's'} expiring`;
    const label = document.createElement('span');
    label.className = 'month-name';
    label.textContent = name.slice(0, 3); // Jan, Feb, Mar ...
    const count = document.createElement('span');
    count.className = 'month-count';
    count.textContent = counts[i];
    cell.append(label, count);
    el.monthList.appendChild(cell);
  });
}
el.expiryYear.addEventListener('change', () => {
  monthYear = el.expiryYear.value;
  if (lastData) renderMonths(lastData.rows);
});

// ---------- Pie chart (sample data for now) ----------
// Replace these with the real figures later: one { label, value } for each slice.
const PIE_DATA = [
  { label: 'Sample A', value: 40 },
  { label: 'Sample B', value: 30 },
  { label: 'Sample C', value: 20 },
  { label: 'Sample D', value: 10 },
];
const PIE_COLORS = ['#1e3a8a', '#ea580c', '#0d9488', '#d97706', '#6366f1'];

function renderPie(items, animate) {
  if (hasChartJs()) return renderPieChart(items, animate); // Chart.js pie; the SVG pie below is the fallback
  const total = items.reduce((sum, item) => sum + item.value, 0);
  el.pie.innerHTML = '';
  if (!total) { el.pie.textContent = 'No data.'; return; }
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Pie chart');
  const legend = document.createElement('ul');
  legend.className = 'pie-legend';
  const group = document.createElementNS(NS, 'g'); // all slices live in this group
  svg.appendChild(group);
  let angle = -Math.PI / 2; // start at the top
  items.forEach((item, i) => {
    const slice = (item.value / total) * Math.PI * 2;
    const color = PIE_COLORS[i % PIE_COLORS.length];
    let shape;
    if (slice >= Math.PI * 2 - 1e-6) {
      shape = document.createElementNS(NS, 'circle');
      shape.setAttribute('cx', 50); shape.setAttribute('cy', 50); shape.setAttribute('r', 48);
    } else {
      const end = angle + slice;
      const point = (a) => `${(50 + 48 * Math.cos(a)).toFixed(2)} ${(50 + 48 * Math.sin(a)).toFixed(2)}`;
      shape = document.createElementNS(NS, 'path');
      shape.setAttribute('d', `M50 50 L${point(angle)} A48 48 0 ${slice > Math.PI ? 1 : 0} 1 ${point(end)} Z`);
    }
    shape.setAttribute('fill', color);
    shape.setAttribute('stroke', '#ffffff');
    shape.setAttribute('stroke-width', 1);
    group.appendChild(shape);
    angle += slice;

    const li = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'pie-swatch';
    swatch.style.background = color;
    const name = document.createElement('span');
    name.textContent = titleCase(item.label);
    const pct = document.createElement('span');
    pct.className = 'pie-pct';
    pct.textContent = Math.round((item.value / total) * 100) + '%';
    li.style.setProperty('--d', (0.3 + i * 0.1).toFixed(2) + 's'); // legend rows fade in one by one
    li.append(swatch, name, pct);
    legend.appendChild(li);
  });
  el.pie.append(svg, legend);

  // Sweep: a hidden ring grows clockwise from the top and uncovers the slices as it goes.
  const animating = Boolean(animate) && !reduceMotion.matches && typeof group.animate === 'function';
  el.pie.classList.toggle('animate', animating);
  if (animating) {
    const defs = document.createElementNS(NS, 'defs');
    const mask = document.createElementNS(NS, 'mask');
    mask.setAttribute('id', 'pie-reveal');
    mask.setAttribute('maskUnits', 'userSpaceOnUse');
    ['x', 'y'].forEach((n) => mask.setAttribute(n, 0));
    ['width', 'height'].forEach((n) => mask.setAttribute(n, 100));
    const ring = document.createElementNS(NS, 'circle');
    ring.setAttribute('cx', 50); ring.setAttribute('cy', 50); ring.setAttribute('r', 25);
    ring.setAttribute('fill', 'none'); ring.setAttribute('stroke', '#fff'); ring.setAttribute('stroke-width', 50);
    ring.setAttribute('pathLength', 100); ring.setAttribute('stroke-dasharray', '100 100');
    ring.setAttribute('stroke-dashoffset', 100);
    ring.setAttribute('transform', 'rotate(-90 50 50)');
    mask.appendChild(ring);
    defs.appendChild(mask);
    svg.prepend(defs);
    group.setAttribute('mask', 'url(#pie-reveal)');
    const sweep = ring.animate([{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }], { duration: 1000, easing: EASE, fill: 'forwards' });
    sweep.onfinish = () => group.removeAttribute('mask'); // finished: remove the mask so edges stay crisp
  }
}

// ---------- Details panel ----------
let detailsTicket = 0; // lets a late answer be ignored when you move quickly with the arrow keys
// Top of each project in the Details box: a coloured status pill and a billed / unbilled progress bar.
function buildDetailsSummary(record) {
  const keyOf = (test) => Object.keys(record).find((k) => test(k.toLowerCase()));
  const box = document.createElement('div');
  box.className = 'details-summary';
  const statusKey = keyOf((k) => k === String(settings.statusColumn).toLowerCase());
  const statusText = statusKey ? tidyStatus(record[statusKey]) : '';
  if (statusText) {
    const pill = document.createElement('span');
    pill.className = 'status-pill';
    pill.style.setProperty('--c', statusColor(statusText));
    pill.textContent = titleCase(statusText);
    box.appendChild(pill);
  }
  const valueKey = keyOf((k) => k === String(settings.totalColumn).toLowerCase());
  const unbilledKey = keyOf((k) => k.includes('unbilled'));
  const billedKey = keyOf((k) => k.includes('billed') && !k.includes('unbilled'));
  const value = Number(record[valueKey]) || 0;
  if (value > 0 && billedKey) {
    const billed = Math.min(value, Math.max(0, Number(record[billedKey]) || 0));
    const unbilled = unbilledKey ? Math.min(value - billed, Math.max(0, Number(record[unbilledKey]) || 0)) : 0;
    const head = document.createElement('div');
    head.className = 'bill-head';
    const name = document.createElement('span');
    name.textContent = 'Billing Progress';
    const pct = document.createElement('strong');
    pct.textContent = Math.round((billed / value) * 100) + '% Billed';
    head.append(name, pct);
    const track = document.createElement('div');
    track.className = 'bill-track';
    track.title = 'Billed ' + formatValue(billed, 'money') + ' of ' + formatValue(value, 'money');
    const fillBilled = document.createElement('span');
    fillBilled.className = 'bill-billed';
    fillBilled.style.width = (billed / value) * 100 + '%';
    const fillUnbilled = document.createElement('span');
    fillUnbilled.className = 'bill-unbilled';
    fillUnbilled.style.width = (unbilled / value) * 100 + '%';
    track.append(fillBilled, fillUnbilled);
    const key = document.createElement('div');
    key.className = 'bill-key';
    [['bill-billed', 'Billed'], ['bill-unbilled', 'Unbilled']].forEach(([cls, text]) => {
      const item = document.createElement('span');
      const dot = document.createElement('i');
      dot.className = cls;
      item.append(dot, text);
      key.appendChild(item);
    });
    box.append(head, track, key);
  }
  return box.childNodes.length ? box : null;
}

async function showDetails(row, tr) {
  const ticket = ++detailsTicket;
  selectedRow = row;
  document.querySelectorAll('tbody tr.selected').forEach((r) => r.classList.remove('selected'));
  tr.classList.add('selected');
  if (lastData) renderPanels(lastData, row);

  const { year, acaRef } = settings.columns;
  const query = new URLSearchParams({
    year: row[year] ?? '',
    acaRef: row[acaRef] ?? '',
  }).toString();

  el.detailsTitle.textContent = row[acaRef] || 'PO Details';
  el.detailsBody.textContent = 'Loading...';
  el.details.classList.remove('hidden');

  try {
    const data = await getJSON('/api/project?' + query);
    if (ticket !== detailsTicket) return;
    el.detailsBody.innerHTML = '';
    data.rows.forEach((record) => {
      const box = document.createElement('div');
      box.className = 'record';
      const summary = buildDetailsSummary(record);
      if (summary) box.appendChild(summary);
      const moneyNames = settings.listColumns.filter((c) => c.type === 'money').map((c) => c.column.toLowerCase());
      const hidden = (settings.hideFields || []).map((h) => String(h).toLowerCase());
      Object.entries(record).forEach(([name, value]) => {
        if (hidden.includes(name.toLowerCase())) return; // internal fields (config.js hideFields)
        const isMoney = moneyNames.includes(name.toLowerCase());
        const text = niceText(name, formatValue(value, isMoney ? 'money' : undefined));
        if (text === '') return; // hide empty fields
        const field = document.createElement('div');
        field.className = 'field' + (isMoney ? ' field-money' : '');
        const label = document.createElement('div');
        label.className = 'label';
        label.textContent = prettyLabel(name);
        const val = document.createElement('div');
        val.className = 'value';
        val.textContent = text;
        field.append(label, val);
        box.appendChild(field);
      });
      el.detailsBody.appendChild(box);
    });
    if (data.rows.length === 0) el.detailsBody.textContent = 'No details found.';
  } catch (err) {
    if (ticket !== detailsTicket) return;
    el.detailsBody.textContent = 'Could not load details: ' + err.message;
  }
}

el.detailsClose.addEventListener('click', () => {
  if (lastData) renderPanels(lastData);
  el.details.classList.add('hidden');
  document.querySelectorAll('tbody tr.selected').forEach((r) => r.classList.remove('selected'));
});

// ---------- Excel downloads ----------
// Asks the server for an .xlsx file, then opens a small "Save" window: the person can rename the file and
// browse to the folder where it should go (Chrome / Edge). Other browsers save it in the Downloads folder.
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// A safe file name: no characters Windows does not allow, always ends in .xlsx
function cleanFileName(text, fallback) {
  let base = String(text || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\.xlsx$/i, '').trim().replace(/[. ]+$/, '');
  if (!base) base = String(fallback || 'Adarsha_File').replace(/\.xlsx$/i, '');
  return base.slice(0, 120) + '.xlsx';
}

// Saves the file the normal browser way (into the Downloads folder) with the chosen name.
function saveToDownloads(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// The "Download Complete" card: slides in at the bottom right, a green tick draws itself,
// a thin bar counts down, and the card slides away by itself after 5 seconds (or click it to close).
function showDownloadToast(info) {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    document.body.appendChild(stack);
  }
  const NS = 'http://www.w3.org/2000/svg';
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  toast.setAttribute('aria-live', 'polite');

  const badge = document.createElement('div');
  badge.className = 'toast-badge';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 52 52');
  const circle = document.createElementNS(NS, 'circle');
  circle.setAttribute('cx', 26); circle.setAttribute('cy', 26); circle.setAttribute('r', 23);
  circle.setAttribute('class', 'toast-circle');
  const tick = document.createElementNS(NS, 'path');
  tick.setAttribute('d', 'M15 27 l8 8 l15 -17');
  tick.setAttribute('class', 'toast-tick');
  svg.append(circle, tick);
  badge.appendChild(svg);

  const text = document.createElement('div');
  text.className = 'toast-text';
  const head = document.createElement('strong');
  head.textContent = 'Download Complete';
  const file = document.createElement('span');
  file.className = 'toast-file';
  file.textContent = info.name;
  file.title = info.name;
  const where = document.createElement('small');
  where.textContent = info.where;
  text.append(head, file, where);

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Close');
  close.textContent = '\u00d7';

  const bar = document.createElement('div');
  bar.className = 'toast-bar';

  toast.append(badge, text, close, bar);
  stack.appendChild(toast);

  let gone = false;
  const dismiss = () => {
    if (gone) return;
    gone = true;
    toast.classList.add('toast-out');
    setTimeout(() => toast.remove(), 400);
  };
  toast.addEventListener('click', dismiss);
  setTimeout(dismiss, 5000);
}

// The Save window. Resolves to { name, where } when the file was saved, false when the person cancelled.
function saveWithDialog(blob, suggested) {
  return new Promise((resolve) => {
    const canBrowse = typeof window.showSaveFilePicker === 'function';
    const opener = document.activeElement;
    const make = (tag, className, text) => {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text) node.textContent = text;
      return node;
    };

    const overlay = make('div', 'save-overlay');
    const card = make('div', 'save-card');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'save-title');
    const title = make('h3', '', 'Save the Excel file');
    title.id = 'save-title';
    const hint = make('p', 'save-hint', canBrowse
      ? 'Type a new name if you like, then click Browse to choose the folder.'
      : 'Type a new name if you like. This browser saves the file in its Downloads folder. Use Chrome or Edge if you want to browse to another folder.');
    const label = make('label', 'save-field', 'File name');
    const row = make('div', 'save-name-row');
    const input = make('input');
    input.type = 'text';
    input.maxLength = 120;
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.value = cleanFileName(suggested).replace(/\.xlsx$/i, '');
    row.append(input, make('span', 'save-ext', '.xlsx'));
    label.appendChild(row);
    const msg = make('p', 'save-msg');
    msg.setAttribute('role', 'status');
    const actions = make('div', 'save-actions');
    const browse = make('button', 'btn', 'Browse and save...');
    const quick = make('button', canBrowse ? 'btn btn-light' : 'btn', 'Save to Downloads');
    const cancel = make('button', 'btn btn-light', 'Cancel');
    [browse, quick, cancel].forEach((b) => { b.type = 'button'; });
    if (canBrowse) actions.appendChild(browse);
    actions.append(quick, cancel);
    card.append(title, hint, label, msg, actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);

    const fullName = () => cleanFileName(input.value, suggested);
    const setMsg = (text, bad) => { msg.textContent = text; msg.classList.toggle('bad', !!bad); };
    const setBusy = (on) => { [input, browse, quick, cancel].forEach((n) => { n.disabled = on; }); };

    let closed = false;
    function finish(saved) { // saved = { name, where } or false
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      if (opener && typeof opener.focus === 'function') opener.focus();
      resolve(saved);
    }
    function onKey(e) { // runs before the page's other Esc / Tab handlers
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); return; }
      if (e.key !== 'Tab') return;
      const list = [input, ...(canBrowse ? [browse] : []), quick, cancel].filter((n) => !n.disabled);
      if (!list.length) return;
      const first = list[0];
      const last = list[list.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    quick.addEventListener('click', () => { const saved = fullName(); saveToDownloads(blob, saved); finish({ name: saved, where: 'Saved in your Downloads folder' }); });
    cancel.addEventListener('click', () => finish(false));
    browse.addEventListener('click', async () => {
      let handle;
      try { // the folder window of Windows: pick the folder, change the name if wanted
        handle = await window.showSaveFilePicker({
          suggestedName: fullName(),
          types: [{ description: 'Excel workbook', accept: { [XLSX_TYPE]: ['.xlsx'] } }],
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return; // closed the folder window: stay here
        setMsg('Could not open the folder window: ' + (err && err.message), true);
        return;
      }
      try {
        setBusy(true);
        const writer = await handle.createWritable();
        await writer.write(blob);
        await writer.close();
        finish({ name: handle.name, where: 'Saved in the folder you chose' }); // the window closes at once; the card says it is done
      } catch (err) {
        setBusy(false);
        setMsg('Could not save the file: ' + (err && err.message), true);
      }
    });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); (canBrowse ? browse : quick).click(); } });
    document.addEventListener('keydown', onKey, true);
    input.focus();
    input.select();
  });
}

async function downloadExcel(url, fetchOptions, fallbackName, button, showError) {
  button.disabled = true;
  button.classList.add('busy'); // the icon bobs up and down while the file is being prepared
  showError('');
  let blob = null;
  let name = fallbackName;
  try {
    const response = await fetch(url, fetchOptions);
    if (!response.ok) {
      let message = 'The server does not have the download feature yet. Put the newest server.js and excel.js in the DF_ACAPL folder, then restart it.';
      try { message = (await response.json()).error || message; } catch (err) { /* an old server answers with a web page */ }
      throw new Error(message);
    }
    blob = await response.blob();
    const named = (response.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    if (named) name = named[1];
  } catch (err) {
    showError('Could not download: ' + err.message);
  } finally {
    button.disabled = false;
    button.classList.remove('busy');
  }
  if (!blob) return;
  try {
    const saved = await saveWithDialog(blob, name); // rename + choose the folder
    if (saved) showDownloadToast(saved); // the window is gone: show the "Download Complete" card
  } catch (err) {
    showError('Could not save: ' + err.message);
  }
}

// Under the table: every project that matches the filters now (no filters = the whole table).
document.getElementById('table-download').addEventListener('click', (e) => {
  downloadExcel(
    '/api/export/table',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(currentFilters()) },
    'Adarsha_Projects.xlsx',
    e.currentTarget,
    (text) => { if (text) setStatus(text, true); }
  );
});

// In the details box: only the project that is selected.
document.getElementById('details-download').addEventListener('click', (e) => {
  if (!selectedRow || !settings) return;
  const { year, acaRef } = settings.columns;
  const query = new URLSearchParams({ year: selectedRow[year] ?? '', acaRef: selectedRow[acaRef] ?? '' }).toString();
  const msg = document.getElementById('details-download-msg');
  downloadExcel('/api/export/project?' + query, {}, 'project.xlsx', e.currentTarget, (text) => { msg.textContent = text; });
});

// ---------- Date and time in the header ----------
function updateClock() {
  const now = new Date();
  document.getElementById('clock-date').textContent =
    now.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
  document.getElementById('clock-time').textContent =
    now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
}
updateClock();
setInterval(updateClock, 1000);

// ---------- Tabs: Projects / Entry / Custom ----------
async function showTab(name) {
  const toEntry = name === 'entry';
  const toCustom = name === 'custom';
  document.querySelector('.page').classList.toggle('hidden', toEntry || toCustom);
  entryUI.view.classList.toggle('hidden', !toEntry);
  customUI.view.classList.toggle('hidden', !toCustom);
  [['tab-projects', !toEntry && !toCustom], ['tab-entry', toEntry], ['tab-custom', toCustom]].forEach(([id, on]) => {
    const tab = document.getElementById(id);
    tab.classList.toggle('active', on);
    tab.setAttribute('aria-selected', String(on));
  });
  hideFull();
  closeAllPanels();
  if (toEntry) {
    if (!entry.token) entryShowLock(); // not unlocked yet: show the password box
    else if (!entry.ready) await entryInit();
  }
  if (toCustom) customStart();
}

// ---------- Entry tab: add, update and delete projects ----------
const entryUI = {
  view: document.getElementById('entry-view'),
  year: document.getElementById('entry-year'),
  ref: document.getElementById('entry-ref'),
  refs: document.getElementById('entry-refs'),
  load: document.getElementById('entry-load'),
  title: document.getElementById('entry-form-title'),
  msg: document.getElementById('entry-msg'),
  fields: document.getElementById('entry-fields'),
  add: document.getElementById('entry-add'),
  update: document.getElementById('entry-update'),
  del: document.getElementById('entry-delete'),
  clear: document.getElementById('entry-clear'),
};
// mode is 'new' (adding) or 'edit' (a loaded project); key says which row is being edited.
// token is the secret code given after the right password; pending is a project waiting to be opened.
const entry = { ready: false, mode: 'new', key: null, inputs: new Map(), token: '', pending: null };

const lockUI = {
  card: document.getElementById('entry-lock'),
  content: document.getElementById('entry-content'),
  msg: document.getElementById('entry-lock-msg'),
  password: document.getElementById('entry-password'),
  unlock: document.getElementById('entry-unlock'),
};
let lockTimer = null; // the countdown shown after too many wrong passwords

// Turns seconds into minutes + seconds, e.g. 1799 -> "29 min 59 sec", 45 -> "45 sec".
function formatWait(total) {
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return minutes > 0 ? `${minutes} min ${String(secs).padStart(2, '0')} sec` : `${secs} sec`;
}

// Blocks the password box and counts down the time on the screen (minutes and seconds).
function entryStartCountdown(seconds) {
  clearInterval(lockTimer);
  let left = Math.max(1, Math.ceil(seconds));
  lockUI.password.disabled = true;
  lockUI.unlock.disabled = true;
  lockUI.password.value = '';
  const show = () => {
    lockUI.msg.textContent = `Too many wrong passwords. Try again in ${formatWait(left)}.`;
    lockUI.msg.className = 'error';
  };
  show();
  lockTimer = setInterval(() => {
    left -= 1;
    if (left > 0) return show();
    clearInterval(lockTimer);
    lockTimer = null;
    lockUI.password.disabled = false;
    lockUI.unlock.disabled = false;
    lockUI.msg.textContent = 'You can try again now.';
    lockUI.msg.className = '';
    lockUI.password.focus();
  }, 1000);
}

// If this computer is still blocked (for example the page was reloaded), show the countdown again.
async function entryCheckBlock() {
  try {
    const data = await getJSON('/api/entry/lockstatus');
    if (data.retryAfter > 0) entryStartCountdown(data.retryAfter);
  } catch (err) { /* nothing to show */ }
}

function entryShowLock(message = '') {
  entry.token = '';
  entry.ready = false;
  lockUI.content.classList.add('hidden');
  lockUI.card.classList.remove('hidden');
  lockUI.msg.textContent = message;
  lockUI.msg.className = message ? 'error' : '';
  lockUI.password.value = '';
  entryClearFields();                 // nothing typed stays on screen while locked
  entry.key = null;
  entryUI.ref.value = '';
  entrySetMode('new');
  if (!entryUI.view.classList.contains('hidden')) lockUI.password.focus();
  entryCheckBlock();
}

async function entryUnlock() {
  const password = lockUI.password.value;
  if (!password) { lockUI.msg.textContent = 'Type the password first.'; lockUI.msg.className = 'error'; return; }
  try {
    const data = await postJSON('/api/entry/login', { password });
    entry.token = data.token;
    lockUI.password.value = '';
    lockUI.msg.textContent = '';
    lockUI.card.classList.add('hidden');
    lockUI.content.classList.remove('hidden');
    await entryInit();
    await entryRunPending();
  } catch (err) {
    if (err.retryAfter) return entryStartCountdown(err.retryAfter);
    lockUI.msg.textContent = err.message;
    lockUI.msg.className = 'error';
    lockUI.password.value = '';
  }
}

async function entryLockNow() {
  try { await postJSON('/api/entry/logout', {}); } catch (err) { /* locking on this page is what matters */ }
  entry.pending = null;
  entryShowLock('Entry is locked.');
}


function entryMessage(text, isError = false) {
  entryUI.msg.textContent = text;
  entryUI.msg.className = isError ? 'error' : '';
}

function entrySetMode(mode, ref) {
  if (typeof entryHideDeleteBox === 'function') entryHideDeleteBox();
  entry.mode = mode;
  const editing = mode === 'edit';
  entryUI.title.textContent = editing ? 'Edit project ' + ref : 'New project';
  entryUI.add.classList.toggle('hidden', editing);
  entryUI.update.classList.toggle('hidden', !editing);
  entryUI.del.classList.toggle('hidden', !editing);
  entryUI.year.disabled = editing; // the year of a loaded project cannot be changed
}

// Builds one box per database column (read from MySQL, so it always matches).
async function entryBuildFields() {
  const data = await getJSON('/api/entry/columns?year=' + encodeURIComponent(entryUI.year.value));
  entryUI.fields.innerHTML = '';
  entry.inputs.clear();
  data.columns.forEach((col) => {
    if (col.auto) return; // MySQL fills these in itself
    const wrap = document.createElement('label');
    wrap.className = 'entry-field' + (col.kind === 'longtext' ? ' wide' : '');
    const name = document.createElement('span');
    const listed = settings.listColumns.find((c) => c.column === col.name); // use the table's own heading if it has one
    name.textContent = (listed ? listed.label : prettyLabel(col.name)) + (col.required ? ' *' : '');
    let input;
    let live = null; // a small line under the box (money boxes show the amount in Indian format)
    if (col.kind === 'enum') {
      // A dropdown: only the listed choices can be picked. The empty line means "not set".
      input = document.createElement('select');
      [['', '(not set)'], ...col.options.map((o) => [o, o])].forEach(([value, text]) => {
        const opt = document.createElement('option');
        opt.value = value;
        opt.textContent = text;
        input.appendChild(opt);
      });
    } else if (col.kind === 'longtext') {
      input = document.createElement('textarea');
      input.rows = 3;
    } else {
      input = document.createElement('input');
      input.type = { number: 'number', money: 'number', date: 'date', datetime: 'datetime-local' }[col.kind] || 'text';
      if (col.kind === 'number') input.step = 'any';
      if (col.kind === 'money') { // an amount: digits only, never negative, 2 decimals
        input.min = '0';
        input.step = '0.01';
        input.inputMode = 'decimal';
        input.placeholder = '0.00';
        live = document.createElement('small');
        live.className = 'entry-live';
        input.addEventListener('input', () => {
          const n = Number(input.value);
          live.textContent = input.value !== '' && Number.isFinite(n) ? '₹ ' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 }) : '';
        });
      }
      if (col.suggest) { // text, with the names already in the database offered while typing
        input.setAttribute('list', 'entry-suggest-' + col.suggest);
        input.autocomplete = 'off';
      }
    }
    input.dataset.kind = col.kind;
    if (live) input.dataset.live = '1';
    input.dataset.initial = '';
    wrap.append(name, input);
    if (live) wrap.appendChild(live);
    entryUI.fields.appendChild(wrap);
    entry.inputs.set(col.name, { col, input });
  });
  entryFillSuggestions();
}

// The names offered while typing in the Incharge / Customer boxes.
entry.lists = {};
function entryFillSuggestions() {
  ['incharge', 'customer'].forEach((key) => {
    let list = document.getElementById('entry-suggest-' + key);
    if (!list) {
      list = document.createElement('datalist');
      list.id = 'entry-suggest-' + key;
      entryUI.fields.parentNode.appendChild(list);
    }
    list.innerHTML = '';
    (entry.lists[key] || []).forEach((name) => {
      const opt = document.createElement('option');
      opt.value = name;
      list.appendChild(opt);
    });
  });
}

// MySQL value -> text for the box
function entryToInput(col, value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (col.kind === 'datetime') text = text.replace(' ', 'T').slice(0, 16);
  if (col.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(text)) text = '';
  return text;
}

function entryFill(row) {
  entry.inputs.forEach(({ col, input }) => {
    const text = entryToInput(col, row[col.name]);
    // A dropdown must show what is already saved, even if it is not in the list of choices
    // (old data such as "Completed 30/08/2022"): it is added as an extra line for this project only.
    if (input.tagName === 'SELECT' && text && ![...input.options].some((o) => o.value === text)) {
      const extra = document.createElement('option');
      extra.value = text;
      extra.textContent = text;
      extra.dataset.extra = '1';
      input.appendChild(extra);
    }
    input.value = text;
    input.dataset.initial = input.value; // remembered, so an update only sends what you changed
    if (input.dataset.live) input.dispatchEvent(new Event('input')); // refresh the Indian-format line
  });
}

function entryClearFields() {
  entry.inputs.forEach(({ input }) => {
    input.querySelectorAll && input.querySelectorAll('option[data-extra]').forEach((o) => o.remove());
    input.value = '';
    input.dataset.initial = '';
    if (input.dataset.live) input.dispatchEvent(new Event('input'));
  });
}

// The values to send: when adding, every filled box; when updating, only boxes you changed.
function entryCollect(onlyChanged) {
  const values = {};
  entry.inputs.forEach(({ col, input }) => {
    const v = input.value;
    if (onlyChanged ? v !== input.dataset.initial : v.trim() !== '') values[col.name] = v;
  });
  return values;
}

function entryReset() {
  entryClearFields();
  entry.key = null;
  entryUI.ref.value = '';
  entrySetMode('new');
}

// The ACA Ref No suggestions (from ALL years, so any project can be found from here).
async function entryLoadRefs() {
  try {
    const data = await postJSON('/api/options', {});
    entry.lists = { incharge: data.incharge || [], customer: data.customer || [] };
    entryFillSuggestions();
    entryUI.refs.innerHTML = '';
    data.acaRef.forEach((ref) => {
      const opt = document.createElement('option');
      opt.value = ref;
      entryUI.refs.appendChild(opt);
    });
  } catch (err) { /* suggestions are optional */ }
}

async function entryInit() {
  try {
    entryUI.year.innerHTML = '';
    (settings.years || []).forEach((y) => {
      const opt = document.createElement('option');
      opt.value = y;
      opt.textContent = y;
      entryUI.year.appendChild(opt);
    });
    await entryBuildFields();
    entryLoadRefs();
    entrySetMode('new');
    entry.ready = true;
  } catch (err) {
    entryMessage('Could not open the entry form: ' + err.message, true);
  }
}

async function entryAdd() {
  const values = entryCollect(false);
  if (Object.keys(values).length === 0) return entryMessage('Fill in at least one box first.', true);
  try {
    await postJSON('/api/entry/add', { year: entryUI.year.value, values });
    const ref = values[settings.columns.acaRef] || '';
    entryClearFields();
    entryMessage(`Project ${ref} was added to ${entryUI.year.value}. It now shows on the Projects tab.`.replace('  ', ' '));
    entryLoadRefs();
    refresh(); // update the Projects tab
  } catch (err) {
    entryMessage('Could not add the project: ' + err.message, true);
  }
}

// When an ACA Ref No is typed or picked, switch the Year box to the year that project belongs to.
// If the same ref exists in several years, the year already chosen is kept when it is one of them.
async function entrySyncYear(ref) {
  if (!ref) return;
  try {
    const data = await postJSON('/api/options', { acaRef: [ref] });
    const years = data.year || [];
    if (years.length === 0 || years.includes(entryUI.year.value)) return; // unknown ref (new project) or already right
    entryUI.year.value = years[0]; // newest year first
    await entryBuildFields();      // the form boxes follow the year's table
    if (years.length > 1) entryMessage(`${ref} exists in ${years.join(', ')}. Showing ${years[0]}; change the Year box to pick another.`);
  } catch (err) { /* the Load button shows any real problem */ }
}

async function entryLoad() {
  const ref = entryUI.ref.value.trim();
  if (!ref) { entryMessage('Type or pick an ACA Ref No first.', true); return false; }
  await entrySyncYear(ref);
  try {
    const data = await getJSON(
      '/api/entry/load?year=' + encodeURIComponent(entryUI.year.value) + '&acaRef=' + encodeURIComponent(ref)
    );
    entryFill(data.row);
    entry.key = data.key;
    entrySetMode('edit', ref);
    entryMessage('Project loaded. Change what you need, then click Update project.');
    return true;
  } catch (err) {
    entryMessage(err.message, true);
    return false;
  }
}

async function entryUpdate() {
  const values = entryCollect(true);
  if (Object.keys(values).length === 0) return entryMessage('There are no changes to save.', true);
  try {
    await postJSON('/api/entry/update', { year: entryUI.year.value, key: entry.key, values });
    const refColumn = settings.columns.acaRef;
    if (values[refColumn] !== undefined) entryUI.ref.value = values[refColumn].trim();
    refresh(); // update the Projects tab
    entryLoadRefs();
    if (await entryLoad()) entryMessage('Project updated. The Projects tab shows the change too.');
  } catch (err) {
    entryMessage('Could not update the project: ' + err.message, true);
  }
}

// Deleting asks for confirmation ON THIS SCREEN (a red box under the buttons), not in a browser pop-up.
let deleteBox = null;

function entryHideDeleteBox() {
  if (deleteBox) { deleteBox.remove(); deleteBox = null; }
  [entryUI.add, entryUI.update, entryUI.del, entryUI.clear].forEach((b) => { b.disabled = false; });
}

function entryAskDelete() {
  if (deleteBox) return;
  const ref = entryUI.ref.value.trim();
  const valueOf = (column) => {
    const box = entry.inputs.get(column);
    return box && box.input && box.input.value ? String(box.input.value).trim() : '';
  };
  const facts = [
    ['ACA Ref No', ref],
    ['Year', entryUI.year.value],
    ['Customer', valueOf(settings.columns.customer)],
    ['Incharge', valueOf(settings.columns.incharge)],
    ['Value (INR)', valueOf(settings.totalColumn)],
  ].filter(([, v]) => v);

  deleteBox = document.createElement('div');
  deleteBox.className = 'delete-confirm';
  deleteBox.setAttribute('role', 'alertdialog');
  deleteBox.setAttribute('aria-label', 'Confirm delete');
  const title = document.createElement('h4');
  title.textContent = 'Are you sure you want to delete this project?';
  const list = document.createElement('dl');
  facts.forEach(([name, value]) => {
    const dt = document.createElement('dt'); dt.textContent = name;
    const dd = document.createElement('dd'); dd.textContent = value;
    list.append(dt, dd);
  });
  const warn = document.createElement('p');
  warn.className = 'delete-warn';
  warn.textContent = 'This cannot be undone.';
  const row = document.createElement('div');
  row.className = 'entry-actions';
  const yes = document.createElement('button');
  yes.type = 'button';
  yes.className = 'btn btn-delete-yes';
  yes.textContent = 'Yes, delete this project';
  const no = document.createElement('button');
  no.type = 'button';
  no.className = 'btn';
  no.textContent = 'No, keep it';
  row.append(no, yes);
  deleteBox.append(title, list, warn, row);
  entryUI.del.closest('.entry-actions').after(deleteBox);
  // While the question is open the other buttons wait, so nothing else is changed by mistake.
  [entryUI.add, entryUI.update, entryUI.del, entryUI.clear].forEach((b) => { b.disabled = true; });
  no.addEventListener('click', () => { entryHideDeleteBox(); entryMessage('Delete cancelled. The project was not changed.'); });
  yes.addEventListener('click', () => entryDelete(yes));
  no.focus(); // the safe answer is the one under the keyboard
  deleteBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

async function entryDelete(yesButton) {
  const ref = entryUI.ref.value.trim();
  if (yesButton) { yesButton.disabled = true; yesButton.textContent = 'Deleting...'; }
  try {
    await postJSON('/api/entry/delete', { year: entryUI.year.value, key: entry.key });
    entryHideDeleteBox();
    entryReset();
    entryMessage(`Project ${ref} was deleted.`);
    entryLoadRefs();
    refresh(); // update the Projects tab
  } catch (err) {
    entryHideDeleteBox();
    entryMessage('Could not delete the project: ' + err.message, true);
  }
}

entryUI.add.addEventListener('click', entryAdd);
entryUI.update.addEventListener('click', entryUpdate);
entryUI.del.addEventListener('click', entryAskDelete);
entryUI.load.addEventListener('click', entryLoad);
entryUI.ref.addEventListener('keydown', (e) => { if (e.key === 'Enter') entryLoad(); });
// Picking a ref from the list (or leaving the box after typing) updates the Year box straight away.
entryUI.ref.addEventListener('change', () => entrySyncYear(entryUI.ref.value.trim()));
entryUI.clear.addEventListener('click', () => { entryReset(); entryMessage(''); });
entryUI.year.addEventListener('change', async () => {
  await entryBuildFields();
  entryLoadRefs();
});
document.addEventListener('keydown', (e) => { // Esc answers "No" to the delete question
  if (e.key === 'Escape' && deleteBox) { entryHideDeleteBox(); entryMessage('Delete cancelled. The project was not changed.'); }
});
document.getElementById('tab-projects').addEventListener('click', () => showTab('projects'));
document.getElementById('tab-entry').addEventListener('click', () => showTab('entry'));
document.getElementById('tab-custom').addEventListener('click', () => showTab('custom'));

// The "Edit" button in the details box opens that project in the Entry tab.
async function entryRunPending() {
  const row = entry.pending;
  entry.pending = null;
  if (!row) return;
  const year = row[settings.columns.year];
  if (entryUI.year.value !== year) {
    entryUI.year.value = year;
    await entryBuildFields();
    entryLoadRefs();
  }
  entryUI.ref.value = row[settings.columns.acaRef] || '';
  await entryLoad();
}

document.getElementById('details-edit').addEventListener('click', async () => {
  if (!selectedRow) return;
  entry.pending = selectedRow;       // opened after the password, if it is still needed
  await showTab('entry');
  if (entry.token) await entryRunPending();
});

document.getElementById('entry-unlock').addEventListener('click', entryUnlock);
lockUI.password.addEventListener('keydown', (e) => { if (e.key === 'Enter') entryUnlock(); });
document.getElementById('entry-lockbtn').addEventListener('click', entryLockNow);

// ---------- Custom tab: ask for a report in plain words ----------
// The chat box sends the request to /api/report. The server answers with the chosen columns and the matching rows;
// each answer is drawn here as a small table with its own Download button. The messages live only on this page (a reload clears them), but the recent questions are remembered (see Chat history below).
const customUI = {
  view: document.getElementById('custom-view'),
  chat: document.getElementById('custom-chat'),
  form: document.getElementById('custom-form'),
  input: document.getElementById('custom-input'),
  send: document.getElementById('custom-send'),
  clear: document.getElementById('custom-clear'),
};
let customStarted = false;
const CUSTOM_EXAMPLES = [
  'customer, value and billed of tata',
  'incharge and unbilled value expiring next month',
  'all columns of completed projects',
  'customer, po expiry date for FY 2025-26 with value above 50 lakhs',
];
const DOWNLOAD_ICON = '<svg class="dl-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11"/><path d="M7.5 10.5 12 15l4.5-4.5"/><path d="M5 19.5h14"/></svg><span>Download</span>';

// ---------- Chat history: the last requests are remembered in this browser (questions only, not results) ----------
// Clicking one runs it again against today's data. Stored with localStorage; if the browser blocks it, history simply stays off.
const HISTORY_KEY = 'acapl_custom_history';
const HISTORY_MAX = 12;
let historyHost = null; // the column on the left of the Custom tab that lists the recent requests

function historyLoad() {
  try {
    const list = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(list) ? list.filter((q) => typeof q === 'string' && q).slice(0, HISTORY_MAX) : [];
  } catch (err) { return []; }
}
function historySave(list) {
  try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, HISTORY_MAX))); } catch (err) { /* history off */ }
}
function historyAdd(question) {
  const key = question.toLowerCase();
  historySave([question, ...historyLoad().filter((q) => q.toLowerCase() !== key)]); // newest first, no repeats
  historyRender();
}
// The history is a column on the LEFT of the Custom tab (like the chat list in Claude): a "New chat" button,
// then the recent requests, newest first. Click one to run it again; the x removes just that one.
function historyRender() {
  if (!historyHost) {
    historyHost = document.createElement('aside');
    historyHost.className = 'chat-side';
    historyHost.setAttribute('aria-label', 'Chat history');
    customUI.view.insertBefore(historyHost, customUI.view.firstChild);
  }
  const list = historyLoad();
  historyHost.textContent = '';

  const fresh = document.createElement('button');
  fresh.type = 'button';
  fresh.className = 'chat-side-new';
  fresh.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>New chat</span>'; // fixed text only
  fresh.addEventListener('click', () => customUI.clear.click());

  const label = document.createElement('div');
  label.className = 'chat-side-label';
  label.textContent = 'Recents';

  const items = document.createElement('div');
  items.className = 'chat-side-list';
  if (!list.length) {
    const none = document.createElement('p');
    none.className = 'chat-side-empty';
    none.textContent = 'Your requests will appear here.';
    items.appendChild(none);
  }
  list.forEach((text) => {
    const row = document.createElement('div');
    row.className = 'chat-side-row';
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'chat-side-item';
    open.textContent = text;
    open.title = text;
    open.addEventListener('click', () => { customUI.input.value = text; customUI.form.requestSubmit(); });
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chat-side-del';
    del.title = 'Remove from history';
    del.setAttribute('aria-label', 'Remove from history: ' + text);
    del.textContent = '\u00d7';
    del.addEventListener('click', () => { historySave(historyLoad().filter((q) => q !== text)); historyRender(); });
    row.append(open, del);
    items.appendChild(row);
  });

  historyHost.append(fresh, label, items);
  if (list.length) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'chat-side-clear';
    clear.textContent = 'Clear history';
    clear.addEventListener('click', () => { historySave([]); historyRender(); });
    historyHost.appendChild(clear);
  }
}

function customAdd(kind) {
  const box = document.createElement('div');
  box.className = 'chat-msg ' + kind;
  customUI.chat.appendChild(box);
  return box;
}

function customLine(parent, text, className) {
  const line = document.createElement('p');
  line.className = className;
  line.textContent = text;
  parent.appendChild(line);
  return line;
}

function customIntro() {
  const box = customAdd('bot');
  customLine(box, 'Tell me which columns you want and which projects. I will make a report with just those columns. Try one of these:', 'chat-line');
  const chips = document.createElement('div');
  chips.className = 'chat-chips';
  CUSTOM_EXAMPLES.forEach((text) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chat-chip';
    chip.textContent = text;
    chip.addEventListener('click', () => { customUI.input.value = text; customUI.form.requestSubmit(); });
    chips.appendChild(chip);
  });
  box.appendChild(chips);
}

function customStart() {
  if (!customStarted) { customStarted = true; customIntro(); }
  customUI.input.focus();
}

// One answer: how many projects, what was understood, the table, and the Download button.
function customRenderReport(box, r) {
  const shown = r.rows.length;
  const title = r.count === 1 ? '1 project' : r.count + ' projects';
  customLine(box, title + (r.truncated ? ` (the first ${shown} are shown here; the Excel file has all of them)` : ''), 'chat-title');
  customLine(box, r.summary, 'chat-small');
  if ((r.notes || []).length) customLine(box, r.notes.join(' '), 'chat-small chat-note');
  if (!shown) { customLine(box, 'No project matches these conditions.', 'chat-line'); return; }

  const wrap = document.createElement('div');
  wrap.className = 'chat-table-wrap';
  const table = document.createElement('table');
  table.className = 'report-table';
  const headRow = table.createTHead().insertRow();
  r.columns.forEach((c) => {
    const th = document.createElement('th');
    th.textContent = c.label;
    if (c.type === 'money') th.className = 'num';
    headRow.appendChild(th);
  });
  const body = table.createTBody();
  r.rows.forEach((row) => {
    const tr = body.insertRow();
    r.columns.forEach((c) => {
      const td = tr.insertCell();
      const text = formatValue(row[c.column], c.type);
      td.textContent = text;
      td.title = text;
      if (c.type === 'money') td.className = 'num';
    });
  });
  if (r.columns.some((c) => c.type === 'money')) { // Total row for the money columns (all matching projects)
    const foot = table.createTFoot().insertRow();
    const firstText = r.columns.findIndex((c) => c.type !== 'money');
    r.columns.forEach((c, i) => {
      const td = foot.insertCell();
      if (c.type === 'money') {
        td.className = 'num';
        td.textContent = (Number((r.totals || {})[c.column]) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
      } else if (i === firstText) td.textContent = 'Total';
    });
  }
  wrap.appendChild(table);
  box.appendChild(wrap);

  const actions = document.createElement('div');
  actions.className = 'chat-actions';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn';
  button.title = 'Download this report (Excel)';
  button.innerHTML = DOWNLOAD_ICON; // fixed text only, no data from the database
  const problem = document.createElement('span');
  problem.className = 'chat-error';
  problem.setAttribute('role', 'status');
  button.addEventListener('click', () => {
    downloadExcel(
      '/api/export/report',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ filters: r.filters, columns: r.columns.map((c) => c.column) }) },
      'Adarsha_Report.xlsx',
      button,
      (text) => { problem.textContent = text; }
    );
  });
  actions.append(button, problem);
  box.appendChild(actions);
}

historyRender(); // draw the history column (left side of the Custom tab) when the page loads

customUI.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const question = customUI.input.value.trim();
  if (!question) return;
  customUI.input.value = '';
  customAdd('user').textContent = question;
  const answer = customAdd('bot');
  answer.classList.add('pending');
  answer.textContent = 'Preparing the report...';
  customUI.chat.scrollTop = customUI.chat.scrollHeight;
  customUI.send.disabled = true;
  customUI.input.disabled = true;
  try {
    const r = await postJSON('/api/report', { question });
    answer.classList.remove('pending');
    answer.textContent = '';
    if (r.empty) customLine(answer, (r.notes || []).join(' ') || 'I could not understand that.', 'chat-line');
    else { customRenderReport(answer, r); historyAdd(question); }
  } catch (err) {
    answer.classList.remove('pending');
    answer.classList.add('error');
    answer.textContent = 'Could not make the report: ' + err.message;
  } finally {
    customUI.send.disabled = false;
    customUI.input.disabled = false;
    customUI.input.focus();
    customUI.chat.scrollTop = Math.max(0, answer.offsetTop - 8); // the start of the new answer
  }
});

customUI.clear.addEventListener('click', () => {
  customUI.chat.textContent = '';
  customIntro();
  customUI.input.focus();
});

// ---------- Keep the filter column just under the pinned header ----------
function setTopHeight() {
  const bar = document.querySelector('.sticky-top');
  document.documentElement.style.setProperty('--top-h', bar.offsetHeight + 'px');
}
setTopHeight();
window.addEventListener('resize', setTopHeight);
window.addEventListener('load', setTopHeight);

// ---------- Start ----------
FILTERS.forEach(buildMultiSelect);
[el.expiryFrom, el.expiryTo].forEach((input) => input.addEventListener('change', selectionChanged));
[el.amountMin, el.amountMax].forEach((input) => input.addEventListener('input', selectionChanged));
el.amountColumn.addEventListener('change', selectionChanged);

// The Amount filter's column box lists the money columns from config.js (Value, Billed, Unbilled).
function buildAmountSelect() {
  el.amountColumn.innerHTML = '';
  settings.listColumns.filter((c) => c.type === 'money').forEach((c) => {
    const opt = document.createElement('option');
    opt.value = c.column;
    opt.textContent = c.label;
    el.amountColumn.appendChild(opt);
  });
}

// Clicking anywhere outside a dropdown, or pressing Esc, closes it.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.ms')) closeAllPanels();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeAllPanels(); hideFull(); }
});

el.reset.addEventListener('click', () => {
  FILTERS.forEach(({ key }) => {
    state[key] = [];
    boxes[key].search.value = '';
  });
  el.expiryFrom.value = '';
  el.expiryTo.value = '';
  el.amountColumn.selectedIndex = 0;
  el.amountMin.value = '';
  el.amountMax.value = '';
  el.search.value = '';
  closeAllPanels();
  el.details.classList.add('hidden');
  refresh();
});

(async function start() {
  try {
    settings = await getJSON('/api/config');
    renderHeader();
    buildAmountSelect();
    refresh();
  } catch (err) {
    setStatus('Could not reach the server: ' + err.message, true);
  }
})();
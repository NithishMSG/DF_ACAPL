// ---------- Page elements ----------
const el = {
  reset: document.getElementById('reset'),
  status: document.getElementById('status'),
  thead: document.querySelector('#projects thead'),
  tbody: document.querySelector('#projects tbody'),
  tfoot: document.querySelector('#projects tfoot'),
  colgroup: document.querySelector('#projects colgroup'),
  expiryFrom: document.getElementById('expiryFrom'),
  expiryTo: document.getElementById('expiryTo'),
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
  { key: 'acaRef', allText: 'All ACA refs' },
  { key: 'year', allText: 'All years' },
  { key: 'incharge', allText: 'All incharges' },
  { key: 'customer', allText: 'All customers' },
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

function prettyLabel(columnName) {
  return columnName.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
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

// Redraws one dropdown: its button text, "Select all" box and option list.
function renderDropdown(filter) {
  const box = boxes[filter.key];
  const chosen = new Set(state[filter.key]);
  const shown = visibleOptions(filter);

  const scrollTop = box.list.scrollTop;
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
    name.textContent = formatValue(value);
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

  const tickedShown = shown.filter((v) => chosen.has(v)).length;
  box.allBox.checked = shown.length > 0 && tickedShown === shown.length;
  box.allBox.indeterminate = tickedShown > 0 && tickedShown < shown.length;

  const count = state[filter.key].length;
  const total = options[filter.key].length;
  if (count === 0 || count === total) box.text.textContent = filter.allText;
  else if (count === 1) box.text.textContent = formatValue(state[filter.key][0]);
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
    renderTable(data.rows, data.count, data.total);
    renderPanels(data);
  } catch (err) {
    setStatus('Could not load data: ' + err.message, true);
  }
}

// ---------- Full text of a shortened cell ----------
let bubble = null;

function hideFull() {
  if (bubble) { bubble.remove(); bubble = null; }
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
document.addEventListener('click', (e) => { if (!e.target.closest('td.long')) hideFull(); });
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
    th.textContent = c.label;
    row.appendChild(th);
  });
  el.thead.innerHTML = '';
  el.thead.appendChild(row);
}

function renderTable(rows, count, total) {
  el.tbody.innerHTML = '';
  const fragment = document.createDocumentFragment();

  rows.forEach((row) => {
    const tr = document.createElement('tr');
    tr.tabIndex = 0; // lets keyboard users reach the row
    settings.listColumns.forEach((c) => {
      const td = document.createElement('td');
      const full = formatValue(row[c.column], c.type);
      if (full.length > MAX_CHARS) {
        // Show the first 13 characters and "..."; the full text appears on hover or click.
        td.textContent = full.slice(0, MAX_CHARS) + '...';
        td.className = 'long';
        td.addEventListener('mouseenter', () => showFull(td, full));
        td.addEventListener('mouseleave', hideFull);
        td.addEventListener('click', () => showFull(td, full));
      } else {
        td.textContent = full;
      }
      tr.appendChild(td);
    });
    const open = () => showDetails(row, tr);
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    fragment.appendChild(tr);
  });
  el.tbody.appendChild(fragment);

  // Total row under the table: the label in the first cell, the sum under the money column.
  const foot = document.createElement('tr');
  settings.listColumns.forEach((c, i) => {
    const td = document.createElement('td');
    if (i === 0) td.textContent = 'Total';
    if (c.column === settings.totalColumn) {
      td.textContent = total.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    }
    foot.appendChild(td);
  });
  el.tfoot.innerHTML = '';
  el.tfoot.appendChild(foot);

  if (rows.length === 0) {
    setStatus('No projects match these filters.');
  } else if (count > rows.length) {
    setStatus(`Showing the first ${rows.length} of ${count} projects (the Total covers all ${count}). Use the filters to narrow down.`);
  } else {
    setStatus(`Showing ${count} project${count === 1 ? '' : 's'}. Click a row to see its details.`);
  }
}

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

// "selected" is the clicked table row, if any: the chart then shows that project.
function renderPanels(data, selected) {
  lastData = data;
  const statusKey = settings.statusColumn;
  const selStatus = selected ? tidyStatus(selected[statusKey]) : null;
  el.chartFor.textContent = selected
    ? 'Selected project ' + selected[settings.columns.acaRef] + ' — procurement status: ' + selStatus + ' (highlighted in orange)'
    : describeScope(data);
  // Bar chart: one bar per status, "Not set" for projects with no status.
  // The bars are fixed (listed in config.js): every one is always shown, with 0 if
  // no project has that status. Statuses not in the list (e.g. MySE) are left out.
  const found = new Map();
  (data.statusCounts || []).forEach((c) => found.set(String(c.status).toLowerCase(), c.n));
  const names = settings.statusBars || ['Not set', 'Completed', 'ORDER CANCELLED', 'In progress'];
  const counts = names.map((name) => ({ status: name, n: found.get(name.toLowerCase()) || 0 }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  el.chart.innerHTML = '';
  counts.forEach((c) => {
    const row = document.createElement('div');
    row.className = 'bar-row';
    const label = document.createElement('span');
    label.className = 'bar-label';
    label.textContent = c.status;
    label.title = c.status;
    const track = document.createElement('div');
    track.className = 'bar-track';
    const bar = document.createElement('div');
    bar.className = 'bar' + (c.status === 'Not set' ? ' bar-empty' : '') + (selStatus && c.status.toLowerCase() === selStatus.toLowerCase() ? ' bar-selected' : '');
    bar.style.width = (c.n === 0 ? 0 : Math.max(2, (c.n / max) * 100)) + '%';
    track.appendChild(bar);
    const num = document.createElement('span');
    num.className = 'bar-num';
    num.textContent = c.n;
    row.append(label, track, num);
    el.chart.appendChild(row);
  });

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
  el.monthList.innerHTML = '';
  MONTHS.forEach((name, i) => {
    const cell = document.createElement('div');
    cell.className = 'month-cell' + (counts[i] > 0 ? ' has' : '');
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
const PIE_COLORS = ['#00008b', '#5662b8', '#acc4e6', '#d6e2f3'];

function renderPie(items) {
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
    svg.appendChild(shape);
    angle += slice;

    const li = document.createElement('li');
    const swatch = document.createElement('span');
    swatch.className = 'pie-swatch';
    swatch.style.background = color;
    const name = document.createElement('span');
    name.textContent = item.label;
    const pct = document.createElement('span');
    pct.className = 'pie-pct';
    pct.textContent = Math.round((item.value / total) * 100) + '%';
    li.append(swatch, name, pct);
    legend.appendChild(li);
  });
  el.pie.append(svg, legend);
}
renderPie(PIE_DATA);

// ---------- Details panel ----------
async function showDetails(row, tr) {
  selectedRow = row;
  document.querySelectorAll('tbody tr.selected').forEach((r) => r.classList.remove('selected'));
  tr.classList.add('selected');
  if (lastData) renderPanels(lastData, row);

  const { year, acaRef } = settings.columns;
  const query = new URLSearchParams({
    year: row[year] ?? '',
    acaRef: row[acaRef] ?? '',
  }).toString();

  el.detailsTitle.textContent = row[acaRef] || 'Project details';
  el.detailsBody.textContent = 'Loading...';
  el.details.classList.remove('hidden');

  try {
    const data = await getJSON('/api/project?' + query);
    el.detailsBody.innerHTML = '';
    data.rows.forEach((record) => {
      const box = document.createElement('div');
      box.className = 'record';
      Object.entries(record).forEach(([name, value]) => {
        const text = formatValue(value);
        if (text === '') return; // hide empty fields
        const field = document.createElement('div');
        field.className = 'field';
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
    el.detailsBody.textContent = 'Could not load details: ' + err.message;
  }
}

el.detailsClose.addEventListener('click', () => {
  if (lastData) renderPanels(lastData);
  el.details.classList.add('hidden');
  document.querySelectorAll('tbody tr.selected').forEach((r) => r.classList.remove('selected'));
});

// ---------- Excel downloads ----------
// Asks the server for an .xlsx file and saves it. The file name comes from the server.
async function downloadExcel(url, fetchOptions, fallbackName, button, showError) {
  const oldText = button.textContent;
  button.disabled = true;
  button.textContent = 'Preparing...';
  showError('');
  try {
    const response = await fetch(url, fetchOptions);
    if (!response.ok) {
      let message = 'The server does not have the download feature yet. Put the newest server.js and excel.js in the DF_ACAPL folder, then restart it.';
      try { message = (await response.json()).error || message; } catch (err) { /* an old server answers with a web page */ }
      throw new Error(message);
    }
    const blob = await response.blob();
    const named = (response.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = named ? named[1] : fallbackName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  } catch (err) {
    showError('Could not download: ' + err.message);
  } finally {
    button.disabled = false;
    button.textContent = oldText;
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

// ---------- Tabs: Projects / Entry ----------
async function showTab(name) {
  const toEntry = name === 'entry';
  document.querySelector('.page').classList.toggle('hidden', toEntry);
  entryUI.view.classList.toggle('hidden', !toEntry);
  [['tab-projects', !toEntry], ['tab-entry', toEntry]].forEach(([id, on]) => {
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
    if (col.kind === 'enum') {
      input = document.createElement('select');
      ['', ...col.options].forEach((o) => {
        const opt = document.createElement('option');
        opt.value = o;
        opt.textContent = o;
        input.appendChild(opt);
      });
    } else if (col.kind === 'longtext') {
      input = document.createElement('textarea');
      input.rows = 3;
    } else {
      input = document.createElement('input');
      input.type = { number: 'number', date: 'date', datetime: 'datetime-local' }[col.kind] || 'text';
      if (col.kind === 'number') input.step = 'any';
    }
    input.dataset.initial = '';
    wrap.append(name, input);
    entryUI.fields.appendChild(wrap);
    entry.inputs.set(col.name, { col, input });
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
    input.value = entryToInput(col, row[col.name]);
    input.dataset.initial = input.value; // remembered, so an update only sends what you changed
  });
}

function entryClearFields() {
  entry.inputs.forEach(({ input }) => {
    input.value = '';
    input.dataset.initial = '';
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

// The ACA Ref No suggestions for the chosen year.
async function entryLoadRefs() {
  try {
    const data = await postJSON('/api/options', { year: [entryUI.year.value] });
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

async function entryLoad() {
  const ref = entryUI.ref.value.trim();
  if (!ref) { entryMessage('Type or pick an ACA Ref No first.', true); return false; }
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

async function entryDelete() {
  const ref = entryUI.ref.value.trim();
  if (!window.confirm(`Delete project ${ref} from ${entryUI.year.value}?\n\nThis cannot be undone.`)) return;
  try {
    await postJSON('/api/entry/delete', { year: entryUI.year.value, key: entry.key });
    entryReset();
    entryMessage(`Project ${ref} was deleted.`);
    entryLoadRefs();
    refresh(); // update the Projects tab
  } catch (err) {
    entryMessage('Could not delete the project: ' + err.message, true);
  }
}

entryUI.add.addEventListener('click', entryAdd);
entryUI.update.addEventListener('click', entryUpdate);
entryUI.del.addEventListener('click', entryDelete);
entryUI.load.addEventListener('click', entryLoad);
entryUI.ref.addEventListener('keydown', (e) => { if (e.key === 'Enter') entryLoad(); });
entryUI.clear.addEventListener('click', () => { entryReset(); entryMessage(''); });
entryUI.year.addEventListener('change', async () => {
  await entryBuildFields();
  entryLoadRefs();
});
document.getElementById('tab-projects').addEventListener('click', () => showTab('projects'));
document.getElementById('tab-entry').addEventListener('click', () => showTab('entry'));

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

// Clicking anywhere outside a dropdown, or pressing Esc, closes it.
document.addEventListener('click', (e) => {
  if (!e.target.closest('.ms')) closeAllPanels();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAllPanels();
});

el.reset.addEventListener('click', () => {
  FILTERS.forEach(({ key }) => {
    state[key] = [];
    boxes[key].search.value = '';
  });
  el.expiryFrom.value = '';
  el.expiryTo.value = '';
  closeAllPanels();
  el.details.classList.add('hidden');
  refresh();
});

(async function start() {
  try {
    settings = await getJSON('/api/config');
    renderHeader();
    refresh();
  } catch (err) {
    setStatus('Could not reach the server: ' + err.message, true);
  }
})();
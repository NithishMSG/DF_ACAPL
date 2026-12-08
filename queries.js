// All the database questions live here. Values chosen in the dropdowns are
// always passed as "?" placeholders, never glued into the SQL text, which
// keeps the app safe from SQL injection.
const config = require('./config');

const { yearTables, columns, listColumns } = config;
const maxRows = Number(config.maxRows) || 1000;
const extraColumns = config.exportExtraColumns || [];
// Every money column that gets a total: the table's, plus money columns only in the details / Excel.
const allMoney = [...listColumns, ...extraColumns].filter((c) => c.type === 'money').map((c) => c.column);
// The dropdown filters, from the top of the filter panel downwards. Each dropdown only
// lists values that fit the dropdowns above it. (The PO expiry date is not a dropdown: it is
// a "from - to" date range, handled separately below.)
// 'procStatus' (Procurement Status) is last: it is a fixed list from config.js statusBars, not a column lookup.
const FILTER_KEYS = ['acaRef', 'year', 'incharge', 'customer', 'segment', 'procStatus'];
const escapeRegex = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Wraps a table/column name in backticks so MySQL reads it as a name.
function q(name) {
  return '`' + String(name).replace(/`/g, '``') + '`';
}

// ---------------------------------------------------------------------------
// Billed / Unbilled fill: when one of the two amounts is empty and the Value and the other one are there,
//   Unbilled = Value - Billed        and        Billed = Value - Unbilled   (never below 0).
// An amount that is stored is never changed, and when both are empty they stay empty.
// The three columns are found from config.js: totalColumn, and the money columns with "billed" / "unbilled" in the name.
// To switch this off, add  fillAmounts: false  to config.js.
// ---------------------------------------------------------------------------
const plainName = (n) => String(n).toLowerCase().replace(/[^a-z0-9]/g, '');
const moneyNames = [...listColumns, ...extraColumns].filter((c) => c.type === 'money').map((c) => c.column);
const unbilledCol = moneyNames.find((n) => plainName(n).includes('unbilled'));
const billedCol = moneyNames.find((n) => plainName(n).includes('billed') && n !== unbilledCol);
const valueCol = config.totalColumn;
const canFill = config.fillAmounts !== false && Boolean(unbilledCol && billedCol && valueCol) && !listColumns.some((c) => c.computed);

// The SQL for one column of the combined source (the Billed and Unbilled columns get the fill).
function columnSql(name) {
  if (!canFill || (name !== billedCol && name !== unbilledCol)) return q(name);
  const v = q(valueCol);
  const own = q(name);
  const other = q(name === billedCol ? unbilledCol : billedCol);
  return `CASE WHEN ${own} IS NOT NULL THEN ${own} WHEN ${v} IS NOT NULL AND ${other} IS NOT NULL THEN GREATEST(${v} - ${other}, 0) END AS ${own}`;
}

// The same fill for one row that was read from a year table (the details box and the one-project Excel).
function fillRow(row) {
  if (!canFill) return row;
  const num = (x) => (x === null || x === undefined || String(x).trim() === '' || !Number.isFinite(Number(x)) ? null : Number(x));
  const v = num(row[valueCol]);
  const b = num(row[billedCol]);
  const u = num(row[unbilledCol]);
  const money = (x) => (Math.round(Math.max(0, x) * 100) / 100).toFixed(2); // like the DECIMAL columns: "2000000.00"
  const out = { ...row };
  if (b === null && v !== null && u !== null) out[billedCol] = money(v - u);
  if (u === null && v !== null && b !== null) out[unbilledCol] = money(v - b);
  return out;
}

// The Billed Value / Unbilled Value columns are worked out here, not stored in MySQL:
// Billed Value = Value (INR) when the billed column says "Billed", otherwise empty.
// Unbilled Value = Value (INR) when it says "Unbilled", otherwise empty.
function computedSql() {
  const literal = (text) => "'" + String(text).trim().toLowerCase().replace(/\\/g, '\\\\').replace(/'/g, "''") + "'";
  const status = `LOWER(TRIM(${q(config.billedColumn)}))`;
  const amount = q(config.totalColumn);
  const wanted = { billed: config.billedText, unbilled: config.unbilledText };
  return listColumns
    .filter((c) => c.computed)
    .map((c) => `, CASE WHEN ${status} = ${literal(wanted[c.computed])} THEN ${amount} END AS ${q(c.column)}`)
    .join('');
}

// Every year lives in its own MySQL table, so we stack them into one combined
// "virtual table" with UNION ALL and add a "year" column to each. For three
// years it looks like:
//   SELECT '2025-26' AS `year`, `aca_ref_no`, ... FROM `backlog_2025_26`
//   UNION ALL SELECT '2024-25' AS `year`, `aca_ref_no`, ... FROM `backlog_2024_25`
// FAST WAY (used when config.js has `allView`): read the one big view ONCE and work out the year from the end of the
// Job-Code No. (ACAPL/78/14-15 -> 2014-15). The 18 year views are each built on that same view, and a view with a LIMIT line is
// rebuilt (with all its text-cleaning) every time it is mentioned, so the old way rebuilt it 18 times for every question.
// The rows and the years are exactly the same. Remove `allView` from config.js to go back to the old way.
const fastYears = Boolean(config.allView) && yearTables.length > 0 && yearTables.every((t) => /^20\d\d-\d\d$/.test(String(t.year)));

function combinedSource() {
  const names = [
    ...Object.values(columns), config.statusColumn, config.totalColumn,
    ...(config.billedColumn ? [config.billedColumn] : []), // only used by "computed" columns
    ...listColumns.filter((c) => !c.computed).map((c) => c.column),
    ...extraColumns.map((c) => c.column),
    ...(config.monthlyDateColumn ? [config.monthlyDateColumn] : []), // the date of the Charts tab line chart
  ];
  const cols = [...new Set(names)].filter((n) => n !== columns.year).map(columnSql).join(', ');
  const extra = computedSql(); // e.g. , CASE WHEN ... END AS `billed_value`
  if (fastYears) {
    const suffix = `SUBSTRING_INDEX(TRIM(${q(columns.acaRef)}), '/', -1)`;
    const wanted = yearTables.map((t) => "'" + String(t.year).slice(2) + "'").join(', ');
    return `(SELECT CONCAT('20', ${suffix}) AS ${q(columns.year)}, ${cols}${extra} FROM ${q(config.allView)} WHERE ${suffix} IN (${wanted})) AS combined`;
  }
  const selects = yearTables.map((t) => {
    const label = "'" + String(t.year).replace(/'/g, "''") + "'";
    return `SELECT ${label} AS ${q(columns.year)}, ${cols}${extra} FROM ${q(t.table)}`;
  });
  return '(' + selects.join(' UNION ALL ') + ') AS combined';
}

// The same combined source as above, but as a plain SELECT (no "AS combined") and with only the columns that are asked for.
// Used by the fast page queries below (a WITH ... AS (...) block).
function combinedSelect(names) {
  const cols = [...new Set(names)].filter((n) => n !== columns.year).map(columnSql).join(', ');
  if (fastYears) {
    const suffix = `SUBSTRING_INDEX(TRIM(${q(columns.acaRef)}), '/', -1)`;
    const wanted = yearTables.map((t) => "'" + String(t.year).slice(2) + "'").join(', ');
    return `SELECT CONCAT('20', ${suffix}) AS ${q(columns.year)}, ${cols} FROM ${q(config.allView)} WHERE ${suffix} IN (${wanted})`;
  }
  return yearTables.map((t) => `SELECT '${String(t.year).replace(/'/g, "''")}' AS ${q(columns.year)}, ${cols} FROM ${q(t.table)}`).join(' UNION ALL ');
}

// Builds the conditions for the dropdowns that have something ticked.
// Each filter is a LIST of chosen values, e.g. year: ['2025-26', '2026-27'],
// which becomes: TRIM(`year`) IN (?, ?). An empty list means "no filter".
// "keys" says which dropdowns to look at (default: all of them).
// "withExpiry" adds the PO expiry date range, if one was chosen.
// TRIM removes stray spaces, e.g. 'GAJENDRA ' becomes 'GAJENDRA'.
function buildWhere(filters, keys = FILTER_KEYS, withExpiry = true) {
  const parts = [];
  const params = [];
  for (const key of keys) {
    const values = filters[key];
    if (!values || values.length === 0) continue;
    if (key === 'procStatus') {
      // Same idea as the chart: "Completed 30/08/2022" still counts as Completed. "Not set" = empty / NULL.
      const col = q(config.statusColumn);
      const clauses = values.map((v) => {
        if (String(v).toLowerCase() === 'not set') return `NULLIF(TRIM(${col}), '') IS NULL`;
        params.push('^' + escapeRegex(String(v).toLowerCase()) + '([^a-z0-9].*)?$');
        return `LOWER(TRIM(${col})) REGEXP ?`;
      });
      parts.push('(' + clauses.join(' OR ') + ')');
      continue;
    }
    const marks = values.map(() => '?').join(', ');
    parts.push(`TRIM(${q(columns[key])}) IN (${marks})`);
    params.push(...values);
  }
  // PO expiry date range: from (on or after) and to (on or before).
  // DATE() ignores any time part, so the "to" day is included fully.
  if (withExpiry) {
    const col = q(columns.expiry);
    if (filters.expiryFrom) { parts.push(`DATE(${col}) >= ?`); params.push(filters.expiryFrom); }
    if (filters.expiryTo) { parts.push(`DATE(${col}) <= ?`); params.push(filters.expiryTo); }
    // Amount condition on one money column. An empty (NULL) amount counts as 0.
    const has = (v) => v !== undefined && v !== null && v !== '';
    if (filters.amountColumn && (has(filters.amountMin) || has(filters.amountMax))) {
      const money = `COALESCE(${q(filters.amountColumn)}, 0)`;
      if (has(filters.amountMin)) { parts.push(`${money} >= ?`); params.push(Number(filters.amountMin)); }
      if (has(filters.amountMax)) { parts.push(`${money} <= ?`); params.push(Number(filters.amountMax)); }
    }
  }
  return { parts, params };
}

// Dropdown options: the distinct values found in the database.
// They narrow from the top down: Year only lists years of the ticked ACA Ref Nos, Incharge fits
// the ticked ACA Ref No and Year, and Customer fits everything above it. The PO expiry
// date range (the last filter) narrows all of the lists.
async function getOptions(pool, filters) {
  const result = {};
  await Promise.all(
    FILTER_KEYS.map(async (key) => {
      if (key === 'procStatus') { result[key] = (config.statusBars || []).slice(); return; } // fixed list
      const col = q(columns[key]);
      const earlier = FILTER_KEYS.slice(0, FILTER_KEYS.indexOf(key)); // dropdowns above this one
      const { parts, params } = buildWhere(filters, earlier, true);
      parts.push(`${col} IS NOT NULL`, `TRIM(${col}) <> ''`);
      const direction = key === 'year' ? 'DESC' : 'ASC'; // newest year first
      const sql =
        `SELECT DISTINCT TRIM(${col}) AS option_value FROM ${combinedSource()} ` +
        `WHERE ${parts.join(' AND ')} ORDER BY option_value ${direction}`;
      const [rows] = await pool.query(sql, params);
      result[key] = rows.map((r) => String(r.option_value));
    })
  );
  return result;
}

// Status text sometimes has a date typed into it ("MySE 30/08/2022",
// "MySE-25/10/2022"). To keep the chart tidy we remove the date (and the word
// "Date" and any leftover dash/colon) so those all count as one bar: "MySE".
function cleanStatus(text) {
  const cleaned = String(text)
    .replace(/\d{1,2}[\/.\-]\d{1,2}[\/.\-]\d{2,4}/g, ' ')
    .replace(/\bdate\b/gi, ' ')
    .replace(/[\s\-:,.]+$/g, '')
    .replace(/^[\s\-:,.]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || String(text).trim();
}

function groupStatuses(rows) {
  const groups = new Map(); // lower-case name -> { status, n }
  rows.forEach((r) => {
    const name = cleanStatus(r.status);
    const key = name.toLowerCase();
    const g = groups.get(key) || { status: name, n: 0 };
    g.n += Number(r.n);
    groups.set(key, g);
  });
  return [...groups.values()].sort((a, b) => b.n - a.n);
}

// The two Charts tab questions. Shared by getProjects (old way, everything at once) and getCharts (new way, only when the Charts tab is open).
function segmentSqlFor(source, where) {
  const sgCol = q(config.segmentColumn || 'Segment');
  return `SELECT COALESCE(NULLIF(TRIM(${sgCol}), ''), 'Not set') AS segment, COUNT(*) AS n, SUM(COALESCE(${q(config.totalColumn)}, 0)) AS value ` +
    `FROM ${source} ${where} GROUP BY COALESCE(NULLIF(TRIM(${sgCol}), ''), 'Not set') ORDER BY n DESC`;
}
function monthlySqlFor(source, where) {
  const mgCol = q(columns.incharge);
  const dtCol = q(config.monthlyDateColumn || columns.expiry);
  return `SELECT COALESCE(NULLIF(TRIM(${mgCol}), ''), 'Not set') AS manager, DATE_FORMAT(${dtCol}, '%Y-%m') AS ym, COUNT(*) AS n, SUM(COALESCE(${q(config.totalColumn)}, 0)) AS value ` +
    `FROM ${source} ${where ? where + ' AND' : 'WHERE'} ${dtCol} IS NOT NULL GROUP BY manager, ym`;
}

// The rows for the main table, filtered by everything chosen, plus how many
// projects match in total and the sum of the total column (for the Total row).
async function getProjects(pool, filters, rowLimit = maxRows) {
  const { parts, params } = buildWhere(filters);
  const where = parts.length ? 'WHERE ' + parts.join(' AND ') : '';
  const wanted = new Set([columns.year, columns.acaRef, columns.expiry, columns.customer, config.statusColumn, ...listColumns.map((c) => c.column), ...extraColumns.map((c) => c.column)]);
  const cols = [...wanted].map(q).join(', ');
  const source = combinedSource();
  const rowsSql =
    `SELECT ${cols} FROM ${source} ${where} ` +
    `ORDER BY ${q(columns.year)} DESC, ${q(columns.acaRef)} ASC LIMIT ${Number(rowLimit) || maxRows}`;
  // The Total row adds up every money column (Value, Billed Value, Unbilled Value).
  const moneyColumns = [...new Set(allMoney)];
  const sumSql =
    `SELECT COUNT(*) AS n${moneyColumns.map((c, i) => `, SUM(${q(c)}) AS ${q('t' + i)}`).join('')} FROM ${source} ${where}`;
  // Number of projects per status (empty / NULL status counts as "Not set").
  const stCol = q(config.statusColumn);
  const statusSql =
    `SELECT COALESCE(NULLIF(TRIM(${stCol}), ''), 'Not set') AS status, COUNT(*) AS n ` +
    `FROM ${source} ${where} GROUP BY COALESCE(NULLIF(TRIM(${stCol}), ''), 'Not set') ORDER BY n DESC`;
  // Number of projects per Segment (empty / NULL segment counts as "Not set"). Any number of segments.
  const segmentSql = segmentSqlFor(source, where);
  // Charts tab line chart: projects and Order Amt. per Project Manager per month (month of config.js monthlyDateColumn).
  // Only the page needs it (rowLimit is the normal limit); the Excel download asks for far more rows and skips it.
  const monthly = config.monthlyDateColumn && rowLimit <= maxRows;
  // Charts tab: Order Amt., Billed and Un-billed per Project Manager (biggest 50) and the 12 biggest customers.
  const vCol = q(config.totalColumn);
  const sumOf = (name) => (name ? `SUM(COALESCE(${q(name)}, 0))` : '0');
  const managerSql =
    `SELECT COALESCE(NULLIF(TRIM(${q(columns.incharge)}), ''), 'Not set') AS label, COUNT(*) AS n, SUM(COALESCE(${vCol}, 0)) AS value, ` +
    `${sumOf(billedCol)} AS billed, ${sumOf(unbilledCol)} AS unbilled FROM ${source} ${where} GROUP BY label ORDER BY value DESC LIMIT 50`;
  const customerSql =
    `SELECT COALESCE(NULLIF(TRIM(${q(columns.customer)}), ''), 'Not set') AS label, COUNT(*) AS n, SUM(COALESCE(${vCol}, 0)) AS value ` +
    `FROM ${source} ${where} GROUP BY label ORDER BY value DESC LIMIT 12`;
  const monthlySql = monthlySqlFor(source, where);
  const [[rows], [sums], [statuses], [segments], [months], [managers], [customers]] = await Promise.all([
    pool.query(rowsSql, params),
    pool.query(sumSql, params),
    pool.query(statusSql, params),
    pool.query(segmentSql, params),
    monthly ? pool.query(monthlySql, params) : Promise.resolve([[]]),
    monthly ? pool.query(managerSql, params) : Promise.resolve([[]]),
    monthly ? pool.query(customerSql, params) : Promise.resolve([[]]),
  ]);
  const totals = {};
  moneyColumns.forEach((c, i) => { totals[c] = Number(sums[0]['t' + i]) || 0; });
  return {
    rows,
    count: Number(sums[0].n) || 0,
    total: totals[config.totalColumn] || 0, // Value (INR) total
    totals, // { value_inr: ..., billed_value: ..., unbilled_value: ... }
    statusCounts: groupStatuses(statuses),
    segmentCounts: segments.map((s) => ({ segment: String(s.segment), n: Number(s.n), value: Number(s.value) || 0 })),
    managerTotals: monthly ? managers.map((m) => ({ label: String(m.label), n: Number(m.n), value: Number(m.value) || 0, billed: Number(m.billed) || 0, unbilled: Number(m.unbilled) || 0 })) : undefined,
    customerTotals: monthly ? customers.map((c) => ({ label: String(c.label), n: Number(c.n), value: Number(c.value) || 0 })) : undefined,
    monthlyCounts: monthly ? months.filter((m) => m.ym).map((m) => ({ manager: String(m.manager), ym: String(m.ym), n: Number(m.n), value: Number(m.value) || 0 })) : undefined,
  };
}

// ---------------------------------------------------------------------------
// FAST PAGE QUERIES (v39). The Projects tab used to send 12 questions to MySQL for every filter change, and each one rebuilt the
// whole view (that is the slow part: about 35 ms each). Now:
//   getOptionsFast  = the 5 dropdown lists in ONE question (a WITH block: the view is rebuilt once, the 5 lists read from it;
//                     the LIMIT line inside it stops MySQL from merging the block into each list, which would rebuild the view 5 times)
//   getTable        = the rows of the table (only the columns the page reads); count and totals come from those rows
//   getCharts       = the Segment and monthly chart data, asked only while the Charts tab is open
// The older getOptions / getProjects above are still there (Custom tab, Excel downloads, tests) and give the same answers.
// ---------------------------------------------------------------------------
async function getOptionsFast(pool, filters) {
  const keys = FILTER_KEYS.filter((k) => k !== 'procStatus');
  const slim = [...Object.values(columns), ...listColumns.filter((c) => c.type === 'money').map((c) => c.column), config.totalColumn];
  const params = [];
  const selects = keys.map((key) => {
    const col = q(columns[key]);
    const earlier = FILTER_KEYS.slice(0, FILTER_KEYS.indexOf(key)); // dropdowns above this one
    const { parts, params: p } = buildWhere(filters, earlier, true);
    parts.push(`${col} IS NOT NULL`, `TRIM(${col}) <> ''`);
    params.push(...p);
    return `SELECT DISTINCT '${key}' AS k, TRIM(${col}) AS v FROM combined WHERE ${parts.join(' AND ')}`;
  });
  const sql =
    `WITH combined AS (SELECT * FROM (${combinedSelect(slim)}) AS one LIMIT 18446744073709551615) SELECT k, v FROM (${selects.join(' UNION ALL ')}) AS lists ` +
    `ORDER BY k, CASE WHEN k = 'year' THEN NULL ELSE v END ASC, CASE WHEN k = 'year' THEN v END DESC`; // newest year first
  const [found] = await pool.query(sql, params);
  const result = {};
  FILTER_KEYS.forEach((key) => { result[key] = key === 'procStatus' ? (config.statusBars || []).slice() : []; });
  found.forEach((r) => { result[r.k].push(String(r.v)); });
  return result;
}

// Adds up one column of already loaded rows in whole paise, so the sum is exact (like SQL SUM on DECIMAL).
function sumRows(rows, name) {
  let paise = 0;
  rows.forEach((r) => { const v = r[name]; if (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) paise += Math.round(Number(v) * 100); });
  return paise / 100;
}

async function getTable(pool, filters, rowLimit = maxRows) {
  const { parts, params } = buildWhere(filters);
  const where = parts.length ? 'WHERE ' + parts.join(' AND ') : '';
  const wanted = new Set([columns.year, columns.acaRef, columns.expiry, columns.customer, config.statusColumn, ...listColumns.map((c) => c.column)]);
  const source = combinedSource();
  const limit = Number(rowLimit) || maxRows;
  const [rows] = await pool.query(
    `SELECT ${[...wanted].map(q).join(', ')} FROM ${source} ${where} ORDER BY ${q(columns.year)} DESC, ${q(columns.acaRef)} ASC LIMIT ${limit}`, params);
  const moneyColumns = [...new Set(listColumns.filter((c) => c.type === 'money').map((c) => c.column))];
  const totals = {};
  let count;
  if (rows.length < limit) { // every matching project was loaded, so no second question is needed
    count = rows.length;
    moneyColumns.forEach((c) => { totals[c] = sumRows(rows, c); });
  } else { // the list is full: there may be more projects than rows, so count and add them up in MySQL
    const [[sums]] = await pool.query(
      `SELECT COUNT(*) AS n${moneyColumns.map((c, i) => `, SUM(${q(c)}) AS ${q('t' + i)}`).join('')} FROM ${source} ${where}`, params);
    count = Number(sums.n) || 0;
    moneyColumns.forEach((c, i) => { totals[c] = Number(sums['t' + i]) || 0; });
  }
  return { rows, count, total: totals[config.totalColumn] || 0, totals };
}

async function getCharts(pool, filters) {
  const { parts, params } = buildWhere(filters);
  const where = parts.length ? 'WHERE ' + parts.join(' AND ') : '';
  const source = combinedSource();
  const monthly = Boolean(config.monthlyDateColumn);
  const [[segments], [months]] = await Promise.all([
    pool.query(segmentSqlFor(source, where), params),
    monthly ? pool.query(monthlySqlFor(source, where), params) : Promise.resolve([[]]),
  ]);
  return {
    segmentCounts: segments.map((s) => ({ segment: String(s.segment), n: Number(s.n), value: Number(s.value) || 0 })),
    monthlyCounts: monthly ? months.filter((m) => m.ym).map((m) => ({ manager: String(m.manager), ym: String(m.ym), n: Number(m.n), value: Number(m.value) || 0 })) : undefined,
  };
}

// The Custom tab: ONLY the chosen columns of the filtered projects. The column names are checked
// against config.js (listColumns + exportExtraColumns), so nothing else can be asked for.
function reportColumnList() {
  const list = listColumns.map((c) => ({ column: c.column, label: c.label, type: c.type || '' }));
  (config.exportExtraColumns || []).forEach((e) => {
    if (!list.some((c) => c.column === e.column)) list.push({ column: e.column, label: e.label, type: e.type || '' });
  });
  return list;
}

// options (all optional, all checked): { sort: { column, dir }, limit: N, group: 'column name' } from the Custom chat skills.
async function getReport(pool, filters, columnNames, rowLimit = maxRows, options = {}) {
  const allowed = reportColumnList();
  const chosen = [];
  (Array.isArray(columnNames) ? columnNames : []).forEach((name) => {
    const hit = allowed.find((c) => c.column === name);
    if (hit && !chosen.some((c) => c.column === hit.column)) chosen.push(hit);
  });
  if (!chosen.length) throw userError('Please choose at least one column for the report.');
  const { parts, params } = buildWhere(filters);
  const where = parts.length ? 'WHERE ' + parts.join(' AND ') : '';
  const source = combinedSource();
  const cap = Number(rowLimit) || maxRows;
  const asked = Math.round(Number(options.limit)) || 0;
  const limit = asked > 0 ? Math.min(asked, cap) : cap;
  const sortAsked = options.sort && typeof options.sort === 'object' ? options.sort : null;
  const dir = sortAsked && sortAsked.dir === 'asc' ? 'ASC' : 'DESC';

  // GROUPED: one row per value of the group column, with the number of projects and the totals of the chosen money columns.
  const groupCol = options.group ? allowed.find((c) => c.column === options.group && c.type !== 'money') : null;
  if (groupCol) {
    const metrics = chosen.filter((c) => c.type === 'money');
    const gx = `COALESCE(NULLIF(TRIM(${q(groupCol.column)}), ''), 'Not set')`;
    const at = sortAsked ? metrics.findIndex((c) => c.column === sortAsked.column) : -1;
    const orderKey = sortAsked && sortAsked.column === '__count' ? q('__count') : at >= 0 ? q('m' + at) : metrics.length ? q('m0') : q('__count');
    const groupSql =
      `SELECT ${gx} AS g0, COUNT(*) AS ${q('__count')}${metrics.map((c, i) => `, SUM(${q(c.column)}) AS ${q('m' + i)}`).join('')} ` +
      `FROM ${source} ${where} GROUP BY ${gx} ORDER BY ${orderKey} ${at >= 0 || (sortAsked && sortAsked.column === '__count') ? dir : 'DESC'}, g0 ASC LIMIT ${limit}`;
    const [found] = await pool.query(groupSql, params);
    const rows = found.map((r) => {
      const row = { [groupCol.column]: r.g0, __count: Number(r.__count) || 0 };
      metrics.forEach((c, i) => { row[c.column] = Number(r['m' + i]) || 0; });
      return row;
    });
    const shownColumns = [{ column: groupCol.column, label: groupCol.label, type: '' }, { column: '__count', label: 'Projects', type: 'count' }, ...metrics];
    const totals = { __count: rows.reduce((t, r) => t + r.__count, 0) };
    metrics.forEach((c) => { totals[c.column] = rows.reduce((t, r) => t + r[c.column], 0); });
    return { columns: shownColumns, rows, count: rows.length, totals, truncated: false, grouped: true, group: groupCol.column, projects: totals.__count, limited: asked > 0 };
  }

  // NOT grouped: the chosen columns of the matching projects, optionally sorted (empty values last) and cut to the first N.
  const sortCol = sortAsked ? allowed.find((c) => c.column === sortAsked.column) : null;
  const order = (sortCol ? `${q(sortCol.column)} IS NULL, ${q(sortCol.column)} ${dir}, ` : '') + `${q(columns.year)} DESC, ${q(columns.acaRef)} ASC`;
  const rowsSql =
    `SELECT ${chosen.map((c) => q(c.column)).join(', ')} FROM ${source} ${where} ` +
    `ORDER BY ${order} LIMIT ${limit}`;
  const money = chosen.filter((c) => c.type === 'money');
  const sumSql = `SELECT COUNT(*) AS n${money.map((c, i) => `, SUM(${q(c.column)}) AS ${q('t' + i)}`).join('')} FROM ${source} ${where}`;
  const [[rows], [sums]] = await Promise.all([pool.query(rowsSql, params), pool.query(sumSql, params)]);
  const totals = {};
  money.forEach((c, i) => { totals[c.column] = Number(sums[0]['t' + i]) || 0; });
  const count = Number(sums[0].n) || 0;
  if (asked > 0) { // "top 5": the count and the totals are those of the rows shown
    money.forEach((c) => { totals[c.column] = rows.reduce((t, r) => t + (Number(r[c.column]) || 0), 0); });
    return { columns: chosen, rows, count: rows.length, totals, truncated: false, limited: true, of: count };
  }
  return { columns: chosen, rows, count, totals, truncated: count > rows.length };
}

// Every column of the clicked project, read from that year's own table
// (normally exactly one row). COALESCE turns an empty (NULL) value into ''.
async function getDetails(pool, year, acaRef) {
  const entry = yearTables.find((t) => String(t.year) === year);
  if (!entry) return [];
  const sql =
    `SELECT * FROM ${q(entry.table)} ` +
    `WHERE COALESCE(${q(columns.acaRef)}, '') = ? LIMIT 20`;
  const [rows] = await pool.query(sql, [acaRef]);
  return rows.map((row) => ({ year: entry.year, ...fillRow(row) })); // put the year first
}

// ---------------------------------------------------------------------------
// Entry tab: add, edit and delete projects
// ---------------------------------------------------------------------------

// An error whose message is meant to be shown to the person using the page.
function userError(message) {
  const err = new Error(message);
  err.isUser = true;
  return err;
}

// Which kind of input box a MySQL column type needs.
function kindOf(type) {
  const t = String(type).toLowerCase();
  if (/^(tinyint|smallint|mediumint|int|integer|bigint|decimal|numeric|float|double|real)/.test(t)) return 'number';
  if (t.startsWith('datetime') || t.startsWith('timestamp')) return 'datetime';
  if (t.startsWith('date')) return 'date';
  if (t.startsWith('enum')) return 'enum';
  if (/^(tiny|medium|long)?text/.test(t)) return 'longtext';
  return 'text';
}

// enum('a','b') -> ['a', 'b']
function enumOptions(type) {
  const m = String(type).match(/^enum\((.*)\)$/i);
  if (!m) return [];
  return m[1].split(',').map((s) => s.trim().replace(/^'|'$/g, '').replace(/''/g, "'"));
}

// Reads the real columns of one year's table straight from MySQL, so the form
// always matches the database. Also finds which column(s) identify a project:
// the table's primary key, or (if it has none) the ACA Ref No.
async function tableInfo(pool, year) {
  const entry = yearTables.find((t) => String(t.year) === String(year));
  if (!entry) throw userError('Please choose a valid year.');
  const [rows] = await pool.query('SHOW COLUMNS FROM ' + q(entry.table));
  const cols = rows.map((r) => {
    let kind = kindOf(r.Type);
    let options = kind === 'enum' ? enumOptions(r.Type) : [];
    let suggest = '';
    // config.js "entryFields" decides the kind of box for a column (see the notes there).
    const setting = (config.entryFields || {})[r.Field];
    if (setting && setting.type) {
      if (setting.type === 'choice') { kind = 'enum'; options = (setting.choices || []).map(String); }
      else if (setting.type === 'suggest') { kind = 'text'; suggest = setting.from || ''; }
      else if (['text', 'longtext', 'money', 'number', 'date'].includes(setting.type)) kind = setting.type;
    }
    const auto = /auto_increment|GENERATED/i.test(r.Extra || '');
    return {
      name: r.Field,
      kind,
      options,
      suggest,
      nullable: r.Null === 'YES',
      required: (r.Null === 'NO' && r.Default === null && !auto) || r.Field === columns.acaRef, // the ACA Ref No is always needed
      auto, // filled in by MySQL itself, never typed by hand
      primary: r.Key === 'PRI',
    };
  });
  const primary = cols.filter((c) => c.primary).map((c) => c.name);
  return { entry, cols, keyCols: primary.length ? primary : [columns.acaRef] };
}

// Checks what the page sent and turns it into values safe to store.
// Only columns that really exist are accepted. When adding, empty boxes are
// left out so MySQL uses its own default. When updating, an empty box clears the value.
function cleanValues(cols, values, forInsert) {
  const byName = new Map(cols.map((c) => [c.name, c]));
  const out = {};
  for (const [name, raw] of Object.entries(values || {})) {
    const col = byName.get(name);
    if (!col) throw userError(`There is no column called "${name}".`);
    if (col.auto) continue;
    let v = raw === null || raw === undefined ? '' : String(raw).trim();
    if (v === '') {
      if (forInsert) continue;
      if (col.nullable) { out[name] = null; continue; }
      if (col.kind === 'text' || col.kind === 'longtext') { out[name] = ''; continue; }
      throw userError(`"${name}" cannot be left empty.`);
    }
    if (col.kind === 'number' && !Number.isFinite(Number(v))) throw userError(`"${name}" must be a number.`);
    if (col.kind === 'money' && !/^\d+(\.\d{1,2})?$/.test(v)) throw userError(`"${name}" must be an amount in rupees, like 1234567 or 1234567.50 (digits only, at most 2 decimals, not negative).`);
    if (col.kind === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(v)) throw userError(`"${name}" must be a date.`);
    if (col.kind === 'datetime') {
      v = v.replace('T', ' ');
      if (v.length === 16) v += ':00';
    }
    if (col.kind === 'enum' && !col.options.includes(v)) throw userError(`"${name}" has a value that is not allowed.`);
    out[name] = v;
  }
  return out;
}

// WHERE part that points at exactly one project, using the key values that
// were read when the project was loaded. "<=>" also works for empty (NULL) values.
function keyWhere(keyCols, key) {
  const parts = [];
  const params = [];
  for (const k of keyCols) {
    if (!key || !Object.prototype.hasOwnProperty.call(key, k)) {
      throw userError('This project could not be identified. Load it again and try once more.');
    }
    parts.push(`${q(k)} <=> ?`);
    params.push(key[k]);
  }
  return { where: parts.join(' AND '), params };
}

// Makes sure the key points at exactly one row, so we never change or delete several by mistake.
async function checkOne(pool, entry, where, params) {
  const [[{ n }]] = await pool.query(`SELECT COUNT(*) AS n FROM ${q(entry.table)} WHERE ${where}`, params);
  if (Number(n) === 0) throw userError('That project no longer exists. Load it again.');
  if (Number(n) > 1) throw userError('More than one project matches, so nothing was changed. Ask for a unique key column to be set in the table.');
}

// The fields of the form for one year's table.
async function getEntryColumns(pool, year) {
  const { cols, keyCols } = await tableInfo(pool, year);
  return { columns: cols, keyColumns: keyCols };
}

// Loads one project (by ACA Ref No) into the form for editing.
async function loadEntry(pool, year, acaRef) {
  const { entry, keyCols } = await tableInfo(pool, year);
  const ref = String(acaRef || '').trim();
  if (!ref) throw userError('Type or pick an ACA Ref No first.');
  const [rows] = await pool.query(
    `SELECT * FROM ${q(entry.table)} WHERE TRIM(COALESCE(${q(columns.acaRef)}, '')) = ? LIMIT 5`,
    [ref]
  );
  if (rows.length === 0) throw userError(`No project with ACA Ref No "${ref}" was found in ${entry.year}.`);
  if (rows.length > 1) throw userError(`More than one project in ${entry.year} has the ACA Ref No "${ref}", so it cannot be edited safely here.`);
  const key = {};
  keyCols.forEach((k) => { key[k] = rows[0][k]; });
  return { row: rows[0], key };
}

// The ACA Ref No must not be empty, and no other project of the same year may already use it.
// (Without this, a project could be saved that can never be opened, changed or deleted again.)
// "except" is the WHERE part of the project being changed, so it does not clash with itself.
async function checkRef(pool, entry, ref, except) {
  const text = String(ref === null || ref === undefined ? '' : ref).trim();
  if (!text) throw userError('ACA Ref No is required. Please fill it in.');
  // The year at the end of the ACA Ref No (ACAPL/78/14-15 -> 14-15) decides which year the page shows the project under,
  // so it must be the year of the table it is saved in. (Refs that do not end in yy-yy are left to the other checks.)
  const refYear = /\/(\d{2}-\d{2})$/.exec(text);
  if (refYear && refYear[1] !== String(entry.year).slice(2)) {
    throw userError(`ACA Ref No "${text}" ends in ${refYear[1]}, but the chosen year is ${entry.year}. Choose the year ${'20' + refYear[1]} or correct the ACA Ref No.`);
  }
  let sql = `SELECT COUNT(*) AS n FROM ${q(entry.table)} WHERE TRIM(COALESCE(${q(columns.acaRef)}, '')) = ?`;
  const params = [text];
  if (except) { sql += ` AND NOT (${except.where})`; params.push(...except.params); }
  const [[{ n }]] = await pool.query(sql, params);
  if (Number(n) > 0) throw userError(`ACA Ref No "${text}" already exists in ${entry.year}. Use a different one, or load that project and update it.`);
}

// The table has no unique key, so "check that the ACA Ref No is free" and "insert" are two steps. Two people saving the SAME
// ref at the same moment could both pass the check. This queue makes saves with the same table + ref run one after the other,
// so the second one finds the first and is refused. (It protects this one server process, which is how the app runs.)
const refQueues = new Map();
async function withRefLock(table, ref, run) {
  const key = table + '|' + String(ref === null || ref === undefined ? '' : ref).trim().toLowerCase();
  const before = refQueues.get(key) || Promise.resolve();
  let release;
  const mine = new Promise((resolve) => { release = resolve; });
  const tail = before.then(() => mine);
  refQueues.set(key, tail);
  await before;
  try { return await run(); } finally { release(); if (refQueues.get(key) === tail) refQueues.delete(key); }
}

async function addProject(pool, year, values) {
  const { entry, cols } = await tableInfo(pool, year);
  const clean = cleanValues(cols, values, true);
  const names = Object.keys(clean);
  if (names.length === 0) throw userError('Fill in at least one field first.');
  return withRefLock(entry.table, clean[columns.acaRef], async () => {
    await checkRef(pool, entry, clean[columns.acaRef]);
    const sql =
      `INSERT INTO ${q(entry.table)} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`;
    await pool.query(sql, names.map((n) => clean[n]));
    return { ok: true };
  });
}

async function updateProject(pool, year, key, values) {
  const { entry, cols, keyCols } = await tableInfo(pool, year);
  const clean = cleanValues(cols, values, false);
  const names = Object.keys(clean);
  if (names.length === 0) throw userError('There are no changes to save.');
  const { where, params } = keyWhere(keyCols, key);
  await checkOne(pool, entry, where, params);
  // Only when the ACA Ref No itself is being changed: it may not be emptied or copied from another project.
  const save = async () => {
    const sql = `UPDATE ${q(entry.table)} SET ${names.map((n) => q(n) + ' = ?').join(', ')} WHERE ${where} LIMIT 1`;
    await pool.query(sql, [...names.map((n) => clean[n]), ...params]);
    return { ok: true };
  };
  if (Object.prototype.hasOwnProperty.call(clean, columns.acaRef)) {
    return withRefLock(entry.table, clean[columns.acaRef], async () => {
      await checkRef(pool, entry, clean[columns.acaRef], { where, params });
      return save();
    });
  }
  return save();
}

async function deleteProject(pool, year, key) {
  const { entry, keyCols } = await tableInfo(pool, year);
  const { where, params } = keyWhere(keyCols, key);
  await checkOne(pool, entry, where, params);
  await pool.query(`DELETE FROM ${q(entry.table)} WHERE ${where} LIMIT 1`, params);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Short memory: the same question asked again within a few seconds is answered from memory, not from MySQL.
// config.js `cacheSeconds` (default 30; 0 = off). The memory is emptied at once after Entry adds, changes or deletes a project.
// Data changed outside the app (an import into MySQL) shows after at most that many seconds.
// Questions that take long are written in the black window ("[slow] ...") so you can see where the time goes.
// ---------------------------------------------------------------------------
const cacheMs = (config.cacheSeconds === undefined ? 30 : Math.max(0, Number(config.cacheSeconds) || 0)) * 1000;
const memory = new Map(); // key -> { at, promise }
const MEMORY_MAX = 80;

function remember(name, args, run) {
  const started = Date.now();
  const timed = () => run().then((value) => {
    const ms = Date.now() - started;
    if (ms > 700) console.log(`[slow] ${name} took ${ms} ms`);
    return value;
  });
  if (!cacheMs) return timed();
  const key = name + '|' + JSON.stringify(args);
  const hit = memory.get(key);
  if (hit && Date.now() - hit.at < cacheMs) return hit.promise; // also joins a question that is still running
  const promise = timed();
  memory.set(key, { at: Date.now(), promise });
  promise.catch(() => { if (memory.get(key) && memory.get(key).promise === promise) memory.delete(key); }); // never remember a failure
  while (memory.size > MEMORY_MAX) memory.delete(memory.keys().next().value);
  return promise;
}

// Entry changes: empty the memory so the table shows the change at once.
async function changing(run) {
  try { return await run(); } finally { memory.clear(); }
}

module.exports = {
  getOptions: (pool, filters) => remember('getOptions', filters, () => getOptions(pool, filters)),
  // The big Excel downloads (more rows than the page) are never remembered.
  getProjects: (pool, filters, rowLimit) => (rowLimit && rowLimit > maxRows
    ? getProjects(pool, filters, rowLimit)
    : remember('getProjects', filters, () => getProjects(pool, filters, rowLimit))),
  // v39: the Projects tab asks for ONE answer (dropdown lists + table); the Charts tab data is asked for separately.
  getPage: (pool, filters) => remember('getPage', filters, async () => {
    const [options, table] = await Promise.all([getOptionsFast(pool, filters), getTable(pool, filters)]);
    return { options, ...table };
  }),
  getCharts: (pool, filters) => remember('getCharts', filters, () => getCharts(pool, filters)),
  getOptionsFast, getTable,
  getDetails: (pool, year, acaRef) => remember('getDetails', [year, acaRef], () => getDetails(pool, year, acaRef)),
  getReport,
  getEntryColumns, loadEntry,
  addProject: (...a) => changing(() => addProject(...a)),
  updateProject: (...a) => changing(() => updateProject(...a)),
  deleteProject: (...a) => changing(() => deleteProject(...a)),
};
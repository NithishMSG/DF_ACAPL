// SYSTEM TEST 1 - DATA ACCURACY. Does the app show what is really in MySQL?
// Every figure the page / API gives is compared with a DIRECT query on your real database. Read-only.
// Tests marked "data quality" are warnings about your DATA (they never stop the run): read their messages.
const test = require('node:test');
const assert = require('node:assert/strict');
const { config, q, makePool, startServer, client, zipEntry } = require('./helpers');

const V = q('Order Amt.'), B = q('Billed Amt.'), U = q('Un-Billed Amt.');
const BILLED = `CASE WHEN ${B} IS NOT NULL THEN ${B} WHEN ${V} IS NOT NULL AND ${U} IS NOT NULL THEN GREATEST(${V} - ${U}, 0) END`;
const UNBILLED = `CASE WHEN ${U} IS NOT NULL THEN ${U} WHEN ${V} IS NOT NULL AND ${B} IS NOT NULL THEN GREATEST(${V} - ${B}, 0) END`;
const SUFFIX = `SUBSTRING_INDEX(TRIM(${q('Job_Code_No')}), '/', -1)`;
const yearsSql = config.yearTables.map((t) => "'" + t.year.slice(2) + "'").join(', ');
const IN_YEARS = `${SUFFIX} IN (${yearsSql})`;
const near = (a, b, msg) => assert.ok(Math.abs(Number(a) - Number(b)) < 0.011, `${msg}: app ${a} vs MySQL ${b}`);

let pool, srv, api;
test.before(async () => {
  pool = makePool();
  srv = await startServer({ port: 3981 });
  api = client(srv.base);
});
test.after(async () => { await srv.stop(); await pool.end(); });
const one = async (sql, params = []) => (await pool.query(sql, params))[0][0];
const total = async () => Number((await one(`SELECT COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS}`)).n);

test('every financial year that has projects is listed in config.js (otherwise those projects are invisible)', async () => {
  const [rows] = await pool.query(`SELECT ${SUFFIX} AS fy, COUNT(*) AS n FROM v_all_projects GROUP BY fy`);
  const known = new Set(config.yearTables.map((t) => t.year.slice(2)));
  const missing = rows.filter((r) => !known.has(r.fy));
  assert.equal(missing.length, 0, 'Years in MySQL but NOT in config.js yearTables: ' + missing.map((r) => `${r.fy} (${r.n} projects)`).join(', '));
});
test('each year view holds exactly the projects of that year', async () => {
  for (const t of config.yearTables) {
    const view = Number((await one(`SELECT COUNT(*) AS n FROM ${q(t.table)}`)).n);
    const all = Number((await one('SELECT COUNT(*) AS n FROM v_all_projects WHERE `Job_Code_No` LIKE ?', ['ACAPL/%/' + t.year.slice(2)])).n);
    assert.equal(view, all, `${t.table}`);
  }
});
test('the app counts the same projects as MySQL', async () => {
  const d = (await api.post('/api/projects', {})).json;
  assert.equal(d.count, await total());
});
test('Order Amt. total matches MySQL', async () => {
  const d = (await api.post('/api/projects', {})).json;
  const sql = await one(`SELECT SUM(${V}) AS s FROM v_all_projects WHERE ${IN_YEARS}`);
  near(d.totals['Order Amt.'], sql.s || 0, 'Order Amt. total');
});
test('Billed and Un-Billed totals match MySQL (including the fill rule: one empty = value minus the other)', async () => {
  const d = (await api.post('/api/projects', {})).json;
  const sql = await one(`SELECT SUM(${BILLED}) AS b, SUM(${UNBILLED}) AS u FROM v_all_projects WHERE ${IN_YEARS}`);
  near(d.totals['Billed Amt.'], sql.b || 0, 'Billed total');
  near(d.totals['Un-Billed Amt.'], sql.u || 0, 'Un-Billed total');
});
test('the Year filter: every year gives the same count as its view', async () => {
  for (const t of config.yearTables) {
    const expected = Number((await one(`SELECT COUNT(*) AS n FROM ${q(t.table)}`)).n);
    const d = (await api.post('/api/projects', { year: [t.year] })).json;
    assert.equal(d.count, expected, t.year);
  }
});
test('the Customer filter: the 5 biggest customers give the same count as MySQL', async () => {
  const [top] = await pool.query(`SELECT TRIM(${q('Customer Name')}) AS name, COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS} AND TRIM(${q('Customer Name')}) <> '' GROUP BY name ORDER BY n DESC LIMIT 5`);
  for (const c of top) assert.equal((await api.post('/api/projects', { customer: [c.name] })).json.count, Number(c.n), c.name);
});
test('the Project Manager filter: the 5 biggest managers give the same count as MySQL', async () => {
  const [top] = await pool.query(`SELECT TRIM(${q('Project Manager')}) AS name, COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS} AND TRIM(${q('Project Manager')}) <> '' GROUP BY name ORDER BY n DESC LIMIT 5`);
  for (const m of top) assert.equal((await api.post('/api/projects', { incharge: [m.name] })).json.count, Number(m.n), m.name);
});
test('the Status filter: every status bar gives the same count as MySQL, and the status chart adds up', async () => {
  const col = q(config.statusColumn);
  for (const s of config.statusBars) {
    let n;
    if (/^not set$/i.test(s)) n = (await one(`SELECT COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS} AND NULLIF(TRIM(${col}), '') IS NULL`)).n;
    else n = (await one(`SELECT COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS} AND LOWER(TRIM(${col})) REGEXP ?`, ['^' + s.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9].*)?$'])).n;
    assert.equal((await api.post('/api/projects', { procStatus: [s] })).json.count, Number(n), s);
  }
  const d = (await api.post('/api/projects', {})).json;
  assert.equal(d.statusCounts.reduce((t, x) => t + x.n, 0), d.count, 'the status chart must add up to every project');
  assert.equal(d.segmentCounts.reduce((t, x) => t + x.n, 0), d.count, 'the segment chart must add up to every project');
});
test('the Amount filter (Custom): the rows and the count agree with MySQL', async () => {
  const d = (await api.post('/api/report', { question: 'customer and value with value above 50 lakhs', fresh: true })).json;
  const min = Number(d.filters.amountMin);
  const sql = await one(`SELECT COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS} AND COALESCE(${V}, 0) >= ?`, [min]);
  assert.equal(d.count, Number(sql.n));
  d.rows.forEach((r) => assert.ok(Number(r['Order Amt.']) > 5000000 - 1));
});
test('the Due Date filter (Custom): "expiring this month" agrees with MySQL', async () => {
  const d = (await api.post('/api/report', { question: 'customer expiring this month', fresh: true })).json;
  const sql = await one(`SELECT COUNT(*) AS n FROM v_all_projects WHERE ${IN_YEARS} AND DATE(${q('Due Date')}) >= ? AND DATE(${q('Due Date')}) <= ?`, [d.filters.expiryFrom, d.filters.expiryTo]);
  assert.equal(d.count, Number(sql.n));
});
test('a grouped Custom report adds up to the whole table', async () => {
  const d = (await api.post('/api/report', { question: 'total value per customer', fresh: true })).json;
  const seen = 'grouped ' + d.grouped + ', ' + (d.rows || []).length + ' rows, columns ' + JSON.stringify((d.columns || []).map((c) => c.column + ':' + c.type)) + ', first row ' + JSON.stringify((d.rows || [])[0]) + ', answer ' + JSON.stringify(d.answer) + ', notes ' + JSON.stringify(d.notes);
  assert.equal(d.grouped, true, seen);
  // find the count column from the answer itself (its type is "count") instead of guessing its key
  const countCol = (d.columns.find((c) => c.type === 'count') || {}).column || '__count';
  const valueCol = (d.columns.find((c) => c.column === 'Order Amt.') || {}).column || 'Order Amt.';
  assert.equal(d.rows.reduce((t, r) => t + Number(r[countCol] || 0), 0), await total(), 'projects across all groups (count column "' + countCol + '"): ' + seen);
  const sql = await one(`SELECT SUM(${V}) AS s FROM v_all_projects WHERE ${IN_YEARS}`);
  near(d.rows.reduce((t, r) => t + Number(r[valueCol] || 0), 0), sql.s || 0, 'value across all groups');
});
test('the Excel table download holds every project, plus a header and a Total row', async () => {
  const r = await api.post('/api/export/table', {});
  assert.equal(r.status, 200);
  const sheet = zipEntry(r.buf, 'xl/worksheets/sheet1.xml');
  const rows = (sheet.match(/<row /g) || []).length;
  assert.equal(rows, (await total()) + 2);
});

// ----- data quality: warnings about the DATA, never a failed run -----
const todo = (name, fn) => test('data quality: ' + name, { todo: 'a warning about your data' }, fn);
const show = (rows, cols) => rows.slice(0, 5).map((r) => cols.map((c) => r[c]).join(' | ')).join('\n   ');
todo('amounts typed in the table that the view could not turn into numbers (they count as empty)', async () => {
  for (const col of ['Order Amt.', 'Billed Amt.', 'Un-Billed Amt.']) {
    const [rows] = await pool.query(`SELECT s.${q('Job_Code_No')} AS ref, s.${q(col)} AS typed FROM sample s JOIN v_all_projects v ON v.${q('Sl.')} = s.${q('Sl.')} WHERE NULLIF(TRIM(s.${q(col)}), '') IS NOT NULL AND v.${q(col)} IS NULL LIMIT 200`);
    assert.equal(rows.length, 0, `${col}: ${rows.length}+ unreadable values, e.g.\n   ${show(rows, ['ref', 'typed'])}`);
  }
});
todo('dates typed in the table that the view could not turn into dates', async () => {
  for (const col of ['Order Date', 'Due Date']) {
    const [rows] = await pool.query(`SELECT s.${q('Job_Code_No')} AS ref, s.${q(col)} AS typed FROM sample s JOIN v_all_projects v ON v.${q('Sl.')} = s.${q('Sl.')} WHERE NULLIF(TRIM(s.${q(col)}), '') IS NOT NULL AND v.${q(col)} IS NULL LIMIT 200`);
    assert.equal(rows.length, 0, `${col}: ${rows.length}+ unreadable dates, e.g.\n   ${show(rows, ['ref', 'typed'])}`);
  }
});
todo('the same Job_Code_No used twice', async () => {
  const [rows] = await pool.query(`SELECT ${q('Job_Code_No')} AS ref, COUNT(*) AS n FROM v_all_projects GROUP BY ref HAVING n > 1 LIMIT 50`);
  assert.equal(rows.length, 0, `${rows.length}+ duplicated codes, e.g.\n   ${show(rows, ['ref', 'n'])}`);
});
todo('projects with no Project Manager after cleaning', async () => {
  const n = Number((await one(`SELECT COUNT(*) AS n FROM v_all_projects WHERE ${q('Project Manager')} IS NULL`)).n);
  assert.equal(n, 0, `${n} projects show "Not set" as Project Manager`);
});
todo('Billed + Un-Billed does not equal Order Amt.', async () => {
  const [rows] = await pool.query(`SELECT ${q('Job_Code_No')} AS ref, ${V} AS v, ${B} AS b, ${U} AS u FROM v_all_projects WHERE ${V} IS NOT NULL AND ${B} IS NOT NULL AND ${U} IS NOT NULL AND ABS(${V} - ${B} - ${U}) > 1 LIMIT 200`);
  assert.equal(rows.length, 0, `${rows.length}+ projects, e.g.\n   ${show(rows, ['ref', 'v', 'b', 'u'])}`);
});
todo('rows of the table that are not projects (left out of every view)', async () => {
  const [rows] = await pool.query(`SELECT ${q('Job_Code_No')} AS ref, ${q('Customer Name')} AS customer FROM sample WHERE TRIM(${q('Job_Code_No')}) NOT REGEXP '^ACAPL/[0-9]+/[0-9]{2}-[0-9]{2}$' OR ${q('Job_Code_No')} IS NULL LIMIT 50`);
  assert.equal(rows.length, 0, `${rows.length}+ rows left out, e.g.\n   ${show(rows, ['ref', 'customer'])}`);
});
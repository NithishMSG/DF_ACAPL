// SYSTEM TEST 5 - THE ENTRY TAB (add / edit / delete) on a TEST COPY of the database. Never on your real data.
//
// Your real year views are READ-ONLY (that is the point of create_views.sql), so Entry cannot write to them. To test Entry this file
// builds a separate database called <DB_NAME>_test with real tables (one per year, same columns as the views) and a v_all_projects view over them,
// runs a copy of your server against it, and drops it at the end. It refuses to run unless the name ends in _test and differs from DB_NAME.
// Needs a MySQL user that may CREATE / DROP databases ending in _test. If yours may not, the tests are SKIPPED with the reason.
const test = require('node:test');
const assert = require('node:assert/strict');
const mysql = require('mysql2/promise');
const { config, q, makePool, startServer, client } = require('./helpers');

const LIVE = process.env.DB_NAME;
const TEST_DB = process.env.SYS_TEST_DB || (LIVE + '_test');
const PASSWORD = 'SysTest-Entry-1';
const YEAR = '2026-27';
const REF = (n, y = '26-27') => `ACAPL/${n}/${y}`;
let ready = false, why = '', srv, api, pool, token = {};

test.before(async () => {
  if (!/_test$/i.test(TEST_DB) || TEST_DB.toLowerCase() === String(LIVE).toLowerCase()) { why = `refusing to use "${TEST_DB}" (it must end in _test and differ from DB_NAME)`; return; }
  try {
    const admin = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, multipleStatements: false });
    await admin.query('DROP DATABASE IF EXISTS ' + q(TEST_DB));
    await admin.query('CREATE DATABASE ' + q(TEST_DB));
    for (const t of config.yearTables) {
      await admin.query(`CREATE TABLE ${q(TEST_DB)}.${q(t.table)} AS SELECT * FROM ${q(LIVE)}.${q(config.allView)} WHERE 1 = 0`);
      const [cols] = await admin.query('SELECT COLUMN_NAME AS n, COLUMN_TYPE AS ty FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND IS_NULLABLE = ?', [TEST_DB, t.table, 'NO']);
      for (const c of cols) await admin.query(`ALTER TABLE ${q(TEST_DB)}.${q(t.table)} MODIFY ${q(c.n)} ${c.ty} NULL`); // like the real table: nothing is required except the ACA Ref No
    }
    await admin.query(`CREATE VIEW ${q(TEST_DB)}.${q(config.allView)} AS ` + config.yearTables.map((t) => `SELECT * FROM ${q(TEST_DB)}.${q(t.table)}`).join(' UNION ALL '));
    await admin.end();
    pool = makePool(TEST_DB);
    srv = await startServer({ port: 3992, env: { DB_NAME: TEST_DB, ENTRY_PASSWORD: PASSWORD }, cfg: { ai: { enabled: false }, cacheSeconds: 30 } });
    api = client(srv.base);
    token = { 'X-Entry-Token': (await api.post('/api/entry/login', { password: PASSWORD })).json.token };
    ready = true;
  } catch (e) { why = 'could not build the test database: ' + e.message; }
});
test.after(async () => {
  if (srv) await srv.stop();
  if (pool) await pool.end();
  if (/_test$/i.test(TEST_DB) && TEST_DB.toLowerCase() !== String(LIVE).toLowerCase()) {
    try { const a = await mysql.createConnection({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD }); await a.query('DROP DATABASE IF EXISTS ' + q(TEST_DB)); await a.end(); } catch (e) { /* nothing to clean */ }
  }
});
const go = (t) => { if (!ready) { t.skip(why); return false; } return true; };
const add = (values, year = YEAR) => api.post('/api/entry/add', { year, values }, token);
const rowOf = async (ref, table = 'projects_2026_27') => (await pool.query(`SELECT * FROM ${q(table)} WHERE ${q('Job_Code_No')} = ?`, [ref]))[0];
const projects = (filters) => api.post('/api/projects', filters).then((r) => r.json);
const base = (n, extra = {}) => ({ Job_Code_No: REF(n), 'Customer Name': 'SYSTEM TEST CUSTOMER', 'Project Manager': 'Test Manager', 'Order Amt.': '1234567.50', 'Due Date': '2027-01-15', 'Procurement Status': 'In progress', Job_Code_Desc: 'system test', ...extra });

test('the form is built from the real table (columns and the key)', async (t) => {
  if (!go(t)) return;
  const r = await api.get('/api/entry/columns?year=' + YEAR, token);
  assert.equal(r.status, 200);
  assert.ok(r.json.columns.some((c) => c.name === 'Job_Code_No' && c.required), 'the ACA Ref No is required');
  assert.ok(r.json.columns.find((c) => c.name === 'Order Amt.').kind === 'money');
  assert.ok(r.json.columns.find((c) => c.name === 'Procurement Status').kind === 'enum');
  assert.deepEqual(r.json.keyColumns, ['Job_Code_No']);
});
test('add: the project is saved, and the table shows it AT ONCE (the short memory is emptied)', async (t) => {
  if (!go(t)) return;
  assert.equal((await projects({ customer: ['SYSTEM TEST CUSTOMER'] })).count, 0); // asked now, so it is remembered as 0
  const r = await add(base(9001));
  assert.equal(r.status, 200); assert.deepEqual(r.json, { ok: true });
  const [row] = await rowOf(REF(9001));
  assert.equal(Number(row['Order Amt.']), 1234567.5); assert.equal(row['Due Date'], '2027-01-15'); assert.equal(row['Customer Name'], 'SYSTEM TEST CUSTOMER');
  assert.equal((await projects({ customer: ['SYSTEM TEST CUSTOMER'] })).count, 1, 'a remembered answer must not hide the new project');
  assert.ok((await api.post('/api/options', {})).json.customer.includes('SYSTEM TEST CUSTOMER'), 'it appears in the dropdown');
});
test('the new project is found by the Custom chat, with the right figures', async (t) => {
  if (!go(t)) return;
  const r = await api.post('/api/report', { question: 'customer and value of system test customer', fresh: true });
  assert.equal(r.status, 200);
  assert.equal(r.json.count, 1);
  assert.equal(Number(r.json.rows[0]['Order Amt.']), 1234567.5);
});
test('add: bad input is refused with a plain message and nothing is saved', async (t) => {
  if (!go(t)) return;
  const bad = [
    [base(9001), /already exists/i, 'the same ACA Ref No twice'],
    [{ ...base(9002), Job_Code_No: '' }, /ACA Ref No is required/i, 'no ACA Ref No'],
    [{}, /at least one field/i, 'nothing filled in'],
    [{ ...base(9002), 'Order Amt.': '12,34' }, /amount in rupees/i, 'a comma in an amount'],
    [{ ...base(9002), 'Order Amt.': '-5' }, /amount in rupees/i, 'a negative amount'],
    [{ ...base(9002), 'Due Date': '15-01-2027' }, /must be a date/i, 'a wrong date'],
    [{ ...base(9002), 'Procurement Status': 'Maybe' }, /not allowed/i, 'a status that is not in the list'],
    [{ ...base(9002), 'No Such Column': 'x' }, /no column called/i, 'an unknown column'],
    [{ ...base(9002), 'Customer Name': "x'); DROP TABLE projects_2026_27; --" }, null, 'SQL in a text box (must be stored as plain text)'],
  ];
  for (const [values, expected, label] of bad) {
    const r = await add(values);
    if (expected) { assert.equal(r.status, 400, label); assert.match(r.json.error, expected, label); }
    else assert.equal(r.status, 200, label);
  }
  assert.equal((await rowOf(REF(9002))).length, 1, 'only the SQL-text project was saved, as plain text');
  assert.equal((await rowOf(REF(9002)))[0]['Customer Name'], "x'); DROP TABLE projects_2026_27; --");
  assert.ok((await pool.query('SELECT COUNT(*) AS n FROM projects_2026_27'))[0][0].n >= 2, 'the table is still there');
  await api.post('/api/entry/delete', { year: YEAR, key: { Job_Code_No: REF(9002) } }, token);
});
test('load and update: the change is saved and shown at once', async (t) => {
  if (!go(t)) return;
  const loaded = await api.get(`/api/entry/load?year=${YEAR}&acaRef=${encodeURIComponent(REF(9001))}`, token);
  assert.equal(loaded.status, 200);
  assert.deepEqual(loaded.json.key, { Job_Code_No: REF(9001) });
  const r = await api.post('/api/entry/update', { year: YEAR, key: loaded.json.key, values: { 'Order Amt.': '2000000', 'Procurement Status': 'Completed' } }, token);
  assert.deepEqual(r.json, { ok: true });
  assert.equal(Number((await rowOf(REF(9001)))[0]['Order Amt.']), 2000000);
  assert.equal((await projects({ customer: ['SYSTEM TEST CUSTOMER'], procStatus: ['Completed'] })).count, 1);
});
test('update: a wrong key, an empty change and a clash with another ACA Ref No are refused', async (t) => {
  if (!go(t)) return;
  assert.match((await api.post('/api/entry/update', { year: YEAR, key: { Job_Code_No: REF(8888) }, values: { 'Order Amt.': '1' } }, token)).json.error, /no longer exists/i);
  assert.match((await api.post('/api/entry/update', { year: YEAR, key: { Job_Code_No: REF(9001) }, values: {} }, token)).json.error, /no changes/i);
  assert.equal((await add(base(9003))).status, 200);
  const clash = await api.post('/api/entry/update', { year: YEAR, key: { Job_Code_No: REF(9003) }, values: { Job_Code_No: REF(9001) } }, token);
  assert.equal(clash.status, 400); assert.match(clash.json.error, /already exists/i);
  assert.match((await api.post('/api/entry/update', { year: YEAR, key: {}, values: { 'Order Amt.': '1' } }, token)).json.error, /could not be identified/i);
});
test('two rows with the same ACA Ref No (made behind the app\'s back): update and delete change NOTHING', async (t) => {
  if (!go(t)) return;
  await pool.query(`INSERT INTO projects_2026_27 (${q('Job_Code_No')}, ${q('Customer Name')}) VALUES (?, 'DUP A'), (?, 'DUP B')`, [REF(9004), REF(9004)]);
  const key = { Job_Code_No: REF(9004) };
  assert.match((await api.post('/api/entry/update', { year: YEAR, key, values: { 'Customer Name': 'CHANGED' } }, token)).json.error, /More than one/i);
  assert.match((await api.post('/api/entry/delete', { year: YEAR, key }, token)).json.error, /More than one/i);
  assert.deepEqual((await rowOf(REF(9004))).map((r) => r['Customer Name']).sort(), ['DUP A', 'DUP B']);
  await pool.query(`DELETE FROM projects_2026_27 WHERE ${q('Job_Code_No')} = ?`, [REF(9004)]);
});
test('10 people adding different projects at once: all 10 are saved', async (t) => {
  if (!go(t)) return;
  const results = await Promise.all(Array.from({ length: 10 }, (_, i) => add(base(9100 + i, { 'Customer Name': 'PARALLEL TEST' }))));
  results.forEach((r) => assert.equal(r.status, 200, r.text));
  assert.equal((await pool.query('SELECT COUNT(*) AS n FROM projects_2026_27 WHERE `Customer Name` = ?', ['PARALLEL TEST']))[0][0].n, 10);
});
// Warnings about gaps the app does not guard against (todo = they report but do not fail the run).
test('race: 10 people adding the SAME ACA Ref No at once must give exactly ONE project', { todo: 'there is no unique key in the table, so check-then-insert can race' }, async (t) => {
  if (!go(t)) return;
  const results = await Promise.all(Array.from({ length: 10 }, () => add(base(9200, { 'Customer Name': 'RACE TEST' }))));
  const saved = (await rowOf(REF(9200))).length;
  assert.equal(saved, 1, `${saved} copies of ${REF(9200)} were saved (${results.filter((r) => r.status === 200).length} answers said ok)`);
});
test('an ACA Ref No whose year part does not match the chosen year must be refused', { todo: 'the app does not compare them' }, async (t) => {
  if (!go(t)) return;
  const r = await add(base(9300, { Job_Code_No: REF(9300, '24-25') }), YEAR); // a 2024-25 code typed into the 2026-27 table
  assert.equal(r.status, 400, 'it was saved in the 2026-27 table but the page will show it under 2024-25');
});
test('delete: the project is gone from MySQL and from the table at once; deleting it again is refused', async (t) => {
  if (!go(t)) return;
  const before = (await projects({ customer: ['SYSTEM TEST CUSTOMER'] })).count;
  const r = await api.post('/api/entry/delete', { year: YEAR, key: { Job_Code_No: REF(9001) } }, token);
  assert.deepEqual(r.json, { ok: true });
  assert.equal((await rowOf(REF(9001))).length, 0);
  assert.equal((await projects({ customer: ['SYSTEM TEST CUSTOMER'] })).count, before - 1);
  assert.match((await api.post('/api/entry/delete', { year: YEAR, key: { Job_Code_No: REF(9001) } }, token)).json.error, /no longer exists/i);
});
test('a year that does not exist is refused', async (t) => {
  if (!go(t)) return;
  assert.match((await add(base(9400), '1999-00')).json.error, /valid year/i);
});
test('after logout Entry is locked again', async (t) => {
  if (!go(t)) return;
  await api.post('/api/entry/logout', {}, token);
  assert.equal((await add(base(9500))).status, 401);
  assert.equal((await rowOf(REF(9500))).length, 0);
});

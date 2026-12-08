// server.js started for real, with a FAKE database (no MySQL needed). The tests call the web routes like the page does.
const Module = require('node:module');
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../config');
config.ai.enabled = false;
delete process.env.ENTRY_PASSWORD; // the Entry tab must stay locked without a password

const names = [...new Set([...config.listColumns.map((c) => c.column), ...config.exportExtraColumns.map((c) => c.column), ...Object.values(config.columns).filter((n) => n !== 'year'), config.statusColumn, 'Un-Billed Amt.'])];
const sqlSeen = [];
const pool = {
  async query(sql) {
    sqlSeen.push(sql);
    if (/^\s*SELECT \* FROM/i.test(sql)) return [[{}], names.map((name) => ({ name }))]; // the start-up check of the columns
    if (/GROUP BY COALESCE/.test(sql)) return [[{ g0: 'TATA STEEL', __count: 3, m0: '900.00' }, { g0: 'SAIL', __count: 2, m0: '500' }]];
    if (/COUNT\(\*\) AS n/.test(sql)) return [[{ n: 14, t0: '12345.5', t1: 1, t2: 1 }]];
    return [[{ 'Job_Code_No': 'ACAPL/1/25-26', 'Customer Name': 'TATA STEEL', 'Order Amt.': '900.00' }]];
  },
};
const load = Module._load;
Module._load = function (request, ...rest) { return request === 'mysql2/promise' ? { createPool: () => pool } : load.call(this, request, ...rest); };
process.env.PORT = '3991';
process.env.HOST = '127.0.0.1';
require('../server');
const base = 'http://127.0.0.1:3991';
const post = (url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test.before(() => new Promise((resolve) => setTimeout(resolve, 600))); // the server starts and checks the (fake) database
test.after(() => setTimeout(() => process.exit(0), 100).unref === undefined ? 0 : setTimeout(() => process.exit(0), 100)); // the server keeps listening, so end the test process

test('GET /api/config: the settings the page needs', async () => {
  const r = await fetch(base + '/api/config');
  assert.equal(r.status, 200);
  const c = await r.json();
  assert.ok(Array.isArray(c.listColumns) && c.listColumns.length > 0);
  assert.ok(c.columns && c.totalColumn);
  assert.equal(c.ai, undefined, 'the AI settings are not sent to the page');
  assert.equal(JSON.stringify(c).includes('PASSWORD'), false);
});
test('POST /api/report: a grouped report with an answer', async () => {
  const r = await post('/api/report', { question: 'which customer has the highest value?', fresh: true });
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.grouped, true);
  assert.equal(d.answer.kind, 'max');
  assert.equal(d.answer.group.value, 'TATA STEEL');
  assert.equal(d.columns[0].column, 'Customer Name');
});
test('POST /api/report: a count answer', async () => {
  const d = await (await post('/api/report', { question: 'how many projects', fresh: true })).json();
  assert.deepEqual(d.answer, { kind: 'count', n: 14 });
});
test('POST /api/report: a follow-up uses the report on screen', async () => {
  const d = await (await post('/api/report', { question: 'top 3', previous: { columns: ['Customer Name', 'Order Amt.'], filters: {} } })).json();
  assert.equal(d.followUp, true);
  assert.equal(d.limit, 3);
  assert.deepEqual(d.columns.map((c) => c.column), ['Customer Name', 'Order Amt.']);
});
test('POST /api/report: an empty question is a message, not a crash', async () => {
  const r = await post('/api/report', { question: '' });
  assert.ok(r.status >= 400 && r.status < 500);
  assert.ok((await r.json()).error);
});
test('POST /api/report: garbage in the body is handled', async () => {
  const r = await post('/api/report', { question: 12345, previous: 'x', fresh: 'yes' });
  assert.ok(r.status < 500);
});
test('POST /api/export/report: an Excel file, with the skills', async () => {
  const r = await post('/api/export/report', { filters: {}, columns: ['Customer Name', 'Order Amt.'], group: 'Customer Name', sort: { column: 'Order Amt.', dir: 'desc' }, limit: 5 });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /spreadsheetml/);
  assert.match(r.headers.get('content-disposition'), /filename="Adarsha_Report_.*\.xlsx"/);
  const buf = Buffer.from(await r.arrayBuffer());
  assert.equal(buf.toString('latin1', 0, 2), 'PK');
});
test('POST /api/export/report: an injection attempt in sort / group never reaches the SQL', async () => {
  sqlSeen.length = 0;
  await post('/api/export/report', { filters: {}, columns: ['Customer Name'], group: 'x`; DROP TABLE sample; --', sort: { column: 'y`; DROP', dir: 'asc; DROP' }, limit: '5; DROP' });
  assert.ok(sqlSeen.length > 0);
  assert.ok(!sqlSeen.some((s) => /DROP/i.test(s)));
});
test('POST /api/export/report: no columns is a message', async () => {
  const r = await post('/api/export/report', { filters: {}, columns: [] });
  assert.ok(r.status >= 400 && r.status < 500);
});
test('POST /api/projects and /api/options answer', async () => {
  assert.equal((await post('/api/projects', {})).status, 200);
  assert.equal((await post('/api/options', {})).status, 200);
});
test('Entry tab: locked without a password; the add route refuses', async () => {
  const r = await post('/api/entry/add', { values: { Job_Code_No: 'ACAPL/9/26-27' } });
  assert.equal(r.status, 401);
  const login = await post('/api/entry/login', { password: 'anything' });
  assert.ok(login.status >= 400);
});
test('an unknown route is not a server error', async () => {
  const r = await fetch(base + '/api/does-not-exist');
  assert.ok(r.status < 500);
});

// queries.js with a FAKE database: the tests read the SQL and the parameters the app would send to MySQL.
const test = require('node:test');
const assert = require('node:assert/strict');
const config = require('../config');
const queries = require('../queries');
const { fakePool } = require('./helpers');

const NAMES = ['Customer Name', 'Order Amt.', 'Billed Amt.'];
const sqlOf = (pool, i = 0) => pool.calls[i].sql;

test('getReport: asks for ONE valid column list, ignores unknown names', async () => {
  const pool = fakePool();
  await queries.getReport(pool, {}, ['Customer Name', 'Not A Column; DROP TABLE x', 'Customer Name']);
  const sql = sqlOf(pool);
  assert.ok(!/DROP TABLE/i.test(sql));
  assert.equal((sql.match(/SELECT `Customer Name` FROM/g) || []).length, 1); // listed once
});
test('getReport: no valid column is a message for the person', async () => {
  await assert.rejects(() => queries.getReport(fakePool(), {}, ['nope']), (e) => e.isUser === true && /at least one column/.test(e.message));
  await assert.rejects(() => queries.getReport(fakePool(), {}, 'not a list'), (e) => e.isUser === true);
});
test('getReport: values travel as parameters, never inside the SQL text (SQL injection)', async () => {
  const pool = fakePool();
  const evil = "x'; DROP TABLE sample; --";
  await queries.getReport(pool, { customer: [evil], incharge: [evil], year: [evil], procStatus: [evil], amountColumn: 'Order Amt.', amountMin: '5', expiryFrom: '2026-01-01' }, NAMES);
  for (const call of pool.calls) {
    assert.ok(!/DROP TABLE/i.test(call.sql), call.sql);
    assert.ok(call.params.some((p) => String(p).includes('DROP TABLE')));
    assert.equal((call.sql.match(/\?/g) || []).length, call.params.length); // one ? for each parameter
  }
});
test('getReport: status filter is a lowercase, escaped, anchored pattern', async () => {
  const pool = fakePool();
  await queries.getReport(pool, { procStatus: ['In Progress', 'Not set'] }, NAMES);
  const call = pool.calls[0];
  assert.ok(call.params.includes('^in progress([^a-z0-9].*)?$'));
  assert.match(call.sql, /NULLIF\(TRIM\(`Procurement Status`\), ''\) IS NULL/);
  const pool2 = fakePool();
  await queries.getReport(pool2, { procStatus: ['a.b(c)'] }, NAMES);
  assert.ok(pool2.calls[0].params.includes('^a\\.b\\(c\\)([^a-z0-9].*)?$'));
});
test('getReport: amount and date conditions', async () => {
  const pool = fakePool();
  await queries.getReport(pool, { amountColumn: 'Billed Amt.', amountMin: 100, amountMax: '200', expiryFrom: '2026-04-01', expiryTo: '2027-03-31' }, NAMES);
  const call = pool.calls[0];
  assert.match(call.sql, /COALESCE\(`Billed Amt\.`, 0\) >= \?/);
  assert.match(call.sql, /COALESCE\(`Billed Amt\.`, 0\) <= \?/);
  assert.match(call.sql, /DATE\(`Due Date`\) >= \?/);
  assert.deepEqual(call.params.slice(-4), ['2026-04-01', '2027-03-31', 100, 200]);
});
test('getReport: no filters, no WHERE; rows are cut at maxRows', async () => {
  const pool = fakePool();
  await queries.getReport(pool, {}, NAMES);
  assert.ok(!/AS combined WHERE/.test(sqlOf(pool))); // the year list inside the source has its own WHERE; the outer query has none
  assert.match(sqlOf(pool), new RegExp(`LIMIT ${config.maxRows}$`));
});
test('getReport: count and totals come from the second query', async () => {
  const pool = fakePool([[/COUNT\(\*\) AS n/, [{ n: 14, t0: '300.50', t1: '10' }]], [/SELECT `Customer Name`/, [{ 'Customer Name': 'A', 'Order Amt.': '1', 'Billed Amt.': '1' }]]]);
  const d = await queries.getReport(pool, {}, NAMES);
  assert.equal(d.count, 14);
  assert.deepEqual(d.totals, { 'Order Amt.': 300.5, 'Billed Amt.': 10 });
  assert.equal(d.truncated, true); // 14 projects match, 1 row came back
  assert.deepEqual(d.columns.map((c) => c.column), NAMES);
});

// ---- the skills: sort, limit, group ----
test('sort: only a known column and ASC / DESC reach the SQL', async () => {
  const pool = fakePool();
  await queries.getReport(pool, {}, NAMES, undefined, { sort: { column: 'Order Amt.', dir: 'asc' } });
  assert.match(sqlOf(pool), /ORDER BY `Order Amt\.` IS NULL, `Order Amt\.` ASC, `year` DESC/);
  const pool2 = fakePool();
  await queries.getReport(pool2, {}, NAMES, undefined, { sort: { column: 'evil`; DROP', dir: 'sideways; DROP' } });
  assert.ok(!/evil|DROP/.test(sqlOf(pool2)));
  assert.match(sqlOf(pool2), /ORDER BY `year` DESC/);
});
test('limit: top N is used, but never more than the row cap; totals are of the rows shown', async () => {
  const pool = fakePool([[/COUNT\(\*\) AS n/, [{ n: 50, t0: '999', t1: '999' }]], [/SELECT `Customer Name`/, [{ 'Order Amt.': '10', 'Billed Amt.': '1' }, { 'Order Amt.': '20', 'Billed Amt.': '2' }]]]);
  const d = await queries.getReport(pool, {}, NAMES, undefined, { limit: 2 });
  assert.match(sqlOf(pool), /LIMIT 2$/);
  assert.equal(d.count, 2); assert.equal(d.of, 50); assert.equal(d.limited, true); assert.equal(d.truncated, false);
  assert.deepEqual(d.totals, { 'Order Amt.': 30, 'Billed Amt.': 3 });
  const pool2 = fakePool();
  await queries.getReport(pool2, {}, NAMES, undefined, { limit: 99999999 });
  assert.match(sqlOf(pool2), new RegExp(`LIMIT ${config.maxRows}$`));
});
test('group: one GROUP BY query with COUNT and SUM; empty names become "Not set"', async () => {
  const pool = fakePool([[/GROUP BY/, [{ g0: 'TATA', __count: 3, m0: '900.00', m1: null }, { g0: 'SAIL', __count: 2, m0: '500', m1: '5' }]]]);
  const d = await queries.getReport(pool, {}, NAMES, undefined, { group: 'Customer Name', sort: { column: 'Order Amt.', dir: 'desc' } });
  assert.equal(pool.calls.length, 1);
  const sql = sqlOf(pool);
  assert.match(sql, /COALESCE\(NULLIF\(TRIM\(`Customer Name`\), ''\), 'Not set'\) AS g0/);
  assert.match(sql, /COUNT\(\*\) AS `__count`/);
  assert.match(sql, /SUM\(`Order Amt\.`\) AS `m0`, SUM\(`Billed Amt\.`\) AS `m1`/);
  assert.match(sql, /ORDER BY `m0` DESC, g0 ASC/);
  assert.equal(d.grouped, true);
  assert.deepEqual(d.columns.map((c) => c.label), ['Customer Name', 'Projects', 'Order Amt.', 'Billed Amt.']);
  assert.deepEqual(d.rows[0], { 'Customer Name': 'TATA', __count: 3, 'Order Amt.': 900, 'Billed Amt.': 0 }); // NULL sum = 0
  assert.deepEqual(d.totals, { __count: 5, 'Order Amt.': 1400, 'Billed Amt.': 5 });
  assert.equal(d.count, 2); assert.equal(d.projects, 5);
});
test('group: sorted by the number of projects, and count-only groups', async () => {
  const pool = fakePool([[/GROUP BY/, [{ g0: 'A', __count: 7 }]]]);
  const d = await queries.getReport(pool, {}, ['Project Manager'], undefined, { group: 'Project Manager', sort: { column: '__count', dir: 'asc' }, limit: 3 });
  assert.match(sqlOf(pool), /ORDER BY `__count` ASC, g0 ASC LIMIT 3$/);
  assert.ok(!/SUM\(/.test(sqlOf(pool)));
  assert.deepEqual(d.columns.map((c) => c.column), ['Project Manager', '__count']);
});
test('group: a money column or an unknown column is not a group (normal report instead)', async () => {
  const pool = fakePool();
  const d = await queries.getReport(pool, {}, NAMES, undefined, { group: 'Order Amt.' });
  assert.ok(!/GROUP BY/.test(sqlOf(pool)));
  assert.equal(d.grouped, undefined);
  const pool2 = fakePool();
  await queries.getReport(pool2, {}, NAMES, undefined, { group: 'x`; DROP' });
  assert.ok(!/DROP|GROUP BY/.test(sqlOf(pool2)));
});
test('group: the filters still apply (and as parameters)', async () => {
  const pool = fakePool();
  await queries.getReport(pool, { customer: ['TATA'] }, NAMES, undefined, { group: 'Project Manager' });
  assert.match(sqlOf(pool), /WHERE TRIM\(`Customer Name`\) IN \(\?\)/);
  assert.deepEqual(pool.calls[0].params, ['TATA']);
});

// ---- cache ----
test('getOptions: the same question is answered from memory (cacheSeconds)', async () => {
  const pool = fakePool();
  const filters = { customer: [], incharge: [], acaRef: [], year: [], segment: [], procStatus: [] };
  await queries.getOptions(pool, filters).catch(() => {});
  const first = pool.calls.length;
  await queries.getOptions(pool, filters).catch(() => {});
  if (Number(config.cacheSeconds) > 0) assert.equal(pool.calls.length, first);
  else assert.ok(true);
});

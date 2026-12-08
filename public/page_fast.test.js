// v39 unit tests: the fast page questions (getOptionsFast, getTable, getCharts, getPage). No database needed: a fake pool records the SQL.
// Put this file in DF_ACAPL\test. Run: npm test
const test = require('node:test');
const assert = require('node:assert');
const config = require('../config');
const queries = require('../queries');

const none = { acaRef: [], year: [], incharge: [], customer: [], segment: [], procStatus: [], expiryFrom: '', expiryTo: '', amountColumn: '', amountMin: '', amountMax: '' };
const money = config.listColumns.filter((c) => c.type === 'money').map((c) => c.column);

// A fake pool: answers with `reply(sql)` and remembers every question.
function fakePool(reply) {
  const asked = [];
  return { asked, query: async (sql, params) => { asked.push({ sql, params }); return [reply(sql, params), []]; } };
}
const placeholders = (sql) => (sql.match(/\?/g) || []).length;

test('getOptionsFast: ONE question for all the dropdown lists, with matching parameters', async () => {
  const pool = fakePool(() => []);
  const filters = { ...none, year: ['2025-26'], customer: ['Tata'], incharge: ['A B'], expiryFrom: '2026-01-01' };
  await queries.getOptionsFast(pool, filters);
  assert.strictEqual(pool.asked.length, 1);
  const { sql, params } = pool.asked[0];
  assert.match(sql, /^WITH combined AS \(/);
  assert.match(sql, /LIMIT 18446744073709551615\)/, 'the block must be kept whole so MySQL builds the view once');
  assert.strictEqual(placeholders(sql), params.length);
  assert.ok(!/Tata/.test(sql), 'values travel as parameters, never inside the SQL text');
  assert.ok(params.includes('Tata') && params.includes('2025-26'));
});

test('getOptionsFast: sorts the lists into the same keys as getOptions and keeps the fixed status list', async () => {
  const pool = fakePool(() => [{ k: 'year', v: '2026-27' }, { k: 'year', v: '2025-26' }, { k: 'customer', v: 'Tata' }]);
  const r = await queries.getOptionsFast(pool, none);
  assert.deepStrictEqual(r.year, ['2026-27', '2025-26']);
  assert.deepStrictEqual(r.customer, ['Tata']);
  assert.deepStrictEqual(r.acaRef, []);
  assert.deepStrictEqual(r.procStatus, config.statusBars);
});

test('getOptionsFast: a hostile value is only ever a parameter', async () => {
  const pool = fakePool(() => []);
  await queries.getOptionsFast(pool, { ...none, customer: ["x'; DROP TABLE sample; --"] });
  assert.ok(!/DROP TABLE/.test(pool.asked[0].sql));
});

test('getTable: when all projects fit, one question only, and the totals are exact', async () => {
  const col = money[0];
  const rows = [{ [col]: '0.10' }, { [col]: '0.20' }, { [col]: null }, { [col]: '1234567.89' }];
  const pool = fakePool(() => rows);
  const r = await queries.getTable(pool, { ...none, segment: ['t1'] }, 100);
  assert.strictEqual(pool.asked.length, 1);
  assert.strictEqual(r.count, 4);
  assert.strictEqual(r.totals[col], 1234568.19, '0.1 + 0.2 + 1234567.89 with no floating point drift');
  assert.strictEqual(r.total, r.totals[config.totalColumn]);
});

test('getTable: rows are only the columns the page reads (no details / Excel extras)', async () => {
  const pool = fakePool(() => []);
  await queries.getTable(pool, { ...none, segment: ['t2'] }, 100);
  const sql = pool.asked[0].sql;
  for (const extra of (config.exportExtraColumns || []).map((c) => c.column)) {
    const wanted = [config.columns.expiry, config.statusColumn, ...config.listColumns.map((c) => c.column)];
    if (!wanted.includes(extra)) assert.ok(!sql.split(' FROM ')[0].includes('`' + extra + '`'), extra + ' should not be selected');
  }
  assert.ok(sql.includes('`' + config.columns.acaRef + '`') && sql.includes('`' + config.columns.year + '`'));
});

test('getTable: a full list (rows = limit) asks MySQL for the real count and totals', async () => {
  const col = money[0];
  const pool = fakePool((sql) => (/COUNT\(\*\)/.test(sql) ? [{ n: 9000, t0: '5.50' }] : [{ [col]: '1.00' }, { [col]: '2.00' }]));
  const r = await queries.getTable(pool, { ...none, segment: ['t3'] }, 2);
  assert.strictEqual(pool.asked.length, 2);
  assert.strictEqual(r.count, 9000);
  assert.strictEqual(r.totals[money[0]], 5.5);
});

test('getCharts: segment and monthly answers are turned into numbers; rows without a month are dropped', async () => {
  const pool = fakePool((sql) => (/AS segment/.test(sql)
    ? [{ segment: 'A', n: '3', value: '10.5' }]
    : [{ manager: 'M', ym: '2026-04', n: '2', value: '7' }, { manager: 'M', ym: null, n: '1', value: '1' }]));
  const r = await queries.getCharts(pool, { ...none, segment: ['t4'] });
  assert.deepStrictEqual(r.segmentCounts, [{ segment: 'A', n: 3, value: 10.5 }]);
  if (config.monthlyDateColumn) assert.deepStrictEqual(r.monthlyCounts, [{ manager: 'M', ym: '2026-04', n: 2, value: 7 }]);
});

test('getPage: options and table come back together, and the same question is answered from memory', async () => {
  const pool = fakePool((sql) => (/^WITH/.test(sql) ? [{ k: 'year', v: '2026-27' }] : []));
  const f = { ...none, segment: ['t5'] };
  const a = await queries.getPage(pool, f);
  assert.deepStrictEqual(a.options.year, ['2026-27']);
  assert.ok(Array.isArray(a.rows) && a.count === 0);
  const before = pool.asked.length;
  await queries.getPage(pool, f);
  if (Number(config.cacheSeconds) !== 0) assert.strictEqual(pool.asked.length, before, 'second ask must not reach MySQL');
});

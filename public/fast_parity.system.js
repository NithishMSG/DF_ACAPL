// v39 system test (real MySQL, read-only): the new fast page questions must give EXACTLY the same answers as the old ones.
// Put this file in DF_ACAPL\system. Run: node --test system/fast_parity.system.js   (or npm run test:system)
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mysql = require('mysql2/promise');
const config = require('../config');
config.cacheSeconds = 0; // measure the database, not the short memory
const queries = require('../queries');

const E = { acaRef: [], year: [], incharge: [], customer: [], segment: [], procStatus: [], expiryFrom: '', expiryTo: '', amountColumn: config.totalColumn, amountMin: '', amountMax: '' };
let pool;
test.before(async () => {
  pool = mysql.createPool({ host: process.env.DB_HOST || 'localhost', port: Number(process.env.DB_PORT) || 3306, user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_NAME, dateStrings: true, connectionLimit: 6 });
});
test.after(async () => { await pool.end(); });

// A repeatable spread of filter combinations built from the real values.
async function cases() {
  const all = await queries.getOptions(pool, E);
  const pick = (list, n, seed) => (list.length ? Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(seed * 7 + i * 13) % list.length]) : []);
  const out = [E];
  for (let i = 1; i <= 24; i++) {
    const f = { ...E };
    if (i % 2) f.year = pick(all.year, 1 + (i % 3), i);
    if (i % 3 === 0) f.incharge = pick(all.incharge, 1 + (i % 2), i);
    if (i % 4 === 0) f.customer = pick(all.customer, 1 + (i % 4), i);
    if (i % 5 === 0) f.segment = pick(all.segment, 2, i);
    if (i % 6 === 0) f.procStatus = pick(all.procStatus, 1, i);
    if (i % 7 === 0) f.acaRef = pick(all.acaRef, 3, i);
    if (i % 8 === 0) { f.expiryFrom = '2024-01-01'; f.expiryTo = '2026-12-31'; }
    if (i % 9 === 0) { f.amountMin = 1000000; f.amountMax = i % 2 ? 40000000 : ''; }
    out.push(f);
  }
  out.push({ ...E, customer: ['no such customer ZZZ'] });
  return out;
}

test('fast dropdown lists = old dropdown lists (same values, same order)', async () => {
  for (const f of await cases()) {
    const [oldO, newO] = await Promise.all([queries.getOptions(pool, f), queries.getOptionsFast(pool, f)]);
    assert.deepStrictEqual(Object.keys(newO).sort(), Object.keys(oldO).sort());
    for (const k of Object.keys(oldO)) assert.deepStrictEqual(newO[k], oldO[k], `list "${k}" for ${JSON.stringify(f)}`);
  }
});

test('fast table = old table (rows, count, totals)', async () => {
  for (const f of await cases()) {
    const [oldP, newT] = await Promise.all([queries.getProjects(pool, f), queries.getTable(pool, f)]);
    assert.strictEqual(newT.count, oldP.count, 'count');
    assert.strictEqual(newT.rows.length, oldP.rows.length, 'row count');
    for (const c of Object.keys(newT.totals)) assert.ok(Math.abs(newT.totals[c] - oldP.totals[c]) < 0.005, `total of ${c}: ${newT.totals[c]} vs ${oldP.totals[c]}`);
    newT.rows.forEach((row, i) => { for (const col of Object.keys(row)) assert.strictEqual(String(row[col]), String(oldP.rows[i][col]), `row ${i} ${col}`); });
  }
});

test('fast chart data = old chart data', async () => {
  for (const f of await cases()) {
    const [oldP, newC] = await Promise.all([queries.getProjects(pool, f), queries.getCharts(pool, f)]);
    assert.deepStrictEqual(newC.segmentCounts, oldP.segmentCounts);
    assert.deepStrictEqual(newC.monthlyCounts, oldP.monthlyCounts);
  }
});

test('the fast page answer is quicker than the old two questions', async (t) => {
  const f = E;
  const time = async (fn) => { const s = Date.now(); for (let i = 0; i < 3; i++) await fn(); return (Date.now() - s) / 3; };
  const oldMs = await time(() => Promise.all([queries.getOptions(pool, f), queries.getProjects(pool, f)]));
  const newMs = await time(() => queries.getPage(pool, f));
  t.diagnostic(`old ${Math.round(oldMs)} ms, new ${Math.round(newMs)} ms`);
  assert.ok(newMs < oldMs, `new ${newMs} ms should be below old ${oldMs} ms`);
});

// SYSTEM TEST 2 - SPEED AND LOAD, on your real data. Read-only.
// The limits below are generous "does it feel OK on an office PC" limits. Change them in LIMITS if your PC is slow.
const test = require('node:test');
const assert = require('node:assert/strict');
const { config, startServer, client } = require('./helpers');

const LIMITS = { config: 500, options: 5000, projects: 5000, report: 5000, export: 20000, cachedAvg: 60, loadTotal: 40000 };
let srv, api;
const times = [];
const note = (name, ms) => times.push(`${name.padEnd(34)} ${String(Math.round(ms)).padStart(6)} ms`);
test.before(async () => { srv = await startServer({ port: 3982 }); api = client(srv.base); });
test.after(async () => {
  console.log('\nTIMINGS\n' + times.join('\n'));
  const slow = srv.logs.join('').split('\n').filter((l) => /\[slow\]/.test(l));
  if (slow.length) console.log('\nThe server itself logged slow queries:\n' + slow.join('\n'));
  await srv.stop();
});

test('every route answers within its limit (first time, nothing remembered)', async () => {
  const a = await api.get('/api/config'); note('GET  /api/config', a.ms); assert.ok(a.ms < LIMITS.config, 'config ' + a.ms);
  const o = await api.post('/api/options', {}); note('POST /api/options', o.ms); assert.equal(o.status, 200); assert.ok(o.ms < LIMITS.options, 'options ' + o.ms);
  const p = await api.post('/api/projects', {}); note('POST /api/projects (all)', p.ms); assert.equal(p.status, 200); assert.ok(p.ms < LIMITS.projects, 'projects ' + p.ms);
  const r = await api.post('/api/report', { question: 'customer, value and billed', fresh: true }); note('POST /api/report', r.ms); assert.equal(r.status, 200); assert.ok(r.ms < LIMITS.report, 'report ' + r.ms);
  const g = await api.post('/api/report', { question: 'total value per customer', fresh: true }); note('POST /api/report (grouped)', g.ms); assert.ok(g.ms < LIMITS.report, 'grouped ' + g.ms);
  const t = await api.post('/api/export/table', {}); note('POST /api/export/table (Excel)', t.ms); assert.equal(t.status, 200); assert.ok(t.ms < LIMITS.export, 'table excel ' + t.ms);
  const e = await api.post('/api/export/report', { filters: {}, columns: ['Customer Name', 'Order Amt.'] }); note('POST /api/export/report (Excel)', e.ms); assert.equal(e.status, 200); assert.ok(e.ms < LIMITS.export, 'report excel ' + e.ms);
});
test('the page never receives more rows than maxRows, and the answer is a sane size', async () => {
  const p = await api.post('/api/projects', {});
  assert.ok(p.json.rows.length <= Number(config.maxRows));
  assert.ok(p.buf.length < 25 * 1024 * 1024, 'answer size ' + p.buf.length);
  note('projects answer size (KB)', p.buf.length / 1024);
});
test('the short memory (cacheSeconds) makes a repeated question much faster', async (t) => {
  if (!(Number(config.cacheSeconds) > 0)) return t.skip('cacheSeconds is 0 in config.js');
  const filters = { year: [config.yearTables[0].year, config.yearTables[1].year] }; // a question nobody asked yet
  const first = await api.post('/api/projects', filters);
  const second = await api.post('/api/projects', filters);
  note('cache: first ask', first.ms); note('cache: asked again', second.ms);
  assert.deepEqual(second.json, first.json, 'the remembered answer must be the same');
  assert.ok(second.ms <= Math.max(60, first.ms * 0.6), `first ${Math.round(first.ms)} ms, again ${Math.round(second.ms)} ms`);
});
test('100 repeated (remembered) questions stay fast', async () => {
  const started = performance.now();
  for (let i = 0; i < 100; i++) assert.equal((await api.post('/api/projects', {})).status, 200);
  const avg = (performance.now() - started) / 100;
  note('100 remembered questions, average', avg);
  assert.ok(avg < LIMITS.cachedAvg, 'average ' + avg);
});
test('20 people at once: every answer is correct and nobody gets an error', async () => {
  const options = (await api.post('/api/options', {})).json;
  const names = options.customer.slice(0, 20);
  assert.ok(names.length > 0);
  const started = performance.now();
  const answers = await Promise.all(names.map((name, i) => (i % 3 === 0
    ? api.post('/api/report', { question: 'customer and value', fresh: true })
    : api.post('/api/projects', { customer: [name] }))));
  const took = performance.now() - started;
  note('20 at once (all done)', took);
  answers.forEach((a) => assert.equal(a.status, 200, a.text.slice(0, 200)));
  names.forEach((name, i) => { if (i % 3 !== 0) answers[i].json.rows.forEach((r) => assert.equal(String(r['Customer Name']).trim(), name, 'the answer of one person must never contain another person\'s rows')); });
  assert.ok(took < LIMITS.loadTotal, 'all 20 took ' + took);
});
test('the server is still healthy after the load', async () => {
  assert.equal((await api.get('/api/config')).status, 200);
  assert.equal(srv.child.exitCode, null, 'the server process must still be running');
});

// SYSTEM TEST 4 - THE LOCAL AI (Ollama). Most tests use a FAKE Ollama that this file starts, so they always run and are exact:
// they check that whatever the AI says (nothing, rubbish, hostile text, an error, a hang) the app stays safe and answers.
// The last group uses your REAL Ollama and is skipped when it is not running (or the model is not installed).
const test = require('node:test');
const assert = require('node:assert/strict');
const { config, makePool, startServer, client, fakeOllama } = require('./helpers');

const form = (over = {}) => ({ columns: [], all_columns: false, customers: [], managers: [], job_codes: [], years: [], statuses: [], amount_column: '', amount_min: 0, amount_max: 0, due_from: '', due_to: '', sort_by: '', sort_desc: true, top: 0, group_by: '', ...over });
const reply = (res, content) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ message: { content: typeof content === 'string' ? content : JSON.stringify(content) } })); };
const STUCK = 'zzzz qqqq'; // the quick reader understands nothing, so the AI is asked
const ask = (api, question, extra = {}) => api.post('/api/report', { question, fresh: true, ...extra });
let pool, anyCustomer;
test.before(async () => { pool = makePool(); anyCustomer = (await pool.query("SELECT TRIM(`Customer Name`) AS c FROM v_all_projects WHERE TRIM(`Customer Name`) <> '' GROUP BY c ORDER BY COUNT(*) DESC LIMIT 1"))[0][0].c; });
test.after(async () => { await pool.end(); });

// one server + one fake Ollama for a group of questions
async function withAi(port, behaviour, run, timeoutSeconds = 3) {
  const fake = await fakeOllama((req, res, body) => { if (req.url === '/api/chat') behaviour(req, res, body); else { res.setHeader('Content-Type', 'application/json'); res.end('{}'); } });
  const srv = await startServer({ port, cfg: { ai: { enabled: true, url: fake.url, model: 'fake-model', timeoutSeconds, always: false } } });
  try { await run(client(srv.base), srv); } finally { await srv.stop(); await fake.close(); }
}

test('Ollama not running: a clear question still works, a stuck one gets a helpful message', async () => {
  const srv = await startServer({ port: 3984, cfg: { ai: { enabled: true, url: 'http://127.0.0.1:1', timeoutSeconds: 3 } } });
  try {
    const api = client(srv.base);
    const ok = await ask(api, 'customer and value');
    assert.equal(ok.status, 200); assert.ok(!ok.json.empty, 'a clear question must not be empty: ' + JSON.stringify(ok.json.notes));
    const stuck = await ask(api, STUCK);
    assert.equal(stuck.status, 200);
    assert.equal(stuck.json.empty, true);
    assert.ok(stuck.json.notes.some((n) => /not running/i.test(n)), JSON.stringify(stuck.json.notes));
    assert.ok(stuck.ms < 8000, 'must answer quickly when Ollama is off: ' + Math.round(stuck.ms));
  } finally { await srv.stop(); }
});
test('Ollama hangs: the app gives up after the time-out and says so', { timeout: 60000 }, async () => {
  await withAi(3985, () => { /* never answers */ }, async (api) => {
    const r = await ask(api, STUCK);
    assert.equal(r.status, 200);
    assert.ok(r.ms >= 2500 && r.ms < 15000, 'time-out took ' + Math.round(r.ms) + ' ms (expected about 3000)');
    assert.ok(r.json.notes.some((n) => /took longer than/i.test(n)), JSON.stringify(r.json.notes));
    assert.equal((await ask(api, 'customer and value')).status, 200, 'a normal question still works afterwards');
  });
});
test('Ollama errors: model missing (404), server error (500), unreadable answer: each gives its own plain message', { timeout: 60000 }, async () => {
  const cases = [[(req, res) => { res.statusCode = 404; res.end('{}'); }, /not installed/i], [(req, res) => { res.statusCode = 500; res.end('boom'); }, /error \(500\)/i], [(req, res) => reply(res, 'this is not json at all'), /could not be read/i]];
  for (const [behaviour, expected] of cases) {
    await withAi(3986, behaviour, async (api) => {
      const r = await ask(api, STUCK);
      assert.equal(r.status, 200);
      assert.ok(r.json.notes.some((n) => expected.test(n)), `${expected}: ${JSON.stringify(r.json.notes)}`);
    });
  }
});
test('a good AI answer is used, and checked against the real customer names', async () => {
  await withAi(3987, (req, res) => reply(res, form({ columns: ['customer', 'value'], customers: [anyCustomer] })), async (api) => {
    const r = await ask(api, STUCK);
    assert.equal(r.status, 200);
    assert.equal(r.json.via, 'ai');
    assert.deepEqual([...r.json.filters.customer], [anyCustomer]);
    assert.deepEqual(r.json.columns.map((c) => c.label), ['Customer Name', 'Order Amt.']);
    assert.ok(r.json.rows.length > 0);
    assert.ok(r.json.notes.some((n) => /local AI/i.test(n)), 'the person is told the AI read it');
  });
});
test('an AI that invents a customer gets "could not find", not an empty or wrong report', async () => {
  await withAi(3988, (req, res) => reply(res, form({ columns: ['customer'], customers: ['ZZZQQQ'] })), async (api) => { // a made-up word: common words like "company" match real customers
    const r = await ask(api, STUCK);
    assert.equal(r.status, 200);
    assert.equal(r.json.empty, true, 'not empty: filters ' + JSON.stringify(r.json.filters) + ', notes ' + JSON.stringify(r.json.notes) + ', count ' + r.json.count);
    assert.ok(r.json.notes.some((n) => /could not find/i.test(n)), JSON.stringify(r.json.notes));
  });
});
test('a HOSTILE AI answer (SQL text, bad numbers and dates, huge lists) cannot hurt the database or the report', async () => {
  const before = Number((await pool.query('SELECT COUNT(*) AS n FROM sample'))[0][0].n);
  const hostile = form({
    columns: ['DROP TABLE sample', 'customer', '`; DELETE FROM sample; --', ...Array(50).fill('x'.repeat(500))], customers: ["x'; DROP TABLE sample; --", anyCustomer], managers: Array(100).fill("' OR 1=1 --"),
    years: ['2025-26; DROP', '9999-99'], statuses: ["'; DROP TABLE sample"], amount_column: 'value; DROP', amount_min: -5, amount_max: 1e308, due_from: 'not a date', due_to: '2026-13-45', sort_by: '`x`', top: 1e12, group_by: 'x`; DROP',
  });
  await withAi(3989, (req, res) => reply(res, hostile), async (api) => {
    const r = await ask(api, STUCK);
    assert.ok(r.status < 500, 'status ' + r.status + ' ' + r.text.slice(0, 200));
    if (r.json && !r.json.empty) {
      const allowed = new Set([...(await api.get('/api/config')).json.listColumns.map((c) => c.column), ...(await api.get('/api/config')).json.exportExtraColumns.map((c) => c.column), '__count']);
      r.json.columns.forEach((c) => assert.ok(allowed.has(c.column), 'unknown column: ' + c.column));
      assert.ok(r.json.rows.length <= config.maxRows);
    }
  });
  assert.equal(Number((await pool.query('SELECT COUNT(*) AS n FROM sample'))[0][0].n), before, 'the table must be unchanged');
});
test('a follow-up the quick reader understands never asks the AI at all', async () => {
  let asked = 0;
  await withAi(3990, (req, res) => { asked++; reply(res, form()); }, async (api) => {
    const first = (await ask(api, 'customer, value and billed')).json;
    const prev = { columns: first.columns.map((c) => c.column), filters: first.filters, sort: first.sort, limit: first.limit, group: first.group };
    const next = await api.post('/api/report', { question: 'first two columns', previous: prev });
    assert.equal(next.json.columns.length, 2);
    assert.equal(asked, 0, 'the AI must only be asked when the quick reader is stuck');
  });
});

// ---------------- the REAL Ollama ----------------
async function realOllama() {
  try {
    const r = await fetch(String(config.ai.url).replace(/\/+$/, '') + '/api/tags', { signal: AbortSignal.timeout(3000) });
    const models = ((await r.json()).models || []).map((m) => m.name);
    return models.includes(config.ai.model) ? { ok: true } : { ok: false, why: `Ollama runs, but the model ${config.ai.model} is not installed (ollama pull ${config.ai.model})` };
  } catch (e) { return { ok: false, why: 'Ollama is not running at ' + config.ai.url }; }
}
test('REAL Ollama: questions the quick reader cannot read are answered safely and within the time-out', { timeout: 240000 }, async (t) => {
  const have = await realOllama();
  if (!have.ok) return t.skip(have.why);
  const srv = await startServer({ port: 3991, cfg: { ai: { enabled: true, always: false } } });
  try {
    const api = client(srv.base);
    const options = (await api.post('/api/options', {})).json;
    const questions = ['give me the money details of every job that is finished', 'which jobs are late and what do we still need to bill for them', `show how much work we have from ${anyCustomer} please`];
    for (const question of questions) {
      const r = await ask(api, question);
      t.diagnostic(`"${question}" -> ${r.status}, ${Math.round(r.ms)} ms, via ${r.json && r.json.via}, columns ${r.json && r.json.columns && r.json.columns.map((c) => c.label).join(', ')}, notes ${r.json && r.json.notes && r.json.notes.join(' / ')}`);
      assert.equal(r.status, 200);
      assert.ok(r.ms < (Number(config.ai.timeoutSeconds) + 15) * 1000, 'took ' + Math.round(r.ms));
      if (r.json.via === 'ai') for (const c of r.json.filters.customer || []) assert.ok(options.customer.includes(c), 'the AI must not be able to invent a customer: ' + c);
    }
  } finally { await srv.stop(); }
});
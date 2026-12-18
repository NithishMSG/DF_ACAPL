// v53: the Custom tab understands everyday wording better. Run with:  node --test test/custom_human.test.js
// Needs no database and no Ollama: a tiny fake "Ollama" is started inside the test for the part about invented filters.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const config = require('../config');
const ask = require('../ask');
const intent = require('../intent');

const all = {
  customer: ['Tata Chemicals Ltd', 'JSW Steel Ltd', 'Danfoss Industries Pvt. Ltd.', 'Sr. Divisional Materials Manager', 'SAIL'],
  incharge: ['RAM', 'RAM DEV', 'Saravanan C', 'GAJENDRA'], acaRef: ['ACAPL/179/25-26'], year: ['2025-26', '2026-27'],
  procStatus: ['Completed', 'In progress', 'ORDER CANCELLED', 'Not set'], segment: ['Power', 'Steel'],
};
const now = new Date(2026, 11, 18);

// Runs several questions one after the other, like one chat: each report becomes "the report on screen" for the next question.
async function chat(questions) {
  let prev = null;
  const plans = [];
  for (const q of questions) {
    const p = await ask.reportPlanSmart(q, all, now, prev, false);
    plans.push(p);
    if (!p.empty) prev = { columns: p.columns.map((c) => c.column), filters: p.filters, group: p.group, sort: p.sort, limit: p.limit, ranks: p.ranks };
  }
  return plans;
}
const names = (p) => p.columns.map((c) => c.label);

test('"the least valued project ... just the customer in charge and the order value" = ONE project, three columns', async () => {
  const [p] = await chat(['get me the least valued project and i just want the customer in charge and the order value']);
  assert.deepStrictEqual(names(p), ['Customer Name', 'Project Manager', 'Order Amt.']);
  assert.strictEqual(p.limit, 1);
  assert.deepStrictEqual(p.sort, { column: 'Order Amt.', dir: 'asc' });
});

test('"the lowest and second lowest" (also "or" and a comma) = ranks 1 and 2', async () => {
  for (const joiner of ['and', 'or', ',']) {
    const [p] = await chat([`give me the customer , incharge, and order value for the lowest ${joiner} second lowest order value`]);
    assert.deepStrictEqual(p.ranks, [1, 2], joiner);
    assert.strictEqual(p.limit, 2);
    assert.deepStrictEqual(names(p), ['Customer Name', 'Project Manager', 'Order Amt.']);
  }
  const [q] = await chat(['second lowest and the lowest value']);
  assert.deepStrictEqual(q.ranks, [1, 2]);
  const [r] = await chat(['highest, second highest and third highest order value']);
  assert.deepStrictEqual(r.ranks, [1, 2, 3]);
});

test('"include the second lowest to this table" keeps the columns and the lowest already on screen', async () => {
  const [a, b, c] = await chat(['customer, incharge and order value of the least valued project', 'include the second lowest to this table', 'add the third lowest too']);
  assert.strictEqual(a.limit, 1);
  assert.deepStrictEqual(b.ranks, [1, 2]);
  assert.deepStrictEqual(names(b), ['Customer Name', 'Project Manager', 'Order Amt.']);
  assert.deepStrictEqual(c.ranks, [1, 2, 3]);
  assert.deepStrictEqual(names(c), ['Customer Name', 'Project Manager', 'Order Amt.']);
});

test('"add the lowest value to this table" adds rank 1 to the ranks on screen', async () => {
  const plans = await chat(['customer and order value for the second lowest order value', 'add the lowest value to this table']);
  assert.deepStrictEqual(plans[1].ranks, [1, 2]);
  assert.deepStrictEqual(names(plans[1]), ['Customer Name', 'Order Amt.']);
});

test('ranks counted "lowest first" are not mixed with "highest first"', async () => {
  const plans = await chat(['customer and order value for the second lowest order value', 'add the highest value to this table']);
  assert.deepStrictEqual(plans[1].ranks, [1]);
  assert.ok(plans[1].notes.some((n) => /cannot be mixed/.test(n)));
});

test('talking about the chat ("i meant", "i asked you to") is not read as data, and no false "I did not use" note', async () => {
  const [p] = await chat(['i meant the lowest order value']);
  assert.ok(!p.empty);
  assert.ok(!(p.notes || []).some((n) => /did not use/.test(n)), JSON.stringify(p.notes));
  const q = (await chat(['customer and value of tata', 'i asked you to add it to the previous table']))[1];
  assert.ok(q.empty);
  assert.ok(q.notes.some((n) => /not sure what to add/.test(n)));
});

test('the words "include", "this table" never trigger the unknown-word note', async () => {
  const plans = await chat(['customer and value of tata', 'include billed to this table']);
  assert.ok(!(plans[1].notes || []).some((n) => /did not use/.test(n)), JSON.stringify(plans[1].notes));
  assert.ok(names(plans[1]).includes('Billed Amt.'));
});

test('"customer in charge" means two columns', async () => {
  const [p] = await chat(['show customer in charge and the order value of jsw']);
  assert.deepStrictEqual(names(p), ['Customer Name', 'Project Manager', 'Order Amt.']);
});

test('older wording still reads the same', async () => {
  const [a] = await chat(['second highest value']);
  assert.deepStrictEqual(a.ranks, [2]);
  const [b] = await chat(['top 5 customers by value']);
  assert.strictEqual(b.limit, 5);
  assert.strictEqual(b.group, 'Customer Name');
  const [c] = await chat(['biggest projects expiring next month']);
  assert.ok(!c.limit);
  const h = intent.humanize('hello');
  assert.ok(h.reply);
});

test('the local AI cannot add a customer or a date nobody asked for', async (t) => {
  const reply = { columns: ['customer', 'order value'], all_columns: false, customers: ['Sr. Divisional Materials Manager'], managers: [], job_codes: [], years: ['2026-27'], statuses: [],
    amount_column: '', amount_min: 0, amount_max: 0, due_from: '2026-12-18', due_to: '2026-12-18', sort_by: 'value', sort_desc: true, top: 0, group_by: '' };
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ message: { content: JSON.stringify(reply) } })); }); });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const before = config.ai;
  config.ai = { enabled: true, url: `http://127.0.0.1:${server.address().port}`, model: 'fake', timeoutSeconds: 5 };
  t.after(() => { config.ai = before; server.close(); });
  const p = await ask.reportPlanSmart('zzqx blorp wibble', all, now, null, true);
  assert.ok(!p.empty, JSON.stringify(p.notes));
  assert.strictEqual(p.filters.customer.length, 0);
  assert.strictEqual(p.filters.year.length, 0);
  assert.ok(!p.filters.expiryFrom && !p.filters.expiryTo);
  assert.ok(p.notes.some((n) => /left it out|left out/.test(n)), JSON.stringify(p.notes));
  // a name the person DID type is still accepted
  reply.customers = ['JSW Steel Ltd'];
  const q = await ask.reportPlanSmart('zzqx blorp jsw wibble', all, now, null, true);
  assert.deepStrictEqual([...q.filters.customer], ['JSW Steel Ltd']);
});

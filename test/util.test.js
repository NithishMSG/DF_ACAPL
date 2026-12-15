// src/util.js (the page's helpers). It is an ES module, so it is copied to a temporary .mjs file and imported from there
// (this works the same on every Node version).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let util;
test.before(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'df-util-'));
  const file = path.join(dir, 'util.mjs');
  fs.copyFileSync(path.join(__dirname, '..', 'src', 'util.js'), file);
  util = await import(pathToFileURL(file).href);
});

test('formatValue: money in Indian grouping, dates as dd-mm-yyyy, empty as empty', () => {
  assert.equal(util.formatValue(1234567, 'money'), '12,34,567');
  assert.equal(util.formatValue('12500000', 'money'), '1,25,00,000');
  assert.equal(util.formatValue('2026-03-30', ''), '30-03-2026');
  assert.equal(util.formatValue('2026-03-30 10:00:00', ''), '30-03-2026');
  assert.equal(util.formatValue(null, 'money'), '');
  assert.equal(util.formatValue('', ''), '');
  assert.equal(util.formatValue(undefined), '');
  assert.equal(util.formatValue('ACAPL/78/14-15'), 'ACAPL/78/14-15');
  assert.equal(util.formatValue('abc', 'money'), 'abc'); // not a number: shown as it is
});
test('titleCase: names and statuses', () => {
  assert.equal(util.titleCase('TATA STEEL LIMITED'), 'Tata Steel Limited');
  assert.equal(util.titleCase('order cancelled'), 'Order Cancelled');
  assert.equal(util.titleCase('SARAVANAN CHANDRASEKARAN'), 'Saravanan Chandrasekaran');
  assert.equal(util.titleCase(''), '');
  assert.equal(util.titleCase(null), '');
});
test('titleCase: acronyms stay in capitals, small words stay small (but not the first)', () => {
  assert.equal(util.titleCase('bhel'), 'BHEL');
  assert.equal(util.titleCase('jsw steel'), 'JSW Steel');
  assert.equal(util.titleCase('ministry of steel and mines'), 'Ministry of Steel and Mines');
  assert.equal(util.titleCase('the tata group'), 'The Tata Group');
  assert.equal(util.titleCase('l&t'), 'L&T');
});
test('plain: names compared without hyphens, dots and spaces', () => {
  assert.equal(util.plain('Un-Billed Amt.'), 'unbilledamt');
  assert.equal(util.plain('Order Amt.'), 'orderamt');
});
test('shortInr: crore, lakh, small', () => {
  assert.equal(util.shortInr(29900000), '2.99 Cr');
  assert.equal(util.shortInr(4500000), '45 L');
  assert.equal(util.shortInr(999), '999');
  assert.equal(util.shortInr(null), '0');
  assert.equal(util.shortInr(-29900000), '-2.99 Cr');
});
test('inr: Indian grouping, two decimals at most', () => {
  assert.equal(util.inr(1234567.5), '12,34,567.5');
  assert.equal(util.inr(1234567.456), '12,34,567.46');
  assert.equal(util.inr('abc'), '0');
});
test('tidyStatus: typed dates are removed, empty = Not set', () => {
  assert.equal(util.tidyStatus('MySE 30/08/2022'), 'MySE');
  assert.equal(util.tidyStatus('Completed'), 'Completed');
  assert.equal(util.tidyStatus(''), 'Not set');
  assert.equal(util.tidyStatus(null), 'Not set');
  assert.equal(util.tidyStatus('  In   progress  '), 'In progress');
});
test('statusColor: known statuses have colours, others a default', () => {
  assert.equal(util.statusColor('Completed'), '#16a34a');
  assert.equal(util.statusColor('ORDER CANCELLED'), '#dc2626');
  assert.equal(util.statusColor('whatever'), '#334155');
});
test('niceText: only name and status columns change', () => {
  const settings = { columns: { incharge: 'Project Manager', customer: 'Customer Name' }, statusColumn: 'Procurement Status', listColumns: [] };
  assert.equal(util.niceText(settings, 'Customer Name', 'TATA STEEL'), 'Tata Steel');
  assert.equal(util.niceText(settings, 'Job_Code_No', 'ACAPL/78/14-15'), 'ACAPL/78/14-15');
  assert.equal(util.niceText(settings, 'Procurement Status', 'in progress'), 'In Progress');
});
test('prettyLabel: the label from listColumns, else a tidy name', () => {
  const settings = { listColumns: [{ column: 'Order Amt.', label: 'Order Amount' }] };
  assert.equal(util.prettyLabel(settings, 'Order Amt.'), 'Order Amount');
  assert.equal(util.prettyLabel(settings, 'sales_exec'), 'Sales Exec');
});
test('request: returns the data, or throws the server message', async () => {
  const real = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: true, json: async () => ({ a: 1 }) });
    assert.deepEqual(await util.getJSON('/x'), { a: 1 });
    globalThis.fetch = async () => ({ ok: false, status: 400, json: async () => ({ error: 'Bad input' }) });
    await assert.rejects(() => util.getJSON('/x'), /Bad input/);
    globalThis.fetch = async () => ({ ok: true, json: async () => { throw new Error('not json'); } });
    await assert.rejects(() => util.getJSON('/x'), /unexpected answer/);
  } finally { globalThis.fetch = real; }
});
test('request: sends the Entry secret code only when it is set; a locked answer calls onLocked', async () => {
  const real = globalThis.fetch;
  const seen = [];
  try {
    globalThis.fetch = async (url, options) => { seen.push(options.headers); return { ok: false, status: 401, json: async () => ({ locked: true, error: 'locked' }) }; };
    let message = '';
    util.session.onLocked = (m) => { message = m; };
    util.session.token = '';
    await assert.rejects(() => util.getJSON('/x'));
    assert.equal(seen[0]['X-Entry-Token'], undefined);
    assert.equal(message, ''); // nobody was logged in, so there is no "you were logged out" message
    util.session.token = 'abc';
    await assert.rejects(() => util.getJSON('/x'));
    assert.equal(seen[1]['X-Entry-Token'], 'abc');
    assert.match(message, /logged out/i); // the login ended: the page says so (v57 login; before: "Entry was locked")
  } finally { globalThis.fetch = real; util.session.token = ''; util.session.onLocked = null; }
});
test('session.set: keeps the login code, empty clears it', () => {
  try {
    util.session.set('xyz');
    assert.equal(util.session.token, 'xyz');
    util.session.set('');
    assert.equal(util.session.token, '');
  } finally { util.session.token = ''; }
});
test('postJSON: JSON body and header', async () => {
  const real = globalThis.fetch;
  let got;
  try {
    globalThis.fetch = async (url, options) => { got = options; return { ok: true, json: async () => ({}) }; };
    await util.postJSON('/x', { a: 1 });
    assert.equal(got.method, 'POST');
    assert.equal(got.body, '{"a":1}');
    assert.equal(got.headers['Content-Type'], 'application/json');
  } finally { globalThis.fetch = real; }
});
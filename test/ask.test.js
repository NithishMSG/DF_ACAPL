// ask.js: how a typed request becomes columns + filters, follow-ups, column positions.
require('../config').ai.enabled = false; // the local AI is never asked in tests
const test = require('node:test');
const assert = require('node:assert/strict');
const ask = require('../ask');
const { OPTIONS, NOW } = require('./helpers');

const plan = (q, previous = null, fresh = false) => ask.reportPlanSmart(q, OPTIONS, NOW, previous, fresh);
const labels = (p) => p.columns.map((c) => c.label);
const names = (p) => p.columns.map((c) => c.column);
const prevOf = (p) => ({ columns: names(p), filters: p.filters, sort: p.sort, limit: p.limit, group: p.group });

test('empty question is refused with a user message', async () => {
  await assert.rejects(() => plan('   '), (e) => e.isUser === true);
});

test('columns and a customer: "customer, value and billed of tata"', async () => {
  const p = await plan('customer, value and billed of tata');
  assert.deepEqual(labels(p), ['Customer Name', 'Order Amt.', 'Billed Amt.']);
  assert.deepEqual([...p.filters.customer], ['TATA STEEL LIMITED']);
});
test('no columns named: the main table columns', async () => {
  const p = await plan('completed projects of tata');
  assert.equal(p.defaulted, true);
  assert.equal(p.columns.length, 8);
});
test('all columns', async () => {
  const p = await plan('all columns of completed projects');
  assert.ok(p.columns.length > 8);
  assert.deepEqual([...p.filters.procStatus], ['Completed']);
});
test('status words: completed, cancelled', async () => {
  assert.deepEqual([...(await plan('customer of completed projects')).filters.procStatus], ['Completed']);
  assert.deepEqual([...(await plan('customer of cancelled projects')).filters.procStatus], ['ORDER CANCELLED']);
});
test('financial year: FY 2025-26', async () => {
  const p = await plan('customer for FY 2025-26');
  assert.deepEqual([...p.filters.year], ['2025-26']);
});
test('amount: above 50 lakhs is strictly above 5000000', async () => {
  const p = await plan('customer and value with value above 50 lakhs');
  assert.equal(p.filters.amountColumn, 'Order Amt.');
  assert.ok(Number(p.filters.amountMin) >= 5000000 && Number(p.filters.amountMin) < 5000001);
});
test('amount: below, crore, between', async () => {
  const below = await plan('customer with value below 2 crore');
  assert.ok(Number(below.filters.amountMax) <= 20000000 && Number(below.filters.amountMax) > 19999999);
  const between = await plan('customer with billed between 10 lakhs and 20 lakhs');
  assert.equal(between.filters.amountColumn, 'Billed Amt.');
  assert.equal(Number(between.filters.amountMin), 1000000);
  assert.equal(Number(between.filters.amountMax), 2000000);
});
test('due date: next month (today is 03-12-2026)', async () => {
  const p = await plan('incharge and unbilled value expiring next month');
  assert.equal(p.filters.expiryFrom, '2027-01-01');
  assert.equal(p.filters.expiryTo, '2027-01-31');
  assert.deepEqual(labels(p), ['Project Manager', 'Un-Billed Amt.']);
});
test('due date: this month', async () => {
  const p = await plan('customer expiring this month');
  assert.equal(p.filters.expiryFrom, '2026-12-01');
  assert.equal(p.filters.expiryTo, '2026-12-31');
});
test('spelling mistakes in names and words are repaired and noted', async () => {
  const p = await plan('customer and billed of tata stel complted');
  assert.deepEqual([...p.filters.customer], ['TATA STEEL LIMITED']);
  assert.deepEqual([...p.filters.procStatus], ['Completed']);
  assert.ok(p.notes.some((n) => /Read/.test(n)));
});
test('a project manager by part of the name', async () => {
  const p = await plan('customer of saravanan');
  assert.deepEqual([...p.filters.incharge], ['SARAVANAN CHANDRASEKARAN']);
});
test('nothing understood gives a helpful empty answer (no AI)', async () => {
  const p = await plan('zzzz qqqq');
  assert.equal(p.empty, true);
  assert.ok(p.notes.length > 0);
});
test('"start over" ends the chain', async () => {
  const p = await plan('start over', { columns: ['Customer Name'], filters: {} });
  assert.equal(p.empty, true);
  assert.equal(p.reset, true);
});

// ---------------- follow-ups ----------------
const base = { columns: ['Customer Name', 'Order Amt.', 'Billed Amt.'], filters: { customer: ['TATA STEEL LIMITED'] } };
test('follow-up: only completed keeps columns and customer', async () => {
  const p = await plan('only completed', base);
  assert.equal(p.followUp, true);
  assert.deepEqual(labels(p), ['Customer Name', 'Order Amt.', 'Billed Amt.']);
  assert.deepEqual([...p.filters.customer], ['TATA STEEL LIMITED']);
  assert.deepEqual([...p.filters.procStatus], ['Completed']);
});
test('follow-up: add and remove a column', async () => {
  const added = await plan('add unbilled', base);
  assert.deepEqual(labels(added), ['Customer Name', 'Order Amt.', 'Billed Amt.', 'Un-Billed Amt.']);
  const removed = await plan('remove billed', base);
  assert.deepEqual(labels(removed), ['Customer Name', 'Order Amt.']);
});
test('follow-up: now for jsw replaces the customer, also sail adds one', async () => {
  const now = await plan('now for jsw', base);
  assert.deepEqual([...now.filters.customer], ['JSW STEEL LIMITED']);
  const also = await plan('also sail', base);
  assert.deepEqual([...also.filters.customer].sort(), ['SAIL', 'TATA STEEL LIMITED']);
});
test('follow-up: any status and removing a filter', async () => {
  const withStatus = { ...base, filters: { ...base.filters, procStatus: ['Completed'] } };
  assert.deepEqual([...(await plan('any status', withStatus)).filters.procStatus], []);
  assert.deepEqual([...(await plan('remove the customer filter', withStatus)).filters.customer], []);
});
test('follow-up: a fresh=true request (an example chip) ignores the previous report', async () => {
  const p = await plan('customer and billed of jsw', base, true);
  assert.equal(p.followUp, undefined);
  assert.deepEqual([...p.filters.customer], ['JSW STEEL LIMITED']);
});
test('follow-up: "show customer and value of sail" is a NEW report, not a follow-up', async () => {
  const p = await plan('show customer and value of sail', base);
  assert.deepEqual(labels(p), ['Customer Name', 'Order Amt.']);
  assert.deepEqual([...p.filters.customer], ['SAIL']);
});

// ---------------- column positions ----------------
const eight = ['Job_Code_No', 'Project Manager', 'Customer Name', 'Job_Code_Desc', 'Segment', 'Order Amt.', 'Billed Amt.', 'Un-Billed Amt.'];
const eightPrev = { columns: eight, filters: {} };
test('positions: first two / first 3 / just the first two', async () => {
  assert.deepEqual(names(await plan('first two columns', eightPrev)), eight.slice(0, 2));
  assert.deepEqual(names(await plan('only the first 3 columns', eightPrev)), eight.slice(0, 3));
  assert.deepEqual(names(await plan('just the first two', eightPrev)), eight.slice(0, 2));
});
test('positions: last, last two, second, 2nd and 3rd, range, first and last', async () => {
  assert.deepEqual(names(await plan('last column', eightPrev)), ['Un-Billed Amt.']);
  assert.deepEqual(names(await plan('last two columns', eightPrev)), eight.slice(-2));
  assert.deepEqual(names(await plan('second column', eightPrev)), [eight[1]]);
  assert.deepEqual(names(await plan('2nd and 3rd column', eightPrev)), [eight[1], eight[2]]);
  assert.deepEqual(names(await plan('columns 2 to 4', eightPrev)), eight.slice(1, 4));
  assert.deepEqual(names(await plan('first and last column', eightPrev)), [eight[0], eight[7]]);
});
test('positions: removing', async () => {
  assert.deepEqual(names(await plan('remove the first column', eightPrev)), eight.slice(1));
  assert.deepEqual(names(await plan('without the last column', eightPrev)), eight.slice(0, 7));
  assert.deepEqual(names(await plan('all but the first two columns', eightPrev)), eight.slice(2));
});
test('positions: more than there are, and removing everything', async () => {
  assert.equal((await plan('first 20 columns', eightPrev)).columns.length, 8);
  const none = await plan('remove first 8 columns', eightPrev);
  assert.equal(none.empty, false);
  assert.equal(none.columns.length, 8); // nothing would be left, so nothing changes
  assert.ok(none.notes.some((n) => /at least one column must stay/.test(n)));
  const far = await plan('column 12', eightPrev);
  assert.equal(far.columns.length, 8);
});
test('positions: they work on the CURRENT (already shortened) report', async () => {
  const two = await plan('first two columns', eightPrev);
  assert.deepEqual(names(await plan('last column', prevOf(two))), [eight[1]]);
});
test('positions: combined with a filter in one question', async () => {
  const p = await plan('first two columns for jsw', eightPrev);
  assert.deepEqual(names(p), eight.slice(0, 2));
  assert.deepEqual([...p.filters.customer], ['JSW STEEL LIMITED']);
});
test('positions: "top 5" is a ranking, not "first 5 columns"', async () => {
  const p = await plan('top 5', eightPrev);
  assert.equal(p.columns.length, 8);
  assert.equal(p.limit, 5);
});

// ---------------- skills inside plans ----------------
test('plan: grouped report columns = group column + totals', async () => {
  const p = await plan('total value per customer', null, true);
  assert.equal(p.group, 'Customer Name');
  assert.deepEqual(names(p), ['Customer Name', 'Order Amt.']);
});
test('plan: count-only group has just the group column', async () => {
  const p = await plan('count of projects by manager', null, true);
  assert.deepEqual(names(p), ['Project Manager']);
});
test('plan: an answer makes sure its figure is a column', async () => {
  const p = await plan('customer and value total billed of tata', null, true);
  assert.ok(names(p).includes('Billed Amt.'));
  assert.equal(p.answer.kind, 'total');
});
test('plan: "which project has the lowest billed" adds job code and customer', async () => {
  const p = await plan('which project has the lowest billed', null, true);
  assert.ok(names(p).includes('Job_Code_No') && names(p).includes('Customer Name'));
  assert.equal(p.limit, 1);
});
test('follow-up skills: top 3, then per customer, then remove the grouping', async () => {
  const top = await plan('top 3', base);
  assert.equal(top.limit, 3);
  const grouped = await plan('per customer', prevOf(top));
  assert.equal(grouped.group, 'Customer Name');
  assert.equal(grouped.limit, 3); // the limit is kept
  const flat = await plan('remove the grouping', prevOf(grouped));
  assert.equal(flat.group, '');
  const clear = await plan('remove the sorting', prevOf(flat));
  assert.equal(clear.sort, null); assert.equal(clear.limit, 0);
});
test('follow-up on a grouped report keeps the grouping', async () => {
  const grouped = await plan('total value per customer', null, true);
  const next = await plan('only completed', prevOf(grouped));
  assert.equal(next.group, 'Customer Name');
  assert.deepEqual([...next.filters.procStatus], ['Completed']);
});
test('a tampered previous report is cleaned (unknown columns, bad sort, bad group)', async () => {
  const p = await plan('only completed', { columns: ['Customer Name', 'DROP TABLE x'], filters: { customer: 'not a list' }, sort: { column: 'evil', dir: 'sideways' }, limit: -5, group: 'Order Amt.' });
  assert.deepEqual(names(p), ['Customer Name']);
  assert.equal(p.sort, null); assert.equal(p.limit, 0); assert.equal(p.group, '');
  assert.deepEqual([...p.filters.customer], []);
});

// ---------------- the lower-level pieces ----------------
test('columnAt: plural words and longest phrase', () => {
  assert.equal(ask.columnAt(['customers'], 0).col.column, 'Customer Name');
  assert.equal(ask.columnAt(['managers'], 0).col.column, 'Project Manager');
  assert.equal(ask.columnAt(['order', 'amt'], 0).col.column, 'Order Amt.');
  assert.equal(ask.columnAt(['nonsense'], 0), null);
});
test('parseByRules: names, status and an unknown word', () => {
  const r = ask.parseByRules('tata completed', OPTIONS, NOW);
  assert.deepEqual([...r.filters.customer], ['TATA STEEL LIMITED']);
  assert.deepEqual([...r.filters.procStatus], ['Completed']);
  assert.equal(ask.parseByRules('qwertyuiop', OPTIONS, NOW).empty, true);
});
test('askToFilters: empty question refused', async () => {
  await assert.rejects(() => ask.askToFilters('', OPTIONS), (e) => e.isUser === true);
});

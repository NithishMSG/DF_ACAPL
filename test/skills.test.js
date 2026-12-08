// skills.js: sort, top N, group, answers. The column words come from ask.js (columnAt / skillEnv).
require('../config').ai.enabled = false;
const test = require('node:test');
const assert = require('node:assert/strict');
const ask = require('../ask');
const skills = require('../skills');
const env = ask.skillEnv();
const ex = (q) => skills.extract(q, env);

test('sort: by a money column defaults to highest first', () => {
  assert.deepEqual(ex('sort by value').sort, { column: 'Order Amt.', dir: 'desc' });
  assert.deepEqual(ex('sorted by billed').sort, { column: 'Billed Amt.', dir: 'desc' });
});
test('sort: text and dates default to ascending', () => {
  assert.deepEqual(ex('sort by customer').sort, { column: 'Customer Name', dir: 'asc' });
  assert.deepEqual(ex('sort by due date').sort, { column: 'Due Date', dir: 'asc' });
});
test('sort: direction words', () => {
  assert.equal(ex('sort by value lowest first').sort.dir, 'asc');
  assert.equal(ex('sort by value ascending').sort.dir, 'asc');
  assert.equal(ex('sort by due date descending').sort.dir, 'desc');
  assert.equal(ex('sort by value from lowest to highest').sort.dir, 'asc');
  assert.equal(ex('sort by value from highest to lowest').sort.dir, 'desc');
});
test('sort: "highest value first" and "latest due date first"', () => {
  assert.deepEqual(ex('highest value first').sort, { column: 'Order Amt.', dir: 'desc' });
  assert.deepEqual(ex('lowest value first').sort, { column: 'Order Amt.', dir: 'asc' });
  assert.deepEqual(ex('latest due date first').sort, { column: 'Due Date', dir: 'desc' });
  assert.deepEqual(ex('earliest due date first').sort, { column: 'Due Date', dir: 'asc' });
});
test('sort: the sort words are removed from the text that is left', () => {
  assert.equal(ex('customer and billed of tata sorted by billed descending').text, 'customer and billed of tata');
});
test('top N: number, words, bottom, highest N', () => {
  assert.equal(ex('top 5').limit, 5);
  assert.equal(ex('top five').limit, 5);
  assert.deepEqual(ex('bottom 3 by billed').sort, { column: 'Billed Amt.', dir: 'asc' });
  assert.equal(ex('bottom 3 by billed').limit, 3);
  assert.deepEqual(ex('highest 5').sort, { column: 'Order Amt.', dir: 'desc' });
});
test('top N: "top 5" alone sorts by value; an explicit sort is kept', () => {
  assert.deepEqual(ex('top 5').sort, { column: 'Order Amt.', dir: 'desc' });
  assert.deepEqual(ex('top 5 sorted by billed').sort, { column: 'Billed Amt.', dir: 'desc' });
});
test('limit: first N projects, limit to N, and a ceiling', () => {
  assert.equal(ex('first 10 projects').limit, 10);
  assert.equal(ex('limit to 20').limit, 20);
  assert.equal(ex('top 999999').limit, 5000);
  assert.equal(ex('first 10 projects').sort, null);
});
test('group: per / wise / group by / by with a count word', () => {
  assert.equal(ex('total value per customer').group, 'Customer Name');
  assert.equal(ex('customer wise').group, 'Customer Name');
  assert.equal(ex('manager-wise total unbilled').group, 'Project Manager');
  assert.equal(ex('group by segment').group, 'Segment');
  assert.equal(ex('count of projects by manager').group, 'Project Manager');
  assert.equal(ex('projects by status').group, 'Procurement Status');
});
test('group: a money column is not groupable', () => {
  assert.equal(ex('total per value').group, null);
});
test('group: metrics', () => {
  assert.deepEqual(ex('total value per customer').metrics, ['Order Amt.']);
  assert.equal(ex('count of projects by manager').countOnly, true);
  assert.equal(ex('customer wise').metrics, null); // nothing named: the caller uses the default money columns
});
test('group: top N customers', () => {
  const r = ex('top 5 customers by total value');
  assert.equal(r.group, 'Customer Name');
  assert.equal(r.limit, 5);
  assert.deepEqual(r.sort, { column: 'Order Amt.', dir: 'desc' });
  const m = ex('top five managers by number of projects');
  assert.deepEqual(m.sort, { column: '__count', dir: 'desc' });
  assert.equal(m.group, 'Project Manager');
});
test('answers: count, total, average', () => {
  assert.equal(ex('how many projects of tata').answer.kind, 'count');
  assert.deepEqual(ex('total billed of tata').answer, { kind: 'total', metric: 'Billed Amt.' });
  assert.deepEqual(ex('what is the total value of tata').answer, { kind: 'total', metric: 'Order Amt.' });
  assert.deepEqual(ex('average value').answer, { kind: 'average', metric: 'Order Amt.' });
});
test('answers: which customer / project has the highest or lowest', () => {
  const a = ex('which customer has the highest value?');
  assert.equal(a.group, 'Customer Name'); assert.equal(a.limit, 1);
  assert.deepEqual(a.answer, { kind: 'max', metric: 'Order Amt.' });
  const b = ex('which customer has the most projects');
  assert.deepEqual(b.answer, { kind: 'max', metric: '__count' });
  const c = ex('which project has the lowest billed');
  assert.equal(c.group, null);
  assert.deepEqual(c.answer, { kind: 'min', metric: 'Billed Amt.' });
  assert.deepEqual(c.sort, { column: 'Billed Amt.', dir: 'asc' });
});
test('clearing skills (for follow-ups)', () => {
  assert.match(ex('remove the grouping').clear, /group/);
  assert.match(ex('ungroup').clear, /group/);
  assert.match(ex('remove the sorting').clear, /sort/);
  assert.match(ex('show all rows').clear, /limit/);
});
test('nothing found in an ordinary question', () => {
  const r = ex('customer and value of tata');
  assert.equal(r.sort, null); assert.equal(r.limit, 0); assert.equal(r.group, null); assert.equal(r.answer, null);
  assert.equal(r.text, 'customer and value of tata');
});
test('a name that contains a skill word is not damaged: "first" inside other words', () => {
  assert.equal(ex('firstly tata').limit, 0);
});
test('describeSkills: wording', () => {
  const label = (n) => n;
  assert.equal(skills.describeSkills({ group: 'Customer Name', sort: { column: 'Order Amt.', dir: 'desc' }, limit: 5 }, label),
    'Grouped by Customer Name, sorted by Order Amt. (highest first), top 5 only');
  assert.match(skills.describeSkills({ sort: { column: 'Due Date', dir: 'asc' } }, label, () => 'date'), /earliest first/);
  assert.match(skills.describeSkills({ sort: { column: 'Customer Name', dir: 'asc' } }, label, () => 'text'), /A to Z/);
});
test('answerFor: all kinds', () => {
  const names = { ref: 'Job_Code_No', customer: 'Customer Name', nice: ['Customer Name'] };
  const cols = [{ column: 'Customer Name', label: 'Customer Name' }, { column: 'Order Amt.', label: 'Order Amt.', type: 'money' }];
  const flat = { columns: cols, rows: [{ 'Job_Code_No': 'A/1/25-26', 'Customer Name': 'X', 'Order Amt.': 900 }], count: 4, totals: { 'Order Amt.': 2000 } };
  assert.deepEqual(skills.answerFor({ answer: { kind: 'count' } }, flat, names), { kind: 'count', n: 4 });
  assert.deepEqual(skills.answerFor({ answer: { kind: 'total', metric: 'Order Amt.' } }, flat, names), { kind: 'total', label: 'Order Amt.', value: 2000, n: 4 });
  assert.equal(skills.answerFor({ answer: { kind: 'average', metric: 'Order Amt.' } }, flat, names).value, 500);
  assert.equal(skills.answerFor({ answer: { kind: 'max', metric: 'Order Amt.' } }, flat, names).row.customer, 'X');
  const grouped = { grouped: true, projects: 9, count: 2, columns: [cols[0], { column: '__count', label: 'Projects' }, cols[1]], rows: [{ 'Customer Name': 'TATA', __count: 3, 'Order Amt.': 900 }], totals: {} };
  const g = skills.answerFor({ answer: { kind: 'max', metric: 'Order Amt.' } }, grouped, names);
  assert.equal(g.group.value, 'TATA'); assert.equal(g.group.nice, true); assert.equal(g.n, 3);
  assert.deepEqual(skills.answerFor({ answer: { kind: 'count' } }, grouped, names), { kind: 'count', n: 9 }); // counts projects, not groups
  assert.deepEqual(skills.answerFor({ answer: { kind: 'max', metric: 'Order Amt.' } }, { ...flat, rows: [] }, names), { kind: 'none' });
  assert.equal(skills.answerFor({}, flat, names), null);
});
